import type { ProviderId } from '@ito/shared';

export interface TenantSettings {
  provider: ProviderId;
  models: Record<ProviderId, { extract: string; resolve: string }>;
  maxSteps: number;
  maxCostUsd: number;
  inboxAddress: string;
  orderPrefix: string;
}
export interface Tenant {
  id: string;
  name: string;
  niche: string;
  settings: TenantSettings;
}

type Row = { id: string; name: string; niche: string; settings: string };
const map = (r: Row): Tenant => ({ ...r, settings: JSON.parse(r.settings) as TenantSettings });

export async function get(db: D1Database, id: string): Promise<Tenant | null> {
  const r = await db.prepare('SELECT * FROM tenants WHERE id = ?').bind(id).first<Row>();
  return r ? map(r) : null;
}
export async function list(db: D1Database): Promise<Tenant[]> {
  const { results } = await db.prepare('SELECT * FROM tenants ORDER BY id').all<Row>();
  return results.map(map);
}
