import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import * as runs from '../src/db/runs';
import { scopeFor } from '../src/db/scope';
import { applySeed } from '../src/seed/apply';
import { registry } from '../src/tools';
import { cementFor, makeDraft } from './draft-helpers';
import { call, login } from './helpers';

const s = () => scopeFor(env.DB, 'build');
let rep: string;
let viewer: string;
let officeRep: string;

beforeAll(async () => {
  await applySeed(env.DB);
  rep = await login('rep@build.demo');
  viewer = await login('viewer@build.demo');
  officeRep = await login('rep@office.demo');
});

const post = (path: string, body: unknown, cookie: string) =>
  call(path, { method: 'POST', body: JSON.stringify(body), cookie });
async function token(draftId: string, cookie = rep) {
  const res = await post(`/api/drafts/${draftId}/approval`, {}, cookie);
  return { res, body: (await res.json()) as { token: string; expiresAt: string } };
}
const count = async (sql: string, ...b: unknown[]) =>
  (await env.DB.prepare(sql)
    .bind(...b)
    .first<{ n: number }>())!.n;

describe('approval gate', () => {
  it('approves a draft: one order, a reply in the customer language, gate step in the trace', async () => {
    const d = await makeDraft(s(), cementFor('cus_ah-0210'), 'hr');
    const { body } = await token(d.id);
    const res = await post(`/api/drafts/${d.id}/approve`, { token: body.token }, rep);
    expect(res.status).toBe(200);
    const { orderId, replyId } = (await res.json()) as { orderId: string; replyId: string };
    const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?')
      .bind(orderId)
      .first<Record<string, string | number>>();
    expect(order).toMatchObject({
      tenant_id: 'build',
      draft_id: d.id,
      approved_by: 'usr_build_rep',
      total_cents: 6900,
    });
    expect(String(order!.number)).toMatch(/^NB-1\d{3}$/);
    const reply = await env.DB.prepare('SELECT * FROM outbound_messages WHERE id = ?')
      .bind(replyId)
      .first<Record<string, string>>();
    expect(reply).toMatchObject({ status: 'draft', to_addr: 'procurement@adriatichomes.example' });
    expect(reply!.body).toMatch(/Poštovani|Hvala/);
    expect(
      (await env.DB.prepare('SELECT status FROM draft_orders WHERE id = ?')
        .bind(d.id)
        .first<{ status: string }>())!.status,
    ).toBe('approved');
    expect(
      (await env.DB.prepare('SELECT status FROM inbound_messages WHERE id = ?')
        .bind(d.messageId)
        .first<{ status: string }>())!.status,
    ).toBe('approved');
    const steps = await runs.listSteps(s(), d.runId);
    expect(steps.at(-1)).toMatchObject({ kind: 'gate', name: 'createOrder' });
  });

  it('a reused token gets 409 and only one order exists (Review Focus 3)', async () => {
    const d = await makeDraft(s(), cementFor('cus_ah-0210'));
    const { body } = await token(d.id);
    expect((await post(`/api/drafts/${d.id}/approve`, { token: body.token }, rep)).status).toBe(200);
    expect((await post(`/api/drafts/${d.id}/approve`, { token: body.token }, rep)).status).toBe(409);
    expect(await count('SELECT count(*) AS n FROM orders WHERE draft_id = ?', d.id)).toBe(1);
  });

  it('parallel approvals with the same token create one order', async () => {
    const d = await makeDraft(s(), cementFor('cus_ah-0210'));
    const { body } = await token(d.id);
    const results = await Promise.all(
      [1, 2, 3].map(() => post(`/api/drafts/${d.id}/approve`, { token: body.token }, rep)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(await count('SELECT count(*) AS n FROM orders WHERE draft_id = ?', d.id)).toBe(1);
  });

  it('two tokens from two tabs still create one order', async () => {
    const d = await makeDraft(s(), cementFor('cus_ah-0210'));
    const [a, b] = [await token(d.id), await token(d.id)];
    expect((await post(`/api/drafts/${d.id}/approve`, { token: a.body.token }, rep)).status).toBe(200);
    expect((await post(`/api/drafts/${d.id}/approve`, { token: b.body.token }, rep)).status).toBe(409);
    expect(await count('SELECT count(*) AS n FROM orders WHERE draft_id = ?', d.id)).toBe(1);
  });

  it('an expired token gets 409', async () => {
    const d = await makeDraft(s(), cementFor('cus_ah-0210'));
    const { body } = await token(d.id);
    await env.DB.prepare("UPDATE approvals SET expires_at = '2000-01-01T00:00:00.000Z' WHERE draft_id = ?")
      .bind(d.id)
      .run();
    expect((await post(`/api/drafts/${d.id}/approve`, { token: body.token }, rep)).status).toBe(409);
  });

  it('a token for draft A does not approve draft B', async () => {
    const a = await makeDraft(s(), cementFor('cus_ah-0210'));
    const b = await makeDraft(s(), cementFor('cus_ah-0210'));
    const { body } = await token(a.id);
    expect((await post(`/api/drafts/${b.id}/approve`, { token: body.token }, rep)).status).toBe(409);
  });

  it('a viewer cannot get a token or approve', async () => {
    const d = await makeDraft(s(), cementFor('cus_ah-0210'));
    expect((await token(d.id, viewer)).res.status).toBe(403);
    expect((await post(`/api/drafts/${d.id}/approve`, { token: 'x' }, viewer)).status).toBe(403);
  });

  it('a draft with a block flag cannot be approved', async () => {
    const d = await makeDraft(s(), cementFor(null));
    const { res, body } = await token(d.id);
    expect(res.status).toBe(422);
    expect((await post(`/api/drafts/${d.id}/approve`, { token: body.token ?? 'x' }, rep)).status).toBe(422);
  });

  it('another tenant gets 404', async () => {
    const d = await makeDraft(s(), cementFor('cus_ah-0210'));
    expect((await token(d.id, officeRep)).res.status).toBe(404);
  });

  it('reject records the reason and blocks later approval', async () => {
    const d = await makeDraft(s(), cementFor('cus_ah-0210'));
    expect((await post(`/api/drafts/${d.id}/reject`, { reason: 'Duplicate order' }, rep)).status).toBe(200);
    expect((await token(d.id)).res.status).toBe(409);
  });

  it('send marks the reply sent once and never delivers', async () => {
    const d = await makeDraft(s(), cementFor('cus_ah-0210'));
    const { body } = await token(d.id);
    const { replyId } = (await (
      await post(`/api/drafts/${d.id}/approve`, { token: body.token }, rep)
    ).json()) as { replyId: string };
    expect((await post(`/api/outbound/${replyId}/send`, {}, viewer)).status).toBe(403);
    const sent = await post(`/api/outbound/${replyId}/send`, {}, rep);
    expect(sent.status).toBe(200);
    expect(await sent.json()).toMatchObject({ status: 'sent', delivered: false });
    expect((await post(`/api/outbound/${replyId}/send`, {}, rep)).status).toBe(409);
  });

  it('write tools are never offered to the model', () => {
    const names = registry.agentToolDefinitions().map((t) => t.name);
    expect(names).not.toContain('createOrder');
    expect(names).not.toContain('sendReply');
    expect(registry.getWriteTool('createOrder').level).toBe('write');
  });
});

describe('createOrder after the draft changed', () => {
  it('writes no order, reply or balance when the draft was superseded after the gate check', async () => {
    const d = await makeDraft(s(), cementFor('cus_ah-0210'));
    const balance = () =>
      count(
        'SELECT balance_cents AS n FROM customers WHERE tenant_id = ? AND id = ?',
        'build',
        'cus_ah-0210',
      );
    const before = await balance();
    await env.DB.prepare(`UPDATE draft_orders SET status = 'superseded' WHERE id = ?`).bind(d.id).run();
    await expect(
      registry
        .getWriteTool('createOrder')
        .handler(
          { draftId: d.id, approvedBy: 'usr_build_rep' },
          { scope: s(), env, runId: d.runId, userId: 'usr_build_rep' },
        ),
    ).rejects.toThrow(/no longer awaiting approval/);
    expect(await count('SELECT COUNT(*) AS n FROM orders WHERE draft_id = ?', d.id)).toBe(0);
    expect(await balance()).toBe(before);
  });
});
