// bun run evals --target <url> [--tenant office|build] [--provider anthropic|openai] [--subset pr] [--publish]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { loadCases, renderMessage } from './dataset';
import { mergePublished, type Published } from './publish';
import { toMarkdown, type CaseResult, type Report } from './report';
import { aggregate, scoreCase, scoreFailure } from './score';
import type { Aggregate, EvalCase } from './types';

const { values } = parseArgs({
  options: {
    target: { type: 'string', default: 'http://localhost:8787' },
    tenant: { type: 'string' },
    provider: { type: 'string' },
    subset: { type: 'string' },
    concurrency: { type: 'string', default: '3' },
    publish: { type: 'boolean', default: false },
  },
});
const token = process.env.EVALS_TOKEN;
if (!token) {
  console.error('Set EVALS_TOKEN (the same value as the worker secret).');
  process.exit(2);
}
const root = join(import.meta.dirname, '..');
const cases = loadCases({ tenant: values.tenant, subset: values.subset });
if (!cases.length) {
  console.error('No cases match.');
  process.exit(2);
}

async function runCase(c: EvalCase): Promise<CaseResult> {
  const res = await fetch(new URL('/api/admin/evals/case', values.target), {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    body: JSON.stringify({
      caseId: c.id,
      tenant: c.tenant,
      provider: values.provider,
      message: await renderMessage(c),
    }),
  });
  if (!res.ok) throw new Error(`${c.id}: HTTP ${res.status} ${await res.text()}`);
  const out = (await res.json()) as {
    actual: EvalCase['expected'];
    status: string;
    runId: string | null;
    costUsd: number;
    latencyMs: number;
    failureReason: string | null;
  };
  const score =
    out.status === 'failed' || out.status === 'budget_reached'
      ? scoreFailure(c.expected)
      : scoreCase(c.expected, out.actual);
  console.log(
    `${c.id.padEnd(14)} ${out.status.padEnd(18)} sku ${score.skuAccuracy.toFixed(2)}  ${out.costUsd.toFixed(4)} USD  ${out.latencyMs} ms`,
  );
  return { id: c.id, tenant: c.tenant, ...out, score, expected: c.expected };
}

const startedAt = new Date().toISOString();
const results: CaseResult[] = [];
const queue = [...cases];
await Promise.all(
  Array.from({ length: Number(values.concurrency) }, async () => {
    for (let c = queue.shift(); c; c = queue.shift()) results.push(await runCase(c));
  }),
);
results.sort((a, b) => a.id.localeCompare(b.id));

const agg = (rs: CaseResult[]) =>
  aggregate(
    rs.map((r) => r.score),
    rs,
  );
const overall = agg(results);
const byTenant = Object.fromEntries(
  [...new Set(results.map((r) => r.tenant))].map((t) => [t, agg(results.filter((r) => r.tenant === t))]),
);
const thresholds = JSON.parse(readFileSync(join(root, 'thresholds.json'), 'utf8')) as Partial<
  Record<keyof Aggregate, number>
>;
const belowThreshold: string[] = [];
for (const [k, min] of Object.entries(thresholds)) {
  const v = overall[k as keyof Aggregate];
  if (typeof min === 'number' && v < min) belowThreshold.push(`${k}: ${v} < ${min}`);
}
const report: Report = {
  target: values.target!,
  provider: values.provider ?? 'tenant default',
  subset: values.subset ?? null,
  startedAt,
  overall,
  byTenant,
  cases: results,
  belowThreshold,
};
mkdirSync(join(root, 'reports'), { recursive: true });
writeFileSync(join(root, 'reports', 'latest.json'), JSON.stringify(report, null, 2) + '\n');
writeFileSync(join(root, 'reports', 'latest.md'), toMarkdown(report));
console.log('\n' + toMarkdown(report));
if (values.publish) {
  const file = join(root, 'reports', 'published.json');
  let current: Published = { runs: [] };
  try {
    current = JSON.parse(readFileSync(file, 'utf8')) as Published;
  } catch {
    // first publish
  }
  writeFileSync(file, JSON.stringify(mergePublished(current, report), null, 2) + '\n');
  console.log(`Published to ${file}`);
}
if (belowThreshold.length) process.exit(1);
