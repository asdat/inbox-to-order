import type { TenantScope } from './scope';

export async function get(s: TenantScope, productId: string): Promise<number> {
  const r = await s.db
    .prepare('SELECT qty_available AS q FROM stock WHERE tenant_id = ? AND product_id = ?')
    .bind(s.tenantId, productId)
    .first<{ q: number }>();
  return r?.q ?? 0;
}
