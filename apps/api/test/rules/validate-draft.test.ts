import { env } from 'cloudflare:workers';
import type { ExtractedOrder, ProposedDraft } from '@ito/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { scopeFor } from '../../src/db/scope';
import { MAX_LINE_QTY, validateDraft } from '../../src/rules/validate-draft';
import { applySeed } from '../../src/seed/apply';

const s = () => scopeFor(env.DB, 'build');
const today = '2026-11-29';
const line = (productId: string | null, qty: number, unit: string, confidence = 0.95) => ({
  raw: 'x',
  productId,
  qty,
  unit,
  confidence,
  note: null,
});
const draft = (
  lines: ProposedDraft['lines'],
  customerId: string | null = 'cus_ah-0210',
  agentFlags: ProposedDraft['agentFlags'] = [],
): ProposedDraft => ({
  customerId,
  lines,
  agentFlags,
});
const extracted = (requestedDelivery: string | null): ExtractedOrder => ({
  isOrder: true,
  language: 'en',
  customerHints: { name: null, email: 'a@b.example', customerNumber: null },
  lines: [],
  requestedDelivery,
  deliveryAddress: null,
  notes: null,
});
const SENDER = 'sender_unverified:order';
/** Flag ids, without the sender check: most tests here are about the other rules. */
const codes = (r: { flags: { id: string }[] }) =>
  r.flags
    .map((f) => f.id)
    .filter((id) => id !== SENDER)
    .sort();
const verified = (address: string) => ({ address, verified: true });
const senderFlag = (r: { flags: { id: string; reason: string }[] }) => r.flags.find((f) => f.id === SENDER);
const ctx = {
  extracted: null,
  today,
  sender: { address: 'procurement@adriatichomes.example', verified: true },
};

beforeAll(async () => {
  await applySeed(env.DB);
  await env.DB.prepare(
    "INSERT INTO products (id, tenant_id, sku, name, unit) VALUES ('prd_bm-noprice', 'build', 'BM-NOPRICE', 'No price item', 'piece')",
  ).run();
  await env.DB.prepare(
    "INSERT INTO stock (tenant_id, product_id, qty_available) VALUES ('build', 'prd_bm-noprice', 100)",
  ).run();
});

