import type { TenantScope } from '../db/scope';
import type { Env } from '../env';

export const EMBED_MODEL = '@cf/baai/bge-m3';

export async function embed(env: Env, texts: string[]): Promise<number[][]> {
  const res = (await env.AI!.run(EMBED_MODEL, { text: texts })) as { data: number[][] };
  return res.data;
}

/** Vector hits for the tenant, or null when Vectorize/Workers AI are not bound (local dev, tests). */
export async function vectorSearch(
  env: Env,
  s: TenantScope,
  query: string,
  topK = 20,
): Promise<{ id: string; similarity: number }[] | null> {
  if (!env.CATALOG || !env.AI) return null;
  const [vector] = await embed(env, [query]);
  if (!vector) return [];
  const res = await env.CATALOG.query(vector, {
    topK,
    filter: { tenant_id: s.tenantId },
    returnMetadata: 'none',
  });
  const prefix = `${s.tenantId}:`;
  return res.matches
    .filter((m) => m.id.startsWith(prefix))
    .map((m) => ({ id: m.id.slice(prefix.length), similarity: m.score }));
}
