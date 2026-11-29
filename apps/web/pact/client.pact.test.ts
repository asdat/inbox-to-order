// @vitest-environment node
import { MatchersV3, PactV4 } from '@pact-foundation/pact';
import { describe, expect, it } from 'vitest';
import { api, ApiError, setApiBase } from '../src/api/client';

const { like, eachLike, string, integer, decimal, number, fromProviderState } = MatchersV3;
const pact = new PactV4({
  consumer: 'web',
  provider: 'api',
  dir: new URL('../../../pacts', import.meta.url).pathname,
  logLevel: 'warn',
});
const REP = 'office rep with a draft awaiting approval';
const APPROVED = 'draft already approved';

const line = {
  raw: string('20 boxes of A4 white 80g'),
  productId: string('prd_of-pap-a4-80-box'),
  sku: string('OF-PAP-A4-80-BOX'),
  name: string('Copy paper A4 80 g white, box of 5 reams'),
  qty: number(20),
  unit: string('box'),
  unitPriceCents: integer(2010),
  lineTotalCents: integer(40200),
  confidence: number(0.95),
  stockAvailable: integer(298),
};
const draft = {
  id: string('drf_pact'),
  tenantId: string('office'),
  messageId: string('msg_pact'),
  runId: string('run_pact'),
  customerId: string('cus_ll-0019'),
  customer: like({ id: 'cus_ll-0019', name: 'Lumen Legal LLP', customerNumber: 'LL-0019' }),
  lines: eachLike(line),
  flags: [],
  totalCents: integer(40200),
  currency: 'EUR',
  status: 'awaiting_approval',
  failureReason: null,
  createdAt: string('2026-11-29T10:00:00.000Z'),
};

