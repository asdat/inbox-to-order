import { json, type TenantScope } from './scope';

export interface ProductAttributes {
  kgPerUnit?: number;
  unitsPerPallet?: number;
  tPerM3?: number;
  [k: string]: unknown;
}
export interface Product {
  id: string;
  sku: string;
  name: string;
  description: string;
  unit: string;
  packSize: number;
  minQty: number;
  attributes: ProductAttributes;
}
type Row = {
  id: string;
  sku: string;
  name: string;
  description: string;
  unit: string;
  pack_size: number;
  min_qty: number;
  attributes: string;
};
const map = (r: Row): Product => ({
  id: r.id,
  sku: r.sku,
  name: r.name,
  description: r.description,
  unit: r.unit,
  packSize: r.pack_size,
  minQty: r.min_qty,
  attributes: json<ProductAttributes>(r.attributes, {}),
});

export async function get(s: TenantScope, id: string): Promise<Product | null> {
  const r = await s.db
    .prepare('SELECT * FROM products WHERE tenant_id = ? AND id = ?')
    .bind(s.tenantId, id)
    .first<Row>();
  return r ? map(r) : null;
}
export async function bySku(s: TenantScope, sku: string): Promise<Product | null> {
  const r = await s.db
    .prepare('SELECT * FROM products WHERE tenant_id = ? AND sku = ?')
    .bind(s.tenantId, sku)
    .first<Row>();
  return r ? map(r) : null;
}
export async function getMany(s: TenantScope, ids: string[]): Promise<Product[]> {
  if (ids.length === 0) return [];
  const { results } = await s.db
    .prepare(`SELECT * FROM products WHERE tenant_id = ? AND id IN (SELECT value FROM json_each(?))`)
    .bind(s.tenantId, JSON.stringify(ids))
    .all<Row>();
  const byId = new Map(results.map((r) => [r.id, map(r)]));
  return ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
}
export async function count(s: TenantScope): Promise<number> {
  const r = await s.db
    .prepare('SELECT count(*) AS n FROM products WHERE tenant_id = ?')
    .bind(s.tenantId)
    .first<{ n: number }>();
  return r?.n ?? 0;
}
export async function all(s: TenantScope): Promise<Product[]> {
  const { results } = await s.db
    .prepare('SELECT * FROM products WHERE tenant_id = ? ORDER BY sku')
    .bind(s.tenantId)
    .all<Row>();
  return results.map(map);
}

/** Turns free user text into a safe FTS5 query: quoted tokens with prefix match, OR-joined. */
export function ftsQuery(text: string): string | null {
  const tokens = text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    // "80g" / "25kg" → "80", "g" / "25", "kg": catalogue text writes "80 g", "25 kg".
    .flatMap((t) => (/^\d+\p{L}+$/u.test(t) ? [t.match(/^\d+/)![0], t.replace(/^\d+/, '')] : [t]))
    .filter((t) => t.length > 1 || /\d/.test(t))
    .slice(0, 12);
  if (tokens.length === 0) return null;
  return tokens.map((t) => `"${t}"*`).join(' OR ');
}

export async function fts(s: TenantScope, q: string, limit: number): Promise<{ id: string; rank: number }[]> {
  const match = ftsQuery(q);
  if (!match) return [];
  const { results } = await s.db
    .prepare(
      `SELECT product_id AS id, bm25(products_fts, 5.0, 2.0, 1.0) AS rank FROM products_fts
       WHERE products_fts MATCH ? AND tenant_id = ? ORDER BY rank LIMIT ?`,
    )
    .bind(match, s.tenantId, limit)
    .all<{ id: string; rank: number }>();
  return results;
}
