import { z } from 'zod';

// Model-facing schemas use .nullable() rather than .optional(): OpenAI strict
// structured outputs require every key to be present.

export const Language = z.enum(['en', 'hr', 'de', 'other']);
export type Language = z.infer<typeof Language>;

export const ExtractedLine = z.object({
  raw: z.string().describe('The line exactly as the customer wrote it'),
  qty: z.number().nullable(),
  unit: z.string().nullable(),
});

export const ExtractedOrder = z.object({
  isOrder: z.boolean().describe('false when the message is not a purchase order'),
  language: Language,
  customerHints: z.object({
    name: z.string().nullable(),
    email: z.string(),
    customerNumber: z.string().nullable(),
  }),
  lines: z.array(ExtractedLine),
  requestedDelivery: z.string().nullable().describe('YYYY-MM-DD'),
  deliveryAddress: z.string().nullable(),
  notes: z.string().nullable(),
});
export type ExtractedOrder = z.infer<typeof ExtractedOrder>;

export const AgentFlagCode = z.enum(['sku_ambiguous', 'unit_assumed', 'other']);

export const ProposedLine = z.object({
  raw: z.string(),
  productId: z.string().nullable(),
  qty: z.number(),
  unit: z.string(),
  confidence: z.number().min(0).max(1),
  note: z.string().nullable(),
});

export const ProposedDraft = z.object({
  customerId: z.string().nullable(),
  lines: z.array(ProposedLine),
  agentFlags: z.array(
    z.object({ code: AgentFlagCode, lineIndex: z.number().int().nullable(), reason: z.string() }),
  ),
});
export type ProposedDraft = z.infer<typeof ProposedDraft>;

export const FlagCode = z.enum([
  'unknown_customer',
  'line_unmatched',
  'price_missing',
  'qty_invalid',
  'sku_ambiguous',
  'low_match',
  'stock_short',
  'credit_exceeded',
  'unit_assumed',
  'below_min_qty',
  'date_past',
  'sender_unverified',
  'other',
]);
export type FlagCode = z.infer<typeof FlagCode>;

export const Severity = z.enum(['block', 'warn']);
export type Severity = z.infer<typeof Severity>;

export const BLOCKING: readonly FlagCode[] = [
  'unknown_customer',
  'line_unmatched',
  'price_missing',
  'qty_invalid',
];

export const Flag = z.object({
  id: z.string(),
  code: FlagCode,
  severity: Severity,
  lineIndex: z.number().int().nullable(),
  reason: z.string(),
  source: z.enum(['agent', 'rules']),
  acknowledged: z.boolean(),
});
export type Flag = z.infer<typeof Flag>;

export const DraftLine = z.object({
  raw: z.string(),
  productId: z.string().nullable(),
  sku: z.string().nullable(),
  name: z.string().nullable(),
  qty: z.number(),
  unit: z.string(),
  unitPriceCents: z.number().int().nullable(),
  lineTotalCents: z.number().int().nullable(),
  confidence: z.number(),
  stockAvailable: z.number().nullable(),
});
export type DraftLine = z.infer<typeof DraftLine>;

export const DraftStatus = z.enum(['awaiting_approval', 'approved', 'rejected', 'failed', 'superseded']);
export type DraftStatus = z.infer<typeof DraftStatus>;

export const DraftOrder = z.object({
  id: z.string(),
  tenantId: z.string(),
  messageId: z.string(),
  runId: z.string(),
  customerId: z.string().nullable(),
  lines: z.array(DraftLine),
  flags: z.array(Flag),
  totalCents: z.number().int(),
  currency: z.literal('EUR'),
  status: DraftStatus,
  failureReason: z.string().nullable(),
});
export type DraftOrder = z.infer<typeof DraftOrder>;

export const MessageStatus = z.enum([
  'received',
  'processing',
  'awaiting_approval',
  'approved',
  'rejected',
  'not_an_order',
  'failed',
  'budget_reached',
]);
export type MessageStatus = z.infer<typeof MessageStatus>;

export const RunStepKind = z.enum(['model_call', 'tool_call', 'validation', 'gate']);
export type RunStepKind = z.infer<typeof RunStepKind>;

export interface RunStep {
  seq: number;
  kind: RunStepKind;
  name: string;
  input: unknown;
  output: unknown;
  tokensIn: number;
  tokensOut: number;
  tokensCached: number;
  costUsd: number;
  latencyMs: number;
  error: string | null;
}

export const ProviderId = z.enum(['anthropic', 'openai']);
export type ProviderId = z.infer<typeof ProviderId>;
