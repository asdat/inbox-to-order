import type { Aggregate, CaseScore, EvalDraft } from './types';

export function scoreCase(expected: EvalDraft, actual: EvalDraft): CaseScore {
  const exp = expected.isOrder ? expected.lines : [];
  const act = actual.isOrder ? actual.lines : [];
  const pool = [...act];
  let matched = 0;
  let qtyOk = 0;
  for (const e of exp) {
    const i = pool.findIndex((a) => a.sku === e.sku);
    if (i < 0) continue;
    const [a] = pool.splice(i, 1);
    matched++;
    if (Math.abs(a!.qty - e.qty) < 1e-6 && a!.unit === e.unit) qtyOk++;
  }
  const denom = Math.max(exp.length, act.length);
  const ef = new Set([...expected.flags]);
  const af = new Set([...actual.flags]);
  return {
    customerMatch: expected.isOrder ? actual.isOrder && expected.customerId === actual.customerId : true,
    skuAccuracy: denom === 0 ? 1 : matched / denom,
    qtyUnitAccuracy: matched === 0 ? (denom === 0 ? 1 : 0) : qtyOk / matched,
    flagTp: [...af].filter((f) => ef.has(f)).length,
    flagFp: [...af].filter((f) => !ef.has(f)).length,
    flagFn: [...ef].filter((f) => !af.has(f)).length,
  };
}

export function percentile(xs: number[], p: number): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]!;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const round = (n: number) => Math.round(n * 10000) / 10000;

export function aggregate(scores: CaseScore[], metrics: { costUsd: number; latencyMs: number }[]): Aggregate {
  const tp = scores.reduce((a, s) => a + s.flagTp, 0);
  const fp = scores.reduce((a, s) => a + s.flagFp, 0);
  const fn = scores.reduce((a, s) => a + s.flagFn, 0);
  return {
    cases: scores.length,
    customerMatchRate: round(mean(scores.map((s) => (s.customerMatch ? 1 : 0)))),
    skuAccuracy: round(mean(scores.map((s) => s.skuAccuracy))),
    qtyUnitAccuracy: round(mean(scores.map((s) => s.qtyUnitAccuracy))),
    flagPrecision: round(tp + fp === 0 ? 1 : tp / (tp + fp)),
    flagRecall: round(tp + fn === 0 ? 1 : tp / (tp + fn)),
    avgCostUsd: round(mean(metrics.map((m) => m.costUsd))),
    p50LatencyMs: percentile(
      metrics.map((m) => m.latencyMs),
      50,
    ),
    p95LatencyMs: percentile(
      metrics.map((m) => m.latencyMs),
      95,
    ),
  };
}

/** A run that failed (error, budget, stopped agent) produced no answer: it is wrong on every axis. */
export function scoreFailure(expected: EvalDraft): CaseScore {
  return {
    customerMatch: false,
    skuAccuracy: 0,
    qtyUnitAccuracy: 0,
    flagTp: 0,
    flagFp: 0,
    flagFn: new Set(expected.flags).size,
  };
}
