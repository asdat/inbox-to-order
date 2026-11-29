import type { RunStep } from '@ito/shared';
import * as runs from '../db/runs';
import type { TenantScope } from '../db/scope';

export interface Trace {
  readonly runId: string;
  record(step: Omit<RunStep, 'seq'>): Promise<void>;
  totalCostUsd(): number;
  steps(): RunStep[];
}

export interface TraceOptions {
  /** Called after every step that cost money (the daily budget hook). */
  onCost?: (usd: number) => Promise<void>;
  /** Continue numbering after existing steps (e.g. the gate step appended after approval). */
  startSeq?: number;
}

/** A run trace. Persists to run_steps when given a scope; keeps steps in memory when given null. */
export function createTrace(s: TenantScope | null, runId: string, opts: TraceOptions = {}): Trace {
  const all: RunStep[] = [];
  let seq = opts.startSeq ?? 0;
  let cost = 0;
  return {
    runId,
    async record(step) {
      const full: RunStep = { ...step, seq: ++seq };
      all.push(full);
      cost += step.costUsd;
      if (s) await runs.insertStep(s, runId, full);
      if (step.costUsd > 0 && opts.onCost) await opts.onCost(step.costUsd);
    },
    totalCostUsd: () => cost,
    steps: () => [...all],
  };
}

export const emptyStep = {
  input: null,
  output: null,
  tokensIn: 0,
  tokensOut: 0,
  tokensCached: 0,
  costUsd: 0,
  latencyMs: 0,
  error: null,
} as const;
