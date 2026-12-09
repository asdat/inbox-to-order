import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import * as orders from '../src/db/orders';
import { scopeFor } from '../src/db/scope';
import { storeInbound } from '../src/intake/store';
import { applySeed } from '../src/seed/apply';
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
const patch = (id: string, body: unknown, cookie = rep) =>
  call(`/api/drafts/${id}`, { method: 'PATCH', body: JSON.stringify(body), cookie });
type Draft = {
  flags: { id: string; acknowledged: boolean }[];
  lines: { sku: string; confidence: number }[];
  totalCents: number;
  customerId: string | null;
};

describe('dashboard routes', () => {
  it('lists messages newest first with attachment info, and shows detail with drafts and runs', async () => {
    const { messageId } = await storeInbound(
      env,
      s(),
      {
        from: 'nabava@splitmarina.example',
        subject: 'PO 2291',
        text: 'see PDF',
        messageIdHeader: '<po2291@x>',
        sampleId: null,
        attachments: [
          { filename: 'PO-2291.pdf', mediaType: 'application/pdf', bytes: new Uint8Array([37, 80, 68, 70]) },
        ],
      },
      'upload',
    );
    const list = (await (await call('/api/messages', { cookie: rep })).json()) as {
      id: string;
      hasPdf: boolean;
    }[];
    expect(list[0]).toMatchObject({ id: messageId, hasPdf: true });
    const detail = (await (await call(`/api/messages/${messageId}`, { cookie: rep })).json()) as {
      attachments: { filename: string; url: string }[];
      drafts: unknown[];
      runs: unknown[];
    };
    expect(detail.attachments[0]!.filename).toBe('PO-2291.pdf');
    const file = await call(detail.attachments[0]!.url, { cookie: rep });
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('application/pdf');
  });

  it('files are confined to the tenant prefix', async () => {
    expect((await call('/api/files/build/x/PO.pdf', { cookie: officeRep })).status).toBe(404);
    expect((await call('/api/files/office/../build/x', { cookie: officeRep })).status).toBe(404);
  });

  it('PATCH replacing a short line recomputes flags on the server (Review Focus 4)', async () => {
    const d = await makeDraft(s(), {
      customerId: 'cus_bh-0077',
      lines: [
        {
          raw: 'rebar 12',
          productId: 'prd_bm-rebar-b500-12',
          qty: 10,
          unit: 't',
          confidence: 0.9,
          note: null,
        },
      ],
      agentFlags: [],
    });
    const res = await patch(d.id, {
      lines: [{ raw: 'rebar 12', productId: 'prd_bm-cem-ii-am-25', qty: 10, unit: 'bag' }],
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Draft;
    expect(body.flags.map((f) => f.id)).not.toContain('stock_short:0');
    expect(body.lines[0]).toMatchObject({ sku: 'BM-CEM-II-AM-25', confidence: 1 });
  });

  it('PATCH keeps confidence for an unchanged product and stores acknowledgements', async () => {
    const d = await makeDraft(s(), {
      customerId: 'cus_ah-0210',
      lines: [
        {
          raw: 'cement',
          productId: 'prd_bm-cem-ii-am-25',
          qty: 10,
          unit: 'bag',
          confidence: 0.6,
          note: null,
        },
      ],
      agentFlags: [],
    });
    const body = (await (await patch(d.id, { acknowledge: ['low_match:0'] })).json()) as Draft;
    expect(body.flags.find((f) => f.id === 'low_match:0')!.acknowledged).toBe(true);
    const again = (await (
      await patch(d.id, {
        lines: [{ raw: 'cement', productId: 'prd_bm-cem-ii-am-25', qty: 20, unit: 'bag' }],
      })
    ).json()) as Draft;
    expect(again.lines[0]!.confidence).toBe(0.6);
    expect(again.flags.find((f) => f.id === 'low_match:0')!.acknowledged).toBe(true);
    expect(again.totalCents).toBe(13_800);
  });

  it('PATCH revokes approval tokens issued for the earlier version (ADR 0003)', async () => {
    const d = await makeDraft(s(), cementFor('cus_ah-0210'));
    const issued = await call(`/api/drafts/${d.id}/approval`, { method: 'POST', body: '{}', cookie: rep });
    const { token } = (await issued.json()) as { token: string };
    const edit = await patch(d.id, {
      lines: [{ raw: 'cement', productId: 'prd_bm-cem-ii-am-25', qty: 11, unit: 'bag' }],
    });
    expect(edit.status).toBe(200);
    const stale = await call(`/api/drafts/${d.id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ token }),
      cookie: rep,
    });
    expect(stale.status).toBe(409);
    expect(await orders.list(s())).not.toContainEqual(expect.objectContaining({ draftId: d.id }));
  });

  it('PATCH can set the customer to clear unknown_customer', async () => {
    const d = await makeDraft(s(), cementFor(null));
    const body = (await (await patch(d.id, { customerId: 'cus_ah-0210' })).json()) as Draft;
    expect(body.customerId).toBe('cus_ah-0210');
    expect(body.flags.map((f) => f.id)).not.toContain('unknown_customer:order');
  });

  it('PATCH rejects a viewer, an approved draft and another tenant', async () => {
    const d = await makeDraft(s(), cementFor('cus_ah-0210'));
    expect((await patch(d.id, { acknowledge: [] }, viewer)).status).toBe(403);
    expect((await patch(d.id, { acknowledge: [] }, officeRep)).status).toBe(404);
    await env.DB.prepare("UPDATE draft_orders SET status = 'approved' WHERE id = ?").bind(d.id).run();
    expect((await patch(d.id, { acknowledge: [] })).status).toBe(409);
  });

  it('PATCH with a product id from another tenant leaves the line unmatched', async () => {
    const d = await makeDraft(s(), cementFor('cus_ah-0210'));
    const body = (await (
      await patch(d.id, { lines: [{ raw: 'paper', productId: 'prd_of-pap-a4-80-rm', qty: 1, unit: 'ream' }] })
    ).json()) as Draft;
    expect(body.flags.map((f) => f.id)).toContain('line_unmatched:0');
  });

  it('costs sum prod runs of the tenant only', async () => {
    await env.DB.prepare(
      "INSERT INTO runs (id, tenant_id, message_id, purpose, provider, model, status, cost_usd, latency_ms, started_at) VALUES ('run_c1','build',(SELECT id FROM inbound_messages WHERE tenant_id='build' LIMIT 1),'prod','openai','gpt-5','succeeded',0.03,1200,'2026-11-29T00:00:00Z'), ('run_c2','build',(SELECT id FROM inbound_messages WHERE tenant_id='build' LIMIT 1),'eval','openai','gpt-5','succeeded',5,1,'2026-11-29T00:00:00Z')",
    ).run();
    const c = (await (await call('/api/costs', { cookie: rep })).json()) as {
      byProvider: { provider: string; runs: number; costUsd: number }[];
      today: { budgetUsd: number };
    };
    const openai = c.byProvider.find((x) => x.provider === 'openai')!;
    expect(openai.costUsd).toBeLessThan(1);
    expect(c.today.budgetUsd).toBe(2);
    const office = (await (await call('/api/costs', { cookie: officeRep })).json()) as {
      byProvider: unknown[];
    };
    expect(office.byProvider).toEqual([]);
  });

  it('runs list and detail include steps', async () => {
    const d = await makeDraft(s(), cementFor('cus_ah-0210'));
    const list = (await (await call(`/api/runs?messageId=${d.messageId}`, { cookie: rep })).json()) as {
      id: string;
    }[];
    expect(list.map((r) => r.id)).toEqual([d.runId]);
    const run = (await (await call(`/api/runs/${d.runId}`, { cookie: rep })).json()) as { steps: unknown[] };
    expect(Array.isArray(run.steps)).toBe(true);
    expect((await call(`/api/runs/${d.runId}`, { cookie: officeRep })).status).toBe(404);
  });

  it('pickers search customers and products in the tenant', async () => {
    const cs = (await (await call('/api/customers?q=Bauer', { cookie: rep })).json()) as { id: string }[];
    expect(cs.map((c) => c.id)).toEqual(['cus_bh-0077']);
    const ps = (await (await call('/api/products?q=cement', { cookie: rep })).json()) as { sku: string }[];
    expect(ps.length).toBeGreaterThan(0);
    expect(ps.every((p) => p.sku.startsWith('BM-'))).toBe(true);
  });

  it('orders list names the approver, not just the user id', async () => {
    const { id: draftId } = await makeDraft(s(), cementFor('cus_kg-0142'));
    await env.DB.prepare(`UPDATE draft_orders SET status = 'approved' WHERE id = ?`).bind(draftId).run();
    await orders
      .insertStmt(s(), {
        id: 'ord_named',
        number: 'NB-9001',
        draftId,
        customerId: 'cus_kg-0142',
        approvedBy: 'usr_build_rep',
        approvedAt: '2026-11-29T10:00:00Z',
        lines: [],
        totalCents: 0,
      })
      .run();
    const res = (await (await call('/api/orders', { cookie: rep })).json()) as {
      id: string;
      approvedBy: string;
      approvedByName: string | null;
    }[];
    expect(res.find((o) => o.id === 'ord_named')).toMatchObject({
      approvedBy: 'usr_build_rep',
      approvedByName: 'Luka B.',
    });
  });
});
