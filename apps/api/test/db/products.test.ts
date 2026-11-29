import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { scopeFor } from '../../src/db/scope';
import * as products from '../../src/db/products';
import * as messages from '../../src/db/messages';

async function insertProduct(tenant: string, id: string, sku: string, name: string) {
  await env.DB.prepare(
    `INSERT INTO products (id, tenant_id, sku, name, description, unit, pack_size, min_qty, attributes)
     VALUES (?, ?, ?, ?, ?, 'box', 1, 1, '{}')`,
  )
    .bind(id, tenant, sku, name, name)
    .run();
}

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO tenants (id, name, niche, settings) VALUES ('office','Officeline','office','{}')",
    ),
    env.DB.prepare(
      "INSERT OR IGNORE INTO tenants (id, name, niche, settings) VALUES ('build','NordBuild','build','{}')",
    ),
  ]);
  await insertProduct('office', 'o1', 'OF-PAP-A4-80', 'Copy paper A4 80 g white');
  await insertProduct('office', 'o2', 'OF-PEN-BL', 'Ballpoint pen blue');
  await insertProduct('build', 'b1', 'BM-PAP-BAG', 'Paper cement bag');
  await insertProduct('build', 'b2', 'BM-CEM-25', 'Cement 25 kg');
});

describe('tenant-scoped products', () => {
  it('fts returns only the scoped tenant', async () => {
    const hits = await products.fts(scopeFor(env.DB, 'office'), 'paper', 10);
    expect(hits.map((h) => h.id)).toEqual(['o1']);
  });
  it('get does not cross tenants', async () => {
    expect(await products.get(scopeFor(env.DB, 'office'), 'b1')).toBeNull();
    expect((await products.get(scopeFor(env.DB, 'build'), 'b1'))?.sku).toBe('BM-PAP-BAG');
  });
  it('fts survives punctuation in user text', async () => {
    const hits = await products.fts(scopeFor(env.DB, 'office'), 'A4 "80g" (white)', 10);
    expect(Array.isArray(hits)).toBe(true);
  });
});

describe('message header dedupe', () => {
  const base = {
    from: 'a@x.example',
    subject: 's',
    bodyText: 't',
    r2Key: 'k',
    source: 'upload' as const,
    sampleId: null,
  };
  it('rejects a duplicate header within a tenant but not across tenants', async () => {
    await messages.insert(scopeFor(env.DB, 'office'), { ...base, id: 'm1', messageIdHeader: '<h@x>' });
    await expect(
      messages.insert(scopeFor(env.DB, 'office'), { ...base, id: 'm2', messageIdHeader: '<h@x>' }),
    ).rejects.toThrow(/UNIQUE/);
    await messages.insert(scopeFor(env.DB, 'build'), { ...base, id: 'm3', messageIdHeader: '<h@x>' });
    expect((await messages.findByHeaderId(scopeFor(env.DB, 'office'), '<h@x>'))?.id).toBe('m1');
  });
});
