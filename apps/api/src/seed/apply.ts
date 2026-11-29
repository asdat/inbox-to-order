import { hashPassword } from '../auth/password';
import { seedData } from './data';
import { DEMO_PASSWORD, DEMO_USERS } from './users';

const WIPE_ORDER = [
  'approvals',
  'outbound_messages',
  'orders',
  'draft_orders',
  'run_steps',
  'runs',
  'inbound_messages',
  'stock',
  'price_list_items',
  'customers',
  'price_lists',
  'products',
  'users',
  'tenants',
];

export interface SeedRow {
  table: string;
  values: Record<string, string | number | null>;
}

/** Every row the seed inserts, in insert order. One source for applySeed and the SQL generator. */
export async function seedRows(): Promise<SeedRow[]> {
  const rows: SeedRow[] = [];
  const push = (table: string, values: SeedRow['values']) => rows.push({ table, values });
  const data = seedData();
  for (const t of data) {
    push('tenants', {
      id: t.tenant.id,
      name: t.tenant.name,
      niche: t.tenant.niche,
      settings: JSON.stringify(t.tenant.settings),
    });
  }
  const hash = await hashPassword(DEMO_PASSWORD);
  for (const u of DEMO_USERS) {
    push('users', {
      id: u.id,
      tenant_id: u.tenantId,
      email: u.email,
      name: u.name,
      role: u.role,
      password_hash: hash,
    });
  }
  for (const t of data) {
    const tid = t.tenant.id;
    for (const pl of t.priceLists)
      push('price_lists', { id: pl.id, tenant_id: tid, name: pl.name, currency: 'EUR' });
    for (const p of t.products) {
      push('products', {
        id: p.id,
        tenant_id: tid,
        sku: p.sku,
        name: p.name,
        description: p.description,
        unit: p.unit,
        pack_size: p.packSize,
        min_qty: p.minQty,
        attributes: JSON.stringify(p.attributes),
      });
    }
    for (const pl of t.priceLists) {
      for (const p of t.products) {
        push('price_list_items', {
          tenant_id: tid,
          price_list_id: pl.id,
          product_id: p.id,
          unit_price_cents: Math.round(p.priceCents * (1 - pl.discount)),
          currency: 'EUR',
        });
      }
    }
    for (const s of t.stock) push('stock', { tenant_id: tid, product_id: s.productId, qty_available: s.qty });
    for (const c of t.customers) {
      push('customers', {
        id: c.id,
        tenant_id: tid,
        customer_number: c.customerNumber,
        name: c.name,
        email_domains: JSON.stringify(c.emailDomains),
        contact_email: c.contactEmail,
        billing_address: c.shippingAddress,
        shipping_address: c.shippingAddress,
        credit_limit_cents: c.creditLimitCents,
        balance_cents: c.balanceCents,
        price_list_id: c.priceListId,
      });
    }
  }
  return rows;
}

export const wipeSql = () => WIPE_ORDER.map((t) => `DELETE FROM ${t};`);

export async function applySeed(db: D1Database): Promise<void> {
  const stmts: D1PreparedStatement[] = WIPE_ORDER.map((t) => db.prepare(`DELETE FROM ${t}`));
  for (const r of await seedRows()) {
    const cols = Object.keys(r.values);
    stmts.push(
      db
        .prepare(`INSERT INTO ${r.table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
        .bind(...Object.values(r.values)),
    );
  }
  for (let i = 0; i < stmts.length; i += 100) await db.batch(stmts.slice(i, i + 100));
}
