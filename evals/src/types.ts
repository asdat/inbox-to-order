import type { FlagCode } from '@ito/shared';

export interface EvalLine {
  sku: string;
  qty: number;
  unit: string;
}
export interface EvalDraft {
  isOrder: boolean;
  customerId: string | null;
  lines: EvalLine[];
  flags: FlagCode[] | string[];
  /** ISO date the email asks for, when it matters to the expected flags (date_past). */
  requestedDelivery?: string;
}
export interface EvalCase {
  id: string;
  tenant: 'office' | 'build';
  sample: boolean;
  title: string;
  tags: string[];
  message: {
    from: string;
    subject: string;
    text: string;
    attachments: { filename: string; pdfLines: string[] }[];
  };
  expected: EvalDraft;
}
export interface CaseScore {
  customerMatch: boolean;
  skuAccuracy: number;
  qtyUnitAccuracy: number;
  flagTp: number;
  flagFp: number;
  flagFn: number;
}
export interface Aggregate {
  cases: number;
  customerMatchRate: number;
  skuAccuracy: number;
  qtyUnitAccuracy: number;
  flagPrecision: number;
  flagRecall: number;
  avgCostUsd: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
}
