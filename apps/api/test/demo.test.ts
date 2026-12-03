import { introspectWorkflow } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { resetDemo } from '../src/demo/reset';
import { HISTORY } from '../src/demo/history';
import { seedData } from '../src/seed/data';
import { applySeed } from '../src/seed/apply';
import { call, login } from './helpers';

const n = async (sql: string, ...binds: unknown[]) =>
  (await env.DB.prepare(sql)
    .bind(...binds)
    .first<{ n: number }>())!.n;

beforeAll(async () => {
  await applySeed(env.DB);
});

describe('demo protection', () => {
  it('the 11th intake call within a minute gets 429', async () => {
    const rep = await login('rep@office.demo');
    const upload = () => {
      const form = new FormData();
      form.set('text', 'Please send 1 ream of A4 80g paper');
      form.set('from', 'office@lumenlegal.example');
      return call('/api/intake', { method: 'POST', body: form, cookie: rep });
    };
    const codes: number[] = [];
    for (let i = 0; i < 10; i++) codes.push((await upload()).status);
    expect(codes.every((c) => c === 200)).toBe(true);
    // Fixed 60 s windows: if the calls cross a window edge, the 11th may still pass, so allow one
    // more window (at most 10 more calls) before the limit must hit.
    let last = await upload();
    for (let i = 0; i < 10 && last.status === 200; i++) last = await upload();
    expect(last.status).toBe(429);
    expect(await last.json()).toEqual({ reason: 'Too many requests, try again in a minute' });
  });

  it('with the daily budget used up, a sample becomes budget_reached and the API says so', async () => {
    await env.DB.prepare("INSERT OR REPLACE INTO llm_spend (day, cost_usd) VALUES (date('now'), 999)").run();
    await using wf = await introspectWorkflow(env.PROCESS_ORDER);
    const rep = await login('rep@build.demo');
    const res = await call('/api/samples/bm-clean-1/send', { method: 'POST', body: '{}', cookie: rep });
    const { messageId } = (await res.json()) as { messageId: string };
    for (const i of await wf.get()) await i.waitForStatus('complete');
    const detail = (await (await call(`/api/messages/${messageId}`, { cookie: rep })).json()) as {
      message: { status: string };
      runs: unknown[];
    };
    expect(detail.message.status).toBe('budget_reached');
    expect(detail.runs).toEqual([]);
    await env.DB.prepare('DELETE FROM llm_spend').run();
  });
});

describe('resetDemo', () => {
  it('leaves the seed plus the recorded history and nothing else', async () => {
    await env.DB.prepare("INSERT OR REPLACE INTO llm_spend (day, cost_usd) VALUES ('2000-01-01', 1)").run();
    await resetDemo(env);
    for (const t of seedData()) {
      const perTenant = HISTORY.filter((h) => h.tenantId === t.tenant.id).length;
      expect(perTenant).toBe(2);
      expect(await n('SELECT COUNT(*) AS n FROM inbound_messages WHERE tenant_id = ?', t.tenant.id)).toBe(2);
      expect(await n('SELECT COUNT(*) AS n FROM products WHERE tenant_id = ?', t.tenant.id)).toBe(
        t.products.length,
      );
      expect(await n('SELECT COUNT(*) AS n FROM runs WHERE tenant_id = ?', t.tenant.id)).toBe(2);
      expect(await n('SELECT COUNT(*) AS n FROM draft_orders WHERE tenant_id = ?', t.tenant.id)).toBe(2);
    }
    expect(await n('SELECT COUNT(*) AS n FROM orders')).toBe(0);
    expect(await n("SELECT COUNT(*) AS n FROM llm_spend WHERE day < date('now')")).toBe(0);
    // The history messages open like any other: body from R2, steps on the run.
    const rep = await login('rep@office.demo');
    const list = (await (await call('/api/messages', { cookie: rep })).json()) as {
      id: string;
      status: string;
    }[];
    expect(list).toHaveLength(2);
    const d = (await (await call(`/api/messages/${list[0]!.id}`, { cookie: rep })).json()) as {
      bodyText: string;
      runs: { id: string }[];
    };
    expect(d.bodyText.length).toBeGreaterThan(10);
    const run = (await (await call(`/api/runs/${d.runs[0]!.id}`, { cookie: rep })).json()) as {
      steps: unknown[];
    };
    expect(run.steps.length).toBeGreaterThan(2);
  });

  it('removes runtime R2 objects', async () => {
    await env.FILES.put('office/msg_old/message.json', '{}');
    await resetDemo(env);
    expect(await env.FILES.get('office/msg_old/message.json')).toBeNull();
  });
});
