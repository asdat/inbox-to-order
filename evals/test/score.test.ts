import { describe, expect, it } from 'vitest';
import { aggregate, percentile, scoreCase, scoreFailure } from '../src/score';

const exp = (
  lines: [string, number, string][],
  flags: string[] = [],
  customerId: string | null = 'c1',
  isOrder = true,
) => ({
  isOrder,
  customerId,
  lines: lines.map(([sku, qty, unit]) => ({ sku, qty, unit })),
  flags,
});

describe('scoreCase', () => {
  it('counts SKU accuracy over the larger side and qty/unit over matched SKUs', () => {
    const s = scoreCase(
      exp([
        ['A', 2, 'bag'],
        ['B', 1, 'piece'],
      ]),
      exp([
        ['A', 2, 'bag'],
        ['C', 1, 'piece'],
      ]),
    );
    expect(s.skuAccuracy).toBe(0.5);
    expect(s.qtyUnitAccuracy).toBe(1);
    expect(s.customerMatch).toBe(true);
  });
  it('counts flag true/false positives and negatives', () => {
    const s = scoreCase(exp([], ['stock_short']), exp([], ['stock_short', 'low_match']));
    expect(s).toMatchObject({ flagTp: 1, flagFp: 1, flagFn: 0 });
  });
  it('scores a non-order with empty lines on both sides as 1', () => {
    const s = scoreCase(exp([], [], null, false), exp([], [], null, false));
    expect(s).toMatchObject({ skuAccuracy: 1, qtyUnitAccuracy: 1, customerMatch: true });
  });
  it('a missed non-order scores 0 on lines', () => {
    expect(scoreCase(exp([], [], null, false), exp([['A', 1, 'bag']], [], null, true)).skuAccuracy).toBe(0);
  });
  it('qty mismatch lowers qty/unit accuracy only', () => {
    const s = scoreCase(exp([['A', 2, 'bag']]), exp([['A', 3, 'bag']]));
    expect(s).toMatchObject({ skuAccuracy: 1, qtyUnitAccuracy: 0 });
  });
  it('ignores the customer on non-orders and wrong customers count as misses', () => {
    expect(scoreCase(exp([], [], 'c1', false), exp([], [], null, false)).customerMatch).toBe(true);
    expect(
      scoreCase(exp([['A', 1, 'bag']]), { ...exp([['A', 1, 'bag']]), customerId: 'c2' }).customerMatch,
    ).toBe(false);
  });
});

describe('aggregate', () => {
  it('p95 of 1..20 is 19', () =>
    expect(
      percentile(
        [...Array(20)].map((_, i) => i + 1),
        95,
      ),
    ).toBe(19));
  it('p50 of 1..20 is 10', () =>
    expect(
      percentile(
        [...Array(20)].map((_, i) => i + 1),
        50,
      ),
    ).toBe(10));
  it('averages rates and computes flag precision/recall from totals', () => {
    const a = scoreCase(exp([['A', 1, 'bag']], ['stock_short']), exp([['A', 1, 'bag']], ['stock_short']));
    const b = scoreCase(exp([['A', 1, 'bag']], ['credit_exceeded']), exp([['B', 1, 'bag']], []));
    const agg = aggregate(
      [a, b],
      [
        { costUsd: 0.01, latencyMs: 1000 },
        { costUsd: 0.03, latencyMs: 3000 },
      ],
    );
    expect(agg).toMatchObject({
      skuAccuracy: 0.5,
      flagPrecision: 1,
      flagRecall: 0.5,
      avgCostUsd: 0.02,
      cases: 2,
    });
  });
  it('precision is 1 when nothing is flagged and nothing is expected', () => {
    const a = scoreCase(exp([['A', 1, 'bag']]), exp([['A', 1, 'bag']]));
    expect(aggregate([a], [{ costUsd: 0, latencyMs: 1 }])).toMatchObject({ flagPrecision: 1, flagRecall: 1 });
  });
});

describe('scoreFailure', () => {
  it('scores a failed run as a full miss, even on a non-order case', () => {
    expect(scoreFailure(exp([], [], null, false))).toEqual({
      customerMatch: false,
      skuAccuracy: 0,
      qtyUnitAccuracy: 0,
      flagTp: 0,
      flagFp: 0,
      flagFn: 0,
    });
    expect(scoreFailure(exp([['A', 1, 'bag']], ['stock_short']))).toMatchObject({
      skuAccuracy: 0,
      flagFn: 1,
    });
  });
});
