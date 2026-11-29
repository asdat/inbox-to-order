import { z } from 'zod';
import * as prices from '../../db/prices';
import { defineTool } from '../define';

export const getPrice = defineTool({
  name: 'getPrice',
  description:
    "The customer's unit price in euro cents for a product (from the customer's price list). null when there is none.",
  level: 'read',
  input: z.strictObject({ customerId: z.string(), productId: z.string(), qty: z.number() }),
  output: z.object({ unitPriceCents: z.number().nullable(), currency: z.literal('EUR') }),
  async handler({ customerId, productId }, { scope }) {
    return { unitPriceCents: await prices.get(scope, customerId, productId), currency: 'EUR' as const };
  },
});
