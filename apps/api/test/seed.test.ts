import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { seedData } from '../src/seed/data';
import { applySeed } from '../src/seed/apply';

describe('seedData', () => {
  const data = seedData();
  it('has two tenants with 250–350 products each', () => {
    expect(data.map((t) => t.tenant.id).sort()).toEqual(['build', 'office']);
    for (const t of data) {
      expect(t.products.length).toBeGreaterThanOrEqual(250);
      expect(t.products.length).toBeLessThanOrEqual(350);
    }
  });
  it('uses tenant SKU prefixes and unique SKUs', () => {
    for (const t of data) {
      const prefix = t.tenant.id === 'office' ? 'OF-' : 'BM-';
      expect(t.products.every((p) => p.sku.startsWith(prefix))).toBe(true);
      expect(new Set(t.products.map((p) => p.sku)).size).toBe(t.products.length);
    }
  });
  it('uses only .example customer domains', () => {
    for (const t of data)
      for (const c of t.customers) for (const d of c.emailDomains) expect(d).toMatch(/\.example$/);
  });
  it('is deterministic', () => {
    expect(JSON.stringify(seedData())).toBe(JSON.stringify(data));
  });
  it('keeps the edge cases the evals rely on', () => {
    const build = data.find((t) => t.tenant.id === 'build')!;
    const kg = build.customers.find((c) => c.customerNumber === 'KG-0142')!;
    expect(kg.creditLimitCents).toBe(1_000_000);
    expect(kg.balanceCents).toBe(892_000);
    for (const t of data) expect(t.stock.some((s) => s.qty === 0)).toBe(true);
    expect(data.some((t) => t.products.some((p) => p.minQty > 1))).toBe(true);
  });
});

it('applySeed is idempotent', async () => {
  const counts = async () =>
    Promise.all(
      ['tenants', 'users', 'customers', 'products', 'products_fts', 'stock', 'price_list_items'].map(
        async (t) => (await env.DB.prepare(`SELECT count(*) AS n FROM ${t}`).first<{ n: number }>())!.n,
      ),
    );
  await applySeed(env.DB);
  const first = await counts();
  await applySeed(env.DB);
  expect(await counts()).toEqual(first);
  expect(first[3]).toBeGreaterThan(500);
  expect(first[4]).toBe(first[3]);
});
