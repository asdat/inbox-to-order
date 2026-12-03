import { z } from 'zod';
import * as products from '../../db/products';
import { defineTool } from '../define';

export const getProduct = defineTool({
  name: 'getProduct',
  description:
    'Full product data: SKU, name, sales unit, pack size, minimum quantity and conversion attributes.',
  level: 'read',
  input: z.strictObject({ productId: z.string() }),
  output: z.union([
    z.object({
      id: z.string(),
      sku: z.string(),
      name: z.string(),
      unit: z.string(),
      packSize: z.number(),
      minQty: z.number(),
      attributes: z.record(z.string(), z.unknown()),
    }),
    z.object({ notFound: z.literal(true) }),
  ]),
  async handler({ productId }, { scope }) {
    const p = await products.get(scope, productId);
    if (!p) return { notFound: true as const };
    return {
      id: p.id,
      sku: p.sku,
      name: p.name,
      unit: p.unit,
      packSize: p.packSize,
      minQty: p.minQty,
      attributes: p.attributes,
    };
  },
});
