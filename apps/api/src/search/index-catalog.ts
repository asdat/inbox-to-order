import * as products from '../db/products';
import { scopeFor } from '../db/scope';
import type { Env } from '../env';
import { embed } from './vector';

/** (Re)embeds a tenant's catalogue into Vectorize. Returns the number of products indexed. */
export async function indexCatalog(env: Env, tenantId: string): Promise<number> {
  if (!env.CATALOG || !env.AI) return 0;
  const all = await products.all(scopeFor(env.DB, tenantId));
  for (let i = 0; i < all.length; i += 50) {
    const batch = all.slice(i, i + 50);
    const vectors = await embed(
      env,
      batch.map((p) => `${p.sku} ${p.name}. ${p.description}`),
    );
    await env.CATALOG.upsert(
      batch.map((p, j) => ({
        id: `${tenantId}:${p.id}`,
        values: vectors[j]!,
        metadata: { tenant_id: tenantId },
      })),
    );
  }
  return all.length;
}
