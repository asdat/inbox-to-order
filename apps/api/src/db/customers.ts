import { json, type TenantScope } from './scope';

export interface Customer {
  id: string;
  customerNumber: string;
  name: string;
  emailDomains: string[];
  contactEmail: string | null;
  shippingAddress: string | null;
  creditLimitCents: number;
  balanceCents: number;
  priceListId: string | null;
}
type Row = {
  id: string;
  customer_number: string;
  name: string;
  email_domains: string;
  contact_email: string | null;
  shipping_address: string | null;
  credit_limit_cents: number;
  balance_cents: number;
  price_list_id: string | null;
};
const map = (r: Row): Customer => ({
  id: r.id,
  customerNumber: r.customer_number,
  name: r.name,
  emailDomains: json<string[]>(r.email_domains, []),
  contactEmail: r.contact_email,
  shippingAddress: r.shipping_address,
  creditLimitCents: r.credit_limit_cents,
  balanceCents: r.balance_cents,
  priceListId: r.price_list_id,
});

export async function get(s: TenantScope, id: string): Promise<Customer | null> {
  const r = await s.db
    .prepare('SELECT * FROM customers WHERE tenant_id = ? AND id = ?')
    .bind(s.tenantId, id)
    .first<Row>();
  return r ? map(r) : null;
}
export async function byNumber(s: TenantScope, num: string): Promise<Customer | null> {
  const r = await s.db
    .prepare('SELECT * FROM customers WHERE tenant_id = ? AND customer_number = ? COLLATE NOCASE')
    .bind(s.tenantId, num)
    .first<Row>();
  return r ? map(r) : null;
}
export async function findByEmailDomain(s: TenantScope, domain: string): Promise<Customer[]> {
  const { results } = await s.db
    .prepare(
      'SELECT c.* FROM customers c, json_each(c.email_domains) d WHERE c.tenant_id = ? AND lower(d.value) = lower(?)',
    )
    .bind(s.tenantId, domain)
    .all<Row>();
  return results.map(map);
}
export async function search(s: TenantScope, q: string, limit = 10): Promise<Customer[]> {
  const { results } = await s.db
    .prepare(
      'SELECT * FROM customers WHERE tenant_id = ? AND (name LIKE ? OR customer_number LIKE ?) ORDER BY name LIMIT ?',
    )
    .bind(s.tenantId, `%${q}%`, `%${q}%`, limit)
    .all<Row>();
  return results.map(map);
}
export async function list(s: TenantScope): Promise<Customer[]> {
  const { results } = await s.db
    .prepare('SELECT * FROM customers WHERE tenant_id = ? ORDER BY name')
    .bind(s.tenantId)
    .all<Row>();
  return results.map(map);
}
/** Adds an order's total to the balance, only if that order exists (for the order batch). */
export function addBalanceStmt(
  s: TenantScope,
  id: string,
  cents: number,
  orderId: string,
): D1PreparedStatement {
  return s.db
    .prepare(
      'UPDATE customers SET balance_cents = balance_cents + ?1 WHERE tenant_id = ?2 AND id = ?3 AND EXISTS (SELECT 1 FROM orders WHERE tenant_id = ?2 AND id = ?4)',
    )
    .bind(cents, s.tenantId, id, orderId);
}