describe('validateDraft rules', () => {
  it('clean draft has no flags and prices the lines', async () => {
    const r = await validateDraft(s(), draft([line('prd_bm-cem-ii-am-25', 10, 'bag')]), {
      ...ctx,
      sender: verified('procurement@adriatichomes.example'),
    });
    expect(r.flags).toEqual([]);
    expect(r.lines[0]).toMatchObject({ sku: 'BM-CEM-II-AM-25', unitPriceCents: 690, lineTotalCents: 6900 });
    expect(r.totalCents).toBe(6900);
  });
  it('unknown customer blocks', async () => {
    const r = await validateDraft(s(), draft([line('prd_bm-cem-ii-am-25', 1, 'bag')], null), ctx);
    expect(r.flags.find((f) => f.code === 'unknown_customer')).toMatchObject({
      severity: 'block',
      id: 'unknown_customer:order',
      source: 'rules',
    });
  });
  it('a customer of another tenant is unknown', async () => {
    const r = await validateDraft(s(), draft([line('prd_bm-cem-ii-am-25', 1, 'bag')], 'cus_ll-0019'), ctx);
    expect(r.customerId).toBeNull();
    expect(codes(r)).toContain('unknown_customer:order');
  });
  it('unmatched line blocks', async () => {
    const r = await validateDraft(
      s(),
      draft([line(null, 1, 'bag'), line('prd_of-pap-a4-80-rm', 1, 'ream')]),
      ctx,
    );
    expect(codes(r)).toEqual(['line_unmatched:0', 'line_unmatched:1']);
    expect(r.flags.every((f) => f.severity === 'block')).toBe(true);
  });
  it('non-integer bags and zero quantities block', async () => {
    const r = await validateDraft(
      s(),
      draft([line('prd_bm-cem-ii-am-25', 2.5, 'bag'), line('prd_bm-agg-0-32', 0, 't')]),
      ctx,
    );
    expect(codes(r)).toEqual(['qty_invalid:0', 'qty_invalid:1']);
  });
  it('a quantity above the per-line ceiling blocks, so a typo cannot reach approval', async () => {
    const r = await validateDraft(
      s(),
      draft([
        line('prd_bm-cem-ii-am-25', MAX_LINE_QTY + 1, 'bag'),
        line('prd_bm-agg-0-32', MAX_LINE_QTY, 't'),
      ]),
      ctx,
    );
    expect(codes(r)).toContain('qty_invalid:0');
    expect(codes(r)).not.toContain('qty_invalid:1');
    expect(r.flags.find((f) => f.id === 'qty_invalid:0')).toMatchObject({ severity: 'block' });
  });
  it('the stock warning reads correctly when nothing is in stock', async () => {
    const r = await validateDraft(s(), draft([line('prd_bm-rebar-b500-12', 10, 't')], 'cus_bh-0077'), ctx);
    expect(r.flags.find((x) => x.code === 'stock_short')!.reason).not.toMatch(/\d+ (piece|t|bag) of/);
  });
  it('fractional tonnes are fine', async () => {
    const r = await validateDraft(s(), draft([line('prd_bm-agg-0-32', 12.5, 't')]), ctx);
    expect(r.flags).toEqual([]);
  });
  it('missing price blocks', async () => {
    const r = await validateDraft(s(), draft([line('prd_bm-noprice', 1, 'piece')]), ctx);
    expect(codes(r)).toEqual(['price_missing:0']);
  });
  it('low confidence warns', async () => {
    const r = await validateDraft(s(), draft([line('prd_bm-cem-ii-am-25', 1, 'bag', 0.6)]), ctx);
    expect(r.flags[0]).toMatchObject({ id: 'low_match:0', severity: 'warn' });
  });
  it('stock short warns with the available quantity', async () => {
    const r = await validateDraft(s(), draft([line('prd_bm-rebar-b500-12', 10, 't')], 'cus_bh-0077'), ctx);
    const f = r.flags.find((x) => x.code === 'stock_short')!;
    expect(f).toMatchObject({ id: 'stock_short:0', severity: 'warn' });
    expect(f.reason).toContain('8');
    expect(r.lines[0]!.stockAvailable).toBe(8);
  });
  it('credit breach warns', async () => {
    const r = await validateDraft(s(), draft([line('prd_bm-cem-ii-am-25', 200, 'bag')], 'cus_kg-0142'), ctx);
    expect(codes(r)).toEqual(['credit_exceeded:order']);
  });
  it('below minimum quantity warns', async () => {
    const r = await validateDraft(s(), draft([line('prd_bm-rmc-c25-30', 2, 'm3')]), ctx);
    expect(codes(r)).toEqual(['below_min_qty:0']);
  });
  it('past delivery date warns', async () => {
    const r = await validateDraft(s(), draft([line('prd_bm-cem-ii-am-25', 1, 'bag')]), {
      extracted: extracted('2026-01-05'),
      today,
    });
    expect(codes(r)).toEqual(['date_past:order']);
  });
  it('a line unit that differs from the sales unit warns as unit_assumed', async () => {
    const r = await validateDraft(s(), draft([line('prd_bm-cem-ii-am-25', 2, 't')]), ctx);
    expect(codes(r)).toEqual(['unit_assumed:0']);
    expect(r.lines[0]!.unit).toBe('bag');
  });
  it('keeps agent flags as warn with source agent, without duplicating rule flags', async () => {
    const r = await validateDraft(
      s(),
      draft([line('prd_bm-cem-ii-am-25', 1, 'bag')], 'cus_ah-0210', [
        { code: 'sku_ambiguous', lineIndex: 0, reason: 'Two cements fit' },
      ]),
      ctx,
    );
    expect(r.flags).toEqual([
      {
        id: 'sku_ambiguous:0',
        code: 'sku_ambiguous',
        severity: 'warn',
        lineIndex: 0,
        reason: 'Two cements fit',
        source: 'agent',
        acknowledged: false,
      },
    ]);
  });
  it('acknowledges warn flags but never block flags', async () => {
    const r = await validateDraft(s(), draft([line('prd_bm-cem-ii-am-25', 1, 'bag', 0.5)], null), {
      ...ctx,
      acknowledged: ['low_match:0', 'unknown_customer:order'],
    });
    expect(r.flags.find((f) => f.id === 'low_match:0')!.acknowledged).toBe(true);
    expect(r.flags.find((f) => f.id === 'unknown_customer:order')!.acknowledged).toBe(false);
  });
  describe('sender check (impersonation)', () => {
    const run = (sender: { address: string; verified: boolean } | null | undefined) =>
      validateDraft(s(), draft([line('prd_bm-cem-ii-am-25', 1, 'bag')], 'cus_ah-0210'), { ...ctx, sender });
    it('accepts an authenticated sender on the customer domain, in any case', async () => {
      expect(senderFlag(await run(verified('Procurement@AdriaticHomes.example')))).toBeUndefined();
    });
    it('warns when the sender is not on the customer domains', async () => {
      // An outsider names a real customer in the body ("customer no. AH-0210"); the agent can match
      // the account, so only the real From address tells the rep the order did not come from it.
      expect(senderFlag(await run(verified('orders@attacker.example')))).toMatchObject({
        severity: 'warn',
        source: 'rules',
      });
    });
    it('warns when the From domain is right but not authenticated (spoofed header)', async () => {
      const f = senderFlag(await run({ address: 'procurement@adriatichomes.example', verified: false }));
      expect(f?.reason).toMatch(/could not be authenticated/);
    });
    it.each([
      undefined,
      null,
      { address: '', verified: true },
      { address: 'not-an-address', verified: true },
    ])('fails closed when the sender is missing or unparseable (%j)', async (sender) => {
      expect(senderFlag(await run(sender))?.reason).toBe('The message has no usable sender address.');
    });
    it.each([
      'x@attacker.example@adriatichomes.example',
      '"x@attacker.example"@adriatichomes.example',
      'Procurement <procurement@adriatichomes.example>',
      'procurement@adriatichomes.example (x@attacker.example)',
    ])('treats ambiguous addresses as unverified: %s', async (address) => {
      expect(senderFlag(await run(verified(address)))).toBeDefined();
    });
    it('does not raise the sender flag when no customer is matched', async () => {
      const r = await validateDraft(s(), draft([line('prd_bm-cem-ii-am-25', 1, 'bag')], null), ctx);
      expect(senderFlag(r)).toBeUndefined();
    });
  });
  it('changing a short line to an in-stock SKU clears stock_short (Review Focus 4)', async () => {
    const short = await validateDraft(
      s(),
      draft([line('prd_bm-rebar-b500-12', 10, 't')], 'cus_bh-0077'),
      ctx,
    );
    expect(codes(short)).toContain('stock_short:0');
    const fixed = await validateDraft(
      s(),
      draft([line('prd_bm-cem-ii-am-25', 10, 'bag')], 'cus_bh-0077'),
      ctx,
    );
    expect(codes(fixed)).not.toContain('stock_short:0');
  });
});
