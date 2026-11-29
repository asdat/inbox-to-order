import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { scopeFor } from '../../src/db/scope';
import { applySeed } from '../../src/seed/apply';
import { searchCatalog } from '../../src/tools/read/search-catalog';
import { ftsQuery } from '../../src/db/products';

beforeAll(async () => {
  await applySeed(env.DB);
});
const ctx = (t: string, e: Cloudflare.Env = env) => ({
  scope: scopeFor(env.DB, t),
  env: e,
  runId: null,
  userId: null,
});

describe('searchCatalog', () => {
  it('falls back to FTS when Vectorize is not bound and stays in the tenant', async () => {
    const r = await searchCatalog.handler({ query: 'A4 80g white', limit: 5 }, ctx('office'));
    expect(r.mode).toBe('fts');
    expect(r.results[0]!.sku.startsWith('OF-PAP-A4-80')).toBe(true);
    expect(r.results.every((x) => x.sku.startsWith('OF-'))).toBe(true);
  });
  it('finds building products by natural words', async () => {
    const r = await searchCatalog.handler({ query: 'cement CEM II 42.5 bag', limit: 5 }, ctx('build'));
    expect(r.results.map((x) => x.sku)).toContain('BM-CEM-II-AM-25');
  });
  it('splits digits from units in tokens like 80g and 25kg', () => {
    expect(ftsQuery('80g 25kg a4')).toBe('"80"* OR "g"* OR "25"* OR "kg"* OR "a4"*'.replace(' OR "g"*', ''));
  });
  it('filters Vectorize by tenant and fuses with FTS', async () => {
    let filter: unknown;
    const fakeEnv = {
      ...env,
      AI: { run: async () => ({ data: [[0.1, 0.2]] }) },
      CATALOG: {
        query: async (_v: number[], opts: { filter: unknown }) => {
          filter = opts.filter;
          return { matches: [{ id: 'office:prd_of-pap-a4-80-box', score: 0.91 }] };
        },
      },
    } as unknown as Cloudflare.Env;
    const r = await searchCatalog.handler({ query: 'A4 80g white', limit: 5 }, ctx('office', fakeEnv));
    expect(filter).toEqual({ tenant_id: 'office' });
    expect(r.mode).toBe('hybrid');
    expect(r.results.find((x) => x.productId === 'prd_of-pap-a4-80-box')?.similarity).toBeCloseTo(0.91);
  });
  it('drops vector hits that are not in the tenant', async () => {
    const fakeEnv = {
      ...env,
      AI: { run: async () => ({ data: [[0.1]] }) },
      CATALOG: { query: async () => ({ matches: [{ id: 'build:prd_bm-cem-ii-am-25', score: 0.99 }] }) },
    } as unknown as Cloudflare.Env;
    const r = await searchCatalog.handler({ query: 'paper', limit: 10 }, ctx('office', fakeEnv));
    expect(r.results.some((x) => x.sku.startsWith('BM-'))).toBe(false);
  });
});
