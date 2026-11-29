import { z } from 'zod';
import * as products from '../../db/products';
import { convert } from '../../rules/units';
import { defineTool } from '../define';

export const convertUnits = defineTool({
  name: 'convertUnits',
  description:
    'Converts a quantity between units for a product (e.g. t to 25 kg bags, pallets to pieces, m3 to t) using its pack data.',
  level: 'read',
  input: z.strictObject({ productId: z.string(), qty: z.number(), fromUnit: z.string(), toUnit: z.string() }),
  output: z.union([z.object({ qty: z.number(), factor: z.number() }), z.object({ error: z.string() })]),
  async handler({ productId, qty, fromUnit, toUnit }, { scope }) {
    const p = await products.get(scope, productId);
    if (!p) return { error: 'Product not found' };
    return convert(p, qty, fromUnit, toUnit);
  },
});
