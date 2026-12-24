import type { ExtractedOrder } from '@ito/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { scopeFor } from '../src/db/scope';
import { validateDraft } from '../src/rules/validate-draft';
import { applySeed } from '../src/seed/apply';
import { productId } from '../src/seed/types';

interface Case {
  id: string;
  tenant: string;
  tags: string[];
  message: { from: string };
  expected: {
    isOrder: boolean;
    customerId: string | null;
    lines: { sku: string; qty: number; unit: string }[];
    flags: string[];
    requestedDelivery?: string;
  };
}
const cases = Object.values(
  import.meta.glob<Case>('../../../evals/datasets/*/*/case.json', { eager: true, import: 'default' }),
);

beforeAll(async () => {
  await applySeed(env.DB);
});

describe('eval dataset', () => {
  it('has 22 cases per tenant and 5 pr cases per tenant', () => {
    for (const t of ['office', 'build']) {
      expect(cases.filter((c) => c.tenant === t)).toHaveLength(22);
      expect(cases.filter((c) => c.tenant === t && c.tags.includes('pr'))).toHaveLength(5);
    }
  });

  // The expected answer of every case must be one the rule engine agrees with: the SKUs exist, and
  // the expected flags are exactly what validateDraft raises for the expected lines.
  it.each(cases.filter((c) => c.expected.isOrder).map((c) => [c.id, c] as const))(
    '%s: expected flags match the rules',
    async (_id, c) => {
      const out = await validateDraft(
        scopeFor(env.DB, c.tenant),
        {
          customerId: c.expected.customerId,
          lines: c.expected.lines.map((l) => ({
            raw: l.sku,
            productId: productId(l.sku),
            qty: l.qty,
            unit: l.unit,
            confidence: 1,
            note: null,
          })),
          agentFlags: [],
        },
        {
          extracted: c.expected.requestedDelivery
            ? ({ requestedDelivery: c.expected.requestedDelivery } as ExtractedOrder)
            : null,
          today: '2026-11-29',
          // Every case is written as authenticated mail from the customer's own address.
          sender: { address: c.message.from, verified: true },
        },
      );
      expect(out.lines.map((l) => l.sku)).toEqual(c.expected.lines.map((l) => l.sku));
      expect([...new Set(out.flags.map((f) => f.code))].sort()).toEqual([...c.expected.flags].sort());
    },
  );
});
