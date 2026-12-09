import type { Aggregate, CaseScore, EvalCase } from './types';

export interface CaseResult {
  id: string;
  tenant: string;
  status: string;
  score: CaseScore;
  costUsd: number;
  latencyMs: number;
  runId: string | null;
  failureReason: string | null;
  expected: EvalCase['expected'];
  actual: EvalCase['expected'];
}
export interface Report {
  target: string;
  provider: string;
  subset: string | null;
  startedAt: string;
  overall: Aggregate;
  byTenant: Record<string, Aggregate>;
  cases: CaseResult[];
  belowThreshold: string[];
}

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const usd = (n: number) => '$' + n.toFixed(4);
const secs = (ms: number) => (ms / 1000).toFixed(1);

export function toMarkdown(r: Report): string {
  const row = (name: string, a: Aggregate) =>
    `| ${name} | ${a.cases} | ${pct(a.skuAccuracy)} | ${pct(a.customerMatchRate)} | ${pct(a.qtyUnitAccuracy)} | ${pct(a.flagPrecision)} / ${pct(a.flagRecall)} | ${usd(a.avgCostUsd)} | ${secs(a.p50LatencyMs)} / ${secs(a.p95LatencyMs)} s |`;
  const lines = [
    `# Eval report: ${r.provider}${r.subset ? ` (${r.subset} subset)` : ''}`,
    '',
    `Run ${r.startedAt} against ${r.target}.`,
    '',
    '| Scope | Cases | SKU | Customer | Qty+unit | Flags P / R | Avg cost | p50 / p95 |',
    '|---|---|---|---|---|---|---|---|',
    row('all', r.overall),
    ...Object.entries(r.byTenant).map(([t, a]) => row(t, a)),
    '',
  ];
  const misses = r.cases.filter(
    (c) =>
      c.score.skuAccuracy < 1 ||
      c.score.qtyUnitAccuracy < 1 ||
      !c.score.customerMatch ||
      c.score.flagFp + c.score.flagFn > 0,
  );
  if (misses.length) {
    lines.push('## Misses', '', '| Case | Status | Expected | Got |', '|---|---|---|---|');
    const show = (d: EvalCase['expected']) =>
      d.isOrder
        ? `${d.customerId ?? 'no customer'}; ${d.lines.map((l) => `${l.qty} ${l.unit} ${l.sku}`).join(', ') || 'no lines'}; flags: ${d.flags.join(', ') || 'none'}`
        : 'not an order';
    for (const c of misses)
      lines.push(
        `| ${c.id} | ${c.status} | ${show(c.expected)} | ${show(c.actual)}${c.failureReason ? ` (${c.failureReason})` : ''} |`,
      );
    lines.push('');
  }
  if (r.belowThreshold.length)
    lines.push('## Below threshold', '', ...r.belowThreshold.map((m) => `- ${m}`), '');
  return lines.join('\n');
}
