import type { Report } from './report';

/** What the dashboard's Evals page imports: the latest full run per provider, aggregates only. */
export type PublishedRun = Omit<Report, 'cases' | 'target'> & {
  misses: { id: string; tenant: string; status: string; failureReason: string | null }[];
};
export interface Published {
  runs: PublishedRun[];
}

export function mergePublished(p: Published, r: Report): Published {
  if (r.subset) throw new Error('Only a run over the full dataset can be published (drop --subset).');
  const { cases, target: _target, ...rest } = r;
  const run: PublishedRun = {
    ...rest,
    misses: (cases ?? [])
      .filter((c) => c.score.skuAccuracy < 1 || !c.score.customerMatch || c.score.flagFn + c.score.flagFp > 0)
      .map((c) => ({ id: c.id, tenant: c.tenant, status: c.status, failureReason: c.failureReason })),
  };
  const others = p.runs.filter((x) => x.provider !== r.provider);
  return { runs: [...others, run].sort((a, b) => a.provider.localeCompare(b.provider)) };
}
