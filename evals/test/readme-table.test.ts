import { describe, expect, it } from 'vitest';
import type { Published } from '../src/publish';
import { renderTable, replaceBetween } from '../src/readme-table';

const agg = (sku: number) => ({
  cases: 22,
  customerMatchRate: 1,
  skuAccuracy: sku,
  qtyUnitAccuracy: 0.95,
  flagPrecision: 0.9,
  flagRecall: 0.8,
  avgCostUsd: 0.0123,
  p50LatencyMs: 4000,
  p95LatencyMs: 9000,
});
const pub: Published = {
  runs: [
    {
      provider: 'anthropic',
      startedAt: '2026-12-01T00:00:00Z',
      subset: null,
      overall: agg(0.95),
      byTenant: { office: agg(0.97), build: agg(0.93) },
      belowThreshold: [],
      misses: [],
    },
  ],
};

describe('readme table', () => {
  it('renders one row per tenant and provider', () => {
    const t = renderTable(pub);
    expect(t).toContain('| office | Claude | 22 | 97.0% |');
    expect(t).toContain('| build | Claude | 22 | 93.0% |');
    expect(t).toContain('$0.0123');
  });
  it('replaces only the text between the markers', () => {
    const readme = 'intro\n<!-- evals:start -->\nold\n<!-- evals:end -->\noutro\n';
    expect(replaceBetween(readme, 'NEW')).toBe(
      'intro\n<!-- evals:start -->\nNEW\n<!-- evals:end -->\noutro\n',
    );
  });
  it('fails loudly without markers', () => {
    expect(() => replaceBetween('no markers', 'x')).toThrow(/markers/);
  });
});
