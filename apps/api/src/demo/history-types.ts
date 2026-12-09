import type { DraftDTO, MessageStatus, RunStep } from '@ito/shared';

/** One processed sample email, recorded from a real run by `bun run capture-history`. */
export interface HistoryEntry {
  tenantId: string;
  sampleId: string;
  minutesAgo: number;
  status: MessageStatus;
  run: {
    provider: string;
    model: string;
    status: 'succeeded' | 'failed';
    tokensIn: number;
    tokensOut: number;
    tokensCached: number;
    costUsd: number;
    latencyMs: number;
    error: string | null;
    steps: RunStep[];
  };
  draft: Pick<
    DraftDTO,
    'customerId' | 'lines' | 'flags' | 'totalCents' | 'status' | 'failureReason' | 'extracted'
  >;
}
