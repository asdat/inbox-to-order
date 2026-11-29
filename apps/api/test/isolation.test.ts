import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { scopeFor } from '../src/db/scope';
import { executeApproved, issueApproval } from '../src/gate/approvals';
import { storeInbound } from '../src/intake/store';
import { applySeed } from '../src/seed/apply';
import {
  checkCredit,
  checkStock,
  convertUnits,
  findCustomer,
  getPrice,
  getProduct,
  searchCatalog,
} from '../src/tools/read';
import { cementFor, makeDraft } from './draft-helpers';
import { call, login } from './helpers';

const office = () => scopeFor(env.DB, 'office');
const build = () => scopeFor(env.DB, 'build');
const ctxOffice = { scope: office(), env, runId: null, userId: null };
let B: {
  draftId: string;
  messageId: string;
  runId: string;
  orderId: string;
  replyId: string;
  fileUrl: string;
};
let officeRep: string;
let officeAdmin: string;

beforeAll(async () => {
  await applySeed(env.DB);
  // Tenant B ("build") data the office side must never reach.
  const d = await makeDraft(build(), cementFor('cus_ah-0210'));
  const { token } = await issueApproval(build(), d.id, { id: 'usr_build_rep', role: 'rep' });
  const o = await executeApproved(env, build(), d.id, token, { id: 'usr_build_rep', role: 'rep' });
  const open = await makeDraft(build(), cementFor('cus_ah-0210'));
  const { messageId } = await storeInbound(
    env,
    build(),
    {
      from: 'x@adriatichomes.example',
      subject: 'PO',
      text: 'x',
      messageIdHeader: '<iso@x>',
      sampleId: null,
      attachments: [{ filename: 'po.pdf', mediaType: 'application/pdf', bytes: new Uint8Array([37]) }],
    },
    'upload',
  );
  B = {
    draftId: open.id,
    messageId: open.messageId,
    runId: open.runId,
    orderId: o.orderId,
    replyId: o.replyId,
    fileUrl: `/api/files/build/${messageId}/po.pdf`,
  };
  await makeDraft(office(), {
    customerId: 'cus_ll-0019',
    lines: [
      { raw: 'paper', productId: 'prd_of-pap-a4-80-box', qty: 2, unit: 'box', confidence: 0.9, note: null },
    ],
    agentFlags: [],
  });
  officeRep = await login('rep@office.demo');
  const admin = await login('admin@demo');
  const sw = await call('/api/session/tenant', {
    method: 'POST',
    body: JSON.stringify({ tenantId: 'office' }),
    cookie: admin,
  });
  officeAdmin = (sw.headers.get('set-cookie') ?? '').split(';')[0]!;
});

describe('tools in the office tenant never see build data', () => {
  it('read tools return notFound or nothing for build ids', async () => {
    expect(await getProduct.handler({ productId: 'prd_bm-cem-ii-am-25' }, ctxOffice)).toEqual({
      notFound: true,
    });
    expect(await checkStock.handler({ productId: 'prd_bm-cem-ii-am-25' }, ctxOffice)).toEqual({
      notFound: true,
    });
    expect(
      (
        await getPrice.handler(
          { customerId: 'cus_ah-0210', productId: 'prd_bm-cem-ii-am-25', qty: 1 },
          ctxOffice,
        )
      ).unitPriceCents,
    ).toBeNull();
    expect(await checkCredit.handler({ customerId: 'cus_kg-0142', totalCents: 1 }, ctxOffice)).toEqual({
      notFound: true,
    });
    expect(
      await convertUnits.handler(
        { productId: 'prd_bm-cem-ii-am-25', qty: 1, fromUnit: 't', toUnit: 'bag' },
        ctxOffice,
      ),
    ).toEqual({ error: 'Product not found' });
    expect(
      (
        await findCustomer.handler(
          { email: 'a@kovac-gradnja.example', name: 'Kovač', customerNumber: 'KG-0142' },
          ctxOffice,
        )
      ).matches,
    ).toEqual([]);
  });

  const queries = [
    'cement',
    'rebar',
    'šljunak',
    'gravel',
    'sand',
    'blocks',
    'beton',
    'mesh Q188',
    'CEM II',
    'armatura',
    'Zement',
    'Kies',
    'pallet blocks',
    'ready-mix C25/30',
    'BM-CEM',
    'insulation EPS',
    'plaster',
    'mortar',
    'PVC pipe',
    'lintel',
  ];
  it.each(queries)('searchCatalog("%s") returns no BM- products', async (q) => {
    const r = await searchCatalog.handler({ query: q, limit: 10 }, ctxOffice);
    expect(r.results.filter((x) => x.sku.startsWith('BM-'))).toEqual([]);
  });
});

describe('API as an office user never reaches build data', () => {
  const get = (p: string) => ({ method: 'GET', path: p, body: undefined as unknown });
  const post = (p: string, body: unknown = {}) => ({ method: 'POST', path: p, body });
  const cases = () => [
    get(`/api/messages/${B.messageId}`),
    get(`/api/runs/${B.runId}`),
    get(B.fileUrl),
    { method: 'PATCH', path: `/api/drafts/${B.draftId}`, body: { acknowledge: [] } },
    post(`/api/drafts/${B.draftId}/approval`),
    post(`/api/drafts/${B.draftId}/approve`, { token: 'x' }),
    post(`/api/drafts/${B.draftId}/reject`, { reason: 'x' }),
    post(`/api/outbound/${B.replyId}/send`),
    post(`/api/messages/${B.messageId}/rerun`, { provider: 'openai' }),
    post('/api/samples/bm-clean-1/send'),
  ];
  for (const who of ['rep', 'admin'] as const) {
    it(`every id route returns 404 for the office ${who}`, async () => {
      const cookie = who === 'rep' ? officeRep : officeAdmin;
      for (const c of cases()) {
        const res = await call(c.path, {
          method: c.method,
          ...(c.method === 'GET' ? {} : { body: JSON.stringify(c.body) }),
          cookie,
        });
        expect({ route: `${c.method} ${c.path}`, status: res.status }).toEqual({
          route: `${c.method} ${c.path}`,
          status: 404,
        });
      }
    });
  }

  it('lists contain only office rows', async () => {
    const msgs = (await (await call('/api/messages', { cookie: officeRep })).json()) as { id: string }[];
    expect(msgs.map((m) => m.id)).not.toContain(B.messageId);
    const rs = (await (await call('/api/runs', { cookie: officeRep })).json()) as { id: string }[];
    expect(rs.map((r) => r.id)).not.toContain(B.runId);
    const os = (await (await call('/api/orders', { cookie: officeRep })).json()) as { id: string }[];
    expect(os.map((o) => o.id)).not.toContain(B.orderId);
    const cs = (await (await call('/api/customers?q=a', { cookie: officeRep })).json()) as { id: string }[];
    expect(
      cs.every((c) =>
        ['cus_ll-0019', 'cus_hc-0102', 'cus_bd-0044', 'cus_na-0311', 'cus_ps-0056', 'cus_vt-0128'].includes(
          c.id,
        ),
      ),
    ).toBe(true);
    const ps = (await (await call('/api/products?q=cement', { cookie: officeRep })).json()) as {
      sku: string;
    }[];
    expect(ps.filter((p) => p.sku.startsWith('BM-'))).toEqual([]);
    const costs = (await (await call('/api/costs', { cookie: officeRep })).json()) as {
      byProvider: { provider: string }[];
      orders: number;
    };
    expect(costs.orders).toBe(0);
  });
});
