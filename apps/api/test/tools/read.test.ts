import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { scopeFor } from '../../src/db/scope';
import { applySeed } from '../../src/seed/apply';
import {
  checkCredit,
  checkStock,
  convertUnits,
  findCustomer,
  getPrice,
  getProduct,
} from '../../src/tools/read';

beforeAll(async () => {
  await applySeed(env.DB);
});
const ctx = (t: string) => ({ scope: scopeFor(env.DB, t), env, runId: null, userId: null });

describe('read tools', () => {
  it('findCustomer matches by sender domain within the tenant only', async () => {
    const hit = await findCustomer.handler(
      { email: 'ivana.kovac@kovac-gradnja.example', name: null, customerNumber: null },
      ctx('build'),
    );
    expect(hit.matches[0]).toMatchObject({ id: 'cus_kg-0142', matchedBy: 'domain', score: 1 });
    const miss = await findCustomer.handler(
      { email: 'ivana.kovac@kovac-gradnja.example', name: null, customerNumber: null },
      ctx('office'),
    );
    expect(miss.matches).toEqual([]);
  });
  it('findCustomer finds by customer number and by name', async () => {
    expect(
      (await findCustomer.handler({ email: null, name: null, customerNumber: 'bh-0077' }, ctx('build')))
        .matches[0]?.id,
    ).toBe('cus_bh-0077');
    expect(
      (await findCustomer.handler({ email: null, name: 'Adriatic', customerNumber: null }, ctx('build')))
        .matches[0]?.matchedBy,
    ).toBe('name');
  });
  it('findCustomer ignores free-mail domains', async () => {
    expect(
      (
        await findCustomer.handler(
          { email: 'demo.buyer.example@gmail.com', name: null, customerNumber: null },
          ctx('build'),
        )
      ).matches,
    ).toEqual([]);
  });
  it('checkCredit flags a breach for KG-0142', async () => {
    const r = await checkCredit.handler({ customerId: 'cus_kg-0142', totalCents: 200_000 }, ctx('build'));
    expect(r).toMatchObject({
      limitCents: 1_000_000,
      balanceCents: 892_000,
      availableCents: 108_000,
      exceeded: true,
    });
  });
  it('getProduct returns notFound for another tenant id', async () => {
    expect(await getProduct.handler({ productId: 'prd_bm-cem-ii-am-25' }, ctx('office'))).toEqual({
      notFound: true,
    });
    expect(await getProduct.handler({ productId: 'prd_bm-cem-ii-am-25' }, ctx('build'))).toMatchObject({
      sku: 'BM-CEM-II-AM-25',
      unit: 'bag',
    });
  });
  it('checkStock and getPrice read the tenant data', async () => {
    expect(await checkStock.handler({ productId: 'prd_bm-rebar-b500-12' }, ctx('build'))).toEqual({
      available: 8,
    });
    const price = await getPrice.handler(
      { customerId: 'cus_kg-0142', productId: 'prd_bm-cem-ii-am-25', qty: 10 },
      ctx('build'),
    );
    expect(price.unitPriceCents).toBe(Math.round(690 * 0.94));
    expect(
      (
        await getPrice.handler(
          { customerId: 'cus_kg-0142', productId: 'prd_bm-cem-ii-am-25', qty: 1 },
          ctx('office'),
        )
      ).unitPriceCents,
    ).toBeNull();
  });
  it('convertUnits uses product data', async () => {
    expect(
      await convertUnits.handler(
        { productId: 'prd_bm-cem-ii-am-25', qty: 2, fromUnit: 't', toUnit: 'bag' },
        ctx('build'),
      ),
    ).toEqual({ qty: 80, factor: 40 });
    expect(
      await convertUnits.handler(
        { productId: 'prd_bm-cem-ii-am-25', qty: 2, fromUnit: 't', toUnit: 'bag' },
        ctx('office'),
      ),
    ).toEqual({ error: 'Product not found' });
  });
});
