import type { TenantScope } from './scope';

export async function get(s: TenantScope, customerId: string, productId: string): Promise<number | null> {
  const r = await s.db
    .prepare(
      `SELECT i.unit_price_cents AS p FROM customers c
       JOIN price_list_items i ON i.price_list_id = c.price_list_id AND i.tenant_id = c.tenant_id
       WHERE c.tenant_id = ? AND c.id = ? AND i.product_id = ?`,
    )
    .bind(s.tenantId, customerId, productId)
    .first<{ p: number }>();
  return r?.p ?? null;
}

/** The tenant's default list price, used when no customer is known yet. */
export async function listPrice(s: TenantScope, productId: string): Promise<number | null> {
  const r = await s.db
    .prepare(
      `SELECT i.unit_price_cents AS p FROM price_list_items i JOIN price_lists l ON l.id = i.price_list_id
       WHERE i.tenant_id = ? AND i.product_id = ? ORDER BY l.id LIMIT 1`,
    )
    .bind(s.tenantId, productId)
    .first<{ p: number }>();
  return r?.p ?? null;
}
