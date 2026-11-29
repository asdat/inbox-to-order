declare const brand: unique symbol;

/** A tenant-bound database handle. Build it only from the server-side session or run context. */
export type TenantScope = {
  readonly db: D1Database;
  readonly tenantId: string;
  readonly [brand]: 'TenantScope';
};

export function scopeFor(db: D1Database, tenantId: string): TenantScope {
  if (!tenantId) throw new Error('scopeFor: tenantId is required');
  return Object.freeze({ db, tenantId }) as TenantScope;
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

export const nowIso = () => new Date().toISOString();

export const json = <T>(v: string | null | undefined, fallback: T): T =>
  v ? (JSON.parse(v) as T) : fallback;
