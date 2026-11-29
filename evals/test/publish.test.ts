import { describe, expect, it } from 'vitest';
import { mergePublished, type Published } from '../src/publish';
import type { Report } from '../src/report';

const report = (provider: string, startedAt: string, subset: string | null = null) =>
  ({
    provider,
    startedAt,
    subset,
    overall: {},
    byTenant: {},
    cases: [],
    belowThreshold: [],
    target: 't',
  }) as unknown as Report;

describe('mergePublished', () => {
  it('keeps one full-dataset run per provider, newest wins, without per-case details', () => {
    let p: Published = { runs: [] };
    p = mergePublished(p, report('anthropic', '2026-11-29T10:00:00Z'));
    p = mergePublished(p, report('openai', '2026-11-29T11:00:00Z'));
    p = mergePublished(p, report('anthropic', '2026-11-30T10:00:00Z'));
    expect(p.runs.map((r) => [r.provider, r.startedAt])).toEqual([
      ['anthropic', '2026-11-30T10:00:00Z'],
      ['openai', '2026-11-29T11:00:00Z'],
    ]);
    expect(p.runs[0]).not.toHaveProperty('cases');
  });

  it('refuses a subset run: only full runs are published', () => {
    expect(() => mergePublished({ runs: [] }, report('anthropic', 'x', 'pr'))).toThrow(/full dataset/);
  });
});
