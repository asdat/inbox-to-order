import type { DraftLine } from '@ito/shared';
import { json, type TenantScope } from './scope';

export interface Order {
  id: string;
  number: string;
  draftId: string;
  customerId: string;
  approvedBy: string;
  approvedAt: string;
  lines: DraftLine[];
  totalCents: number;
  currency: 'EUR';
}
type Row = {
  id: string;
  number: string;
  draft_id: string;
  customer_id: string;
  approved_by: string;
  approved_at: string;
  lines: string;
  total_cents: number;
  currency: 'EUR';
};
const map = (r: Row): Order => ({
  id: r.id,
  number: r.number,
  draftId: r.draft_id,
  customerId: r.customer_id,
  approvedBy: r.approved_by,
  approvedAt: r.approved_at,
  lines: json<DraftLine[]>(r.lines, []),
  totalCents: r.total_cents,
  currency: r.currency,
});

/**
 * Inserts the order only if its draft is now 'approved'. A D1 batch does not abort when an
 * UPDATE changes no rows, so the guard lives in the statement itself.
 */
export function insertStmt(s: TenantScope, o: Omit<Order, 'currency'>): D1PreparedStatement {
  return s.db
    .prepare(
      `INSERT INTO orders (id, tenant_id, number, draft_id, customer_id, approved_by, approved_at, lines, total_cents)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
       WHERE EXISTS (SELECT 1 FROM draft_orders WHERE tenant_id = ?2 AND id = ?4 AND status = 'approved')`,
    )
    .bind(
      o.id,
      s.tenantId,
      o.number,
      o.draftId,
      o.customerId,
      o.approvedBy,
      o.approvedAt,
      JSON.stringify(o.lines),
      o.totalCents,
    );
}
export async function get(s: TenantScope, id: string): Promise<Order | null> {
  const r = await s.db
    .prepare('SELECT * FROM orders WHERE tenant_id = ? AND id = ?')
    .bind(s.tenantId, id)
    .first<Row>();
  return r ? map(r) : null;
}
export async function byDraft(s: TenantScope, draftId: string): Promise<Order | null> {
  const r = await s.db
    .prepare('SELECT * FROM orders WHERE tenant_id = ? AND draft_id = ?')
    .bind(s.tenantId, draftId)
    .first<Row>();
  return r ? map(r) : null;
}
export async function list(s: TenantScope): Promise<Order[]> {
  const { results } = await s.db
    .prepare('SELECT * FROM orders WHERE tenant_id = ? ORDER BY approved_at DESC')
    .bind(s.tenantId)
    .all<Row>();
  return results.map(map);
}
export async function count(s: TenantScope): Promise<number> {
  const r = await s.db
    .prepare('SELECT count(*) AS n FROM orders WHERE tenant_id = ?')
    .bind(s.tenantId)
    .first<{ n: number }>();
  return r?.n ?? 0;
}
