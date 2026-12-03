import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ExtractedOrder, ProposedDraft, BLOCKING } from '../src/index';

const valid = {
  isOrder: true,
  language: 'en',
  customerHints: { name: 'Kovač Gradnja', email: 'ivana@kovac-gradnja.example', customerNumber: null },
  lines: [{ raw: '80 bags cement', qty: 80, unit: 'bag' }],
  requestedDelivery: null,
  deliveryAddress: null,
  notes: null,
};

describe('ExtractedOrder', () => {
  it('accepts a valid order', () => {
    expect(ExtractedOrder.parse(valid).lines).toHaveLength(1);
  });
  it('rejects a missing customerHints.email', () => {
    const bad = { ...valid, customerHints: { name: null, customerNumber: null } };
    expect(ExtractedOrder.safeParse(bad).success).toBe(false);
  });
  it('JSON schema lists every property as required (OpenAI strict mode)', () => {
    const check = (node: unknown): void => {
      if (!node || typeof node !== 'object') return;
      const n = node as { properties?: Record<string, unknown>; required?: string[]; items?: unknown };
      if (n.properties) {
        expect([...(n.required ?? [])].sort()).toEqual(Object.keys(n.properties).sort());
        Object.values(n.properties).forEach(check);
      }
      if (n.items) check(n.items);
      for (const k of ['anyOf', 'oneOf'] as const) {
        const arr = (node as Record<string, unknown>)[k];
        if (Array.isArray(arr)) arr.forEach(check);
      }
    };
    check(z.toJSONSchema(ExtractedOrder));
    check(z.toJSONSchema(ProposedDraft));
  });
});

describe('ProposedDraft', () => {
  it('rejects confidence above 1', () => {
    const d = {
      customerId: 'c1',
      lines: [{ raw: 'x', productId: 'p1', qty: 1, unit: 'bag', confidence: 1.2, note: null }],
      agentFlags: [],
    };
    expect(ProposedDraft.safeParse(d).success).toBe(false);
  });
});

it('BLOCKING has the four block codes', () => {
  expect([...BLOCKING].sort()).toEqual([
    'line_unmatched',
    'price_missing',
    'qty_invalid',
    'unknown_customer',
  ]);
});
