import { z } from 'zod';
import * as customers from '../../db/customers';
import { defineTool } from '../define';

export const checkCredit = defineTool({
  name: 'checkCredit',
  description: "Compares an order total (euro cents) with the customer's credit limit and open balance.",
  level: 'read',
  input: z.strictObject({ customerId: z.string(), totalCents: z.number() }),
  output: z.union([
    z.object({
      limitCents: z.number(),
      balanceCents: z.number(),
      availableCents: z.number(),
      exceeded: z.boolean(),
    }),
    z.object({ notFound: z.literal(true) }),
  ]),
  async handler({ customerId, totalCents }, { scope }) {
    const c = await customers.get(scope, customerId);
    if (!c) return { notFound: true as const };
    return {
      limitCents: c.creditLimitCents,
      balanceCents: c.balanceCents,
      availableCents: c.creditLimitCents - c.balanceCents,
      exceeded: c.balanceCents + totalCents > c.creditLimitCents,
    };
  },
});
