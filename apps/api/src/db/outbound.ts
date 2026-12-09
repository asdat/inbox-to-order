import { nowIso, type TenantScope } from './scope';

export interface Outbound {
  id: string;
  orderId: string;
  to: string;
  subject: string;
  body: string;
  status: 'draft' | 'sent';
  sentAt: string | null;
}
type Row = {
  id: string;
  order_id: string;
  to_addr: string;
  subject: string;
  body: string;
  status: Outbound['status'];
  sent_at: string | null;
};
const map = (r: Row): Outbound => ({
  id: r.id,
  orderId: r.order_id,
  to: r.to_addr,
  subject: r.subject,
  body: r.body,
  status: r.status,
  sentAt: r.sent_at,
});

export function insertStmt(s: TenantScope, o: Omit<Outbound, 'status' | 'sentAt'>): D1PreparedStatement {
  return (
    s.db
      // Only for an order that exists (see orders.insertStmt).
      .prepare(
        `INSERT INTO outbound_messages (id, tenant_id, order_id, to_addr, subject, body)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE EXISTS (SELECT 1 FROM orders WHERE tenant_id = ?2 AND id = ?3)`,
      )
      .bind(o.id, s.tenantId, o.orderId, o.to, o.subject, o.body)
  );
}
export async function get(s: TenantScope, id: string): Promise<Outbound | null> {
  const r = await s.db
    .prepare('SELECT * FROM outbound_messages WHERE tenant_id = ? AND id = ?')
    .bind(s.tenantId, id)
    .first<Row>();
  return r ? map(r) : null;
}
export async function byOrder(s: TenantScope, orderId: string): Promise<Outbound | null> {
  const r = await s.db
    .prepare('SELECT * FROM outbound_messages WHERE tenant_id = ? AND order_id = ?')
    .bind(s.tenantId, orderId)
    .first<Row>();
  return r ? map(r) : null;
}
export async function markSent(s: TenantScope, id: string): Promise<boolean> {
  const r = await s.db
    .prepare(
      "UPDATE outbound_messages SET status = 'sent', sent_at = ? WHERE tenant_id = ? AND id = ? AND status = 'draft'",
    )
    .bind(nowIso(), s.tenantId, id)
    .run();
  return r.meta.changes === 1;
}
