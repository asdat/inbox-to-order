import { z } from 'zod';
import * as products from '../../db/products';
import * as stock from '../../db/stock';
import { defineTool } from '../define';

export const checkStock = defineTool({
  name: 'checkStock',
  description: 'Quantity available in stock for a product, in its sales unit.',
  level: 'read',
  input: z.strictObject({ productId: z.string() }),
  output: z.union([z.object({ available: z.number() }), z.object({ notFound: z.literal(true) })]),
  async handler({ productId }, { scope }) {
    if (!(await products.get(scope, productId))) return { notFound: true as const };
    return { available: await stock.get(scope, productId) };
  },
});
