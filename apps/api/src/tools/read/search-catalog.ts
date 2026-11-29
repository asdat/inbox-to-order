import { z } from 'zod';
import * as products from '../../db/products';
import { rrf } from '../../search/rrf';
import { vectorSearch } from '../../search/vector';
import { defineTool } from '../define';

export const searchCatalog = defineTool({
  name: 'searchCatalog',
  description:
    'Search the product catalogue with the words the customer used (any language). Returns candidates with a 0-1 score; similarity is semantic closeness when available.',
  level: 'read',
  input: z.strictObject({ query: z.string().min(1), limit: z.number().int().min(1).max(10).default(5) }),
  output: z.object({
    mode: z.enum(['hybrid', 'fts']),
    results: z.array(
      z.object({
        productId: z.string(),
        sku: z.string(),
        name: z.string(),
        unit: z.string(),
        score: z.number(),
        similarity: z.number().nullable(),
      }),
    ),
  }),
  async handler({ query, limit }, { scope, env }) {
    const [fts, vec] = await Promise.all([
      products.fts(scope, query, 20),
      vectorSearch(env, scope, query, 20),
    ]);
    const fused = rrf(vec ? [fts, vec] : [fts]).slice(0, limit);
    const sim = new Map((vec ?? []).map((v) => [v.id, v.similarity]));
    const found = new Map(
      (
        await products.getMany(
          scope,
          fused.map((f) => f.id),
        )
      ).map((p) => [p.id, p]),
    );
    return {
      mode: vec ? ('hybrid' as const) : ('fts' as const),
      results: fused.flatMap((f) => {
        const p = found.get(f.id);
        return p
          ? [
              {
                productId: p.id,
                sku: p.sku,
                name: p.name,
                unit: p.unit,
                score: f.score,
                similarity: sim.get(p.id) ?? null,
              },
            ]
          : [];
      }),
    };
  },
});