describe('web → api contract', () => {
  it('me', () =>
    pact
      .addInteraction()
      .given(REP)
      .uponReceiving('a request for the signed-in user')
      .withRequest('GET', '/api/me')
      .willRespondWith(200, (b) =>
        b.jsonBody({
          user: like({ id: 'usr_office_rep', name: 'Ana R.' }),
          role: 'rep',
          activeTenant: 'office',
          tenants: eachLike({
            id: string('office'),
            name: string('Officeline Supplies'),
            niche: string('office'),
            provider: string('anthropic'),
            models: like({ anthropic: { extract: 'claude-haiku-5-5', resolve: 'claude-sonnet-5-5' } }),
            inboxAddress: string('office@orders.asdat.dev'),
          }),
        }),
      )
      .executeTest(async (mock) => {
        setApiBase(mock.url);
        expect((await api.me()).role).toBe('rep');
      }));

  it('listMessages, empty', () =>
    pact
      .addInteraction()
      .given('no messages')
      .uponReceiving('a request for the inbox with no messages')
      .withRequest('GET', '/api/messages')
      .willRespondWith(200, (b) => b.jsonBody([]))
      .executeTest(async (mock) => {
        setApiBase(mock.url);
        expect(await api.messages()).toEqual([]);
      }));

  it('getMessage', () =>
    pact
      .addInteraction()
      .given(REP)
      .uponReceiving('a request for a message with its draft')
      .withRequest('GET', '/api/messages/msg_pact')
      .willRespondWith(200, (b) =>
        b.jsonBody({
          message: like({
            id: 'msg_pact',
            from: 'office@lumenlegal.example',
            subject: 'Monthly supplies',
            receivedAt: '2026-11-29T10:00:00.000Z',
            status: 'awaiting_approval',
            source: 'sample',
            hasPdf: false,
          }),
          bodyText: string('Hi team, 20 boxes of A4 white 80g please.'),
          attachments: [],
          drafts: eachLike({ ...draft, extracted: like({ isOrder: true }) }),
          runs: eachLike({
            id: string('run_pact'),
            messageId: string('msg_pact'),
            provider: string('anthropic'),
            model: string('claude-sonnet-5-5'),
            status: string('succeeded'),
            costUsd: decimal(0.012),
            latencyMs: integer(4200),
          }),
        }),
      )
      .executeTest(async (mock) => {
        setApiBase(mock.url);
        const d = await api.message('msg_pact');
        expect(d.drafts[0]!.status).toBe('awaiting_approval');
      }));

  it('patchDraft', () =>
    pact
      .addInteraction()
      .given(REP)
      .uponReceiving('a draft edit that changes a quantity')
      .withRequest('PATCH', '/api/drafts/drf_pact', (b) =>
        b.headers({ 'content-type': 'application/json' }).jsonBody({
          lines: [
            { raw: '20 boxes of A4 white 80g', productId: 'prd_of-pap-a4-80-box', qty: 25, unit: 'box' },
          ],
        }),
      )
      .willRespondWith(200, (b) => b.jsonBody({ ...draft, extracted: like({ isOrder: true }) }))
      .executeTest(async (mock) => {
        setApiBase(mock.url);
        const d = await api.patchDraft('drf_pact', {
          lines: [
            { raw: '20 boxes of A4 white 80g', productId: 'prd_of-pap-a4-80-box', qty: 25, unit: 'box' },
          ],
        });
        expect(d.id).toBe('drf_pact');
      }));

  it('issueApproval', () =>
    pact
      .addInteraction()
      .given(REP)
      .uponReceiving('a request for an approval token')
      .withRequest('POST', '/api/drafts/drf_pact/approval', (b) =>
        b.headers({ 'content-type': 'application/json' }).jsonBody({}),
      )
      .willRespondWith(200, (b) =>
        b.jsonBody({ token: string('tok'), expiresAt: string('2026-11-29T10:10:00.000Z') }),
      )
      .executeTest(async (mock) => {
        setApiBase(mock.url);
        expect((await api.requestApproval('drf_pact')).token).toBeTruthy();
      }));

  it('approve, 200', () =>
    pact
      .addInteraction()
      .given(REP, { withToken: true })
      .uponReceiving('an approval with a valid token')
      .withRequest('POST', '/api/drafts/drf_pact/approve', (b) =>
        b
          .headers({ 'content-type': 'application/json' })
          .jsonBody({ token: fromProviderState('${token}', 'tok') }),
      )
      .willRespondWith(200, (b) =>
        b.jsonBody({ orderId: string('ord_1'), number: string('OL-1001'), replyId: string('out_1') }),
      )
      .executeTest(async (mock) => {
        setApiBase(mock.url);
        expect((await api.approve('drf_pact', 'tok')).number).toBe('OL-1001');
      }));

  it('approve, 409 when already approved', () =>
    pact
      .addInteraction()
      .given(APPROVED)
      .uponReceiving('an approval of a draft that is already approved')
      .withRequest('POST', '/api/drafts/drf_pact/approve', (b) =>
        b.headers({ 'content-type': 'application/json' }).jsonBody({ token: 'stale' }),
      )
      .willRespondWith(409, (b) => b.jsonBody({ reason: string('Draft is approved') }))
      .executeTest(async (mock) => {
        setApiBase(mock.url);
        const err = await api.approve('drf_pact', 'stale').catch((e: unknown) => e);
        expect(err).toBeInstanceOf(ApiError);
        expect((err as ApiError).status).toBe(409);
      }));

  it('listOrders', () =>
    pact
      .addInteraction()
      .given(APPROVED)
      .uponReceiving('a request for orders')
      .withRequest('GET', '/api/orders')
      .willRespondWith(200, (b) =>
        b.jsonBody(
          eachLike({
            id: string('ord_1'),
            number: string('OL-1001'),
            draftId: string('drf_pact'),
            customer: like({ id: 'cus_ll-0019', name: 'Lumen Legal LLP' }),
            approvedBy: string('usr_office_rep'),
            totalCents: integer(40200),
            currency: 'EUR',
            reply: like({ id: 'out_1', status: 'draft' }),
            lines: eachLike(line),
          }),
        ),
      )
      .executeTest(async (mock) => {
        setApiBase(mock.url);
        expect((await api.orders())[0]!.number).toBe('OL-1001');
      }));
});
