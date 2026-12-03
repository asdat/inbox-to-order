// bun run readme: writes the published eval table into README.md between the markers.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Published } from './publish';

const NAMES: Record<string, string> = { anthropic: 'Claude', openai: 'OpenAI' };
const pct = (n: number) => (n * 100).toFixed(1) + '%';
const START = '<!-- evals:start -->';
const END = '<!-- evals:end -->';

export function renderTable(p: Published): string {
  const rows = [
    '| Tenant | Model | Cases | SKU | Customer | Qty+unit | Flags P / R | Cost / email | p50 / p95 |',
    '|---|---|---|---|---|---|---|---|---|',
  ];
  for (const tenant of ['office', 'build'])
    for (const r of p.runs) {
      const a = r.byTenant[tenant];
      if (!a) continue;
      rows.push(
        `| ${tenant} | ${NAMES[r.provider] ?? r.provider} | ${a.cases} | ${pct(a.skuAccuracy)} | ${pct(a.customerMatchRate)} | ${pct(a.qtyUnitAccuracy)} | ${pct(a.flagPrecision)} / ${pct(a.flagRecall)} | ${'$' + a.avgCostUsd.toFixed(4)} | ${(a.p50LatencyMs / 1000).toFixed(1)} / ${(a.p95LatencyMs / 1000).toFixed(1)} s |`,
      );
    }
  const dates = p.runs.map((r) => r.startedAt.slice(0, 10)).sort();
  return (
    rows.join('\n') + (dates.length ? `\n\nLast run: ${dates.at(-1)}.` : '\n\nNo eval run published yet.')
  );
}

export function replaceBetween(readme: string, content: string): string {
  const a = readme.indexOf(START);
  const b = readme.indexOf(END);
  if (a < 0 || b < a) throw new Error(`README.md needs the ${START} and ${END} markers`);
  return readme.slice(0, a + START.length) + '\n' + content + '\n' + readme.slice(b);
}

if (import.meta.main) {
  const root = join(import.meta.dirname, '..', '..');
  const published = JSON.parse(
    readFileSync(join(root, 'evals', 'reports', 'published.json'), 'utf8'),
  ) as Published;
  const file = join(root, 'README.md');
  writeFileSync(file, replaceBetween(readFileSync(file, 'utf8'), renderTable(published)));
  console.log('README.md eval table updated');
}
