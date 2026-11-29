import type { DraftOrder, ExtractedOrder, MessageStatus, ProviderId, RunStep } from './schemas';

export interface MessageListItem {
  id: string;
  from: string;
  subject: string;
  receivedAt: string;
  status: MessageStatus;
  source: 'email' | 'upload' | 'sample';
  hasPdf: boolean;
}
export interface DraftDTO extends DraftOrder {
  extracted: ExtractedOrder | null;
  customer: { id: string; name: string; customerNumber: string } | null;
  createdAt: string;
}
export interface RunDTO {
  id: string;
  messageId: string;
  provider: string;
  model: string;
  status: 'running' | 'succeeded' | 'failed';
  tokensIn: number;
  tokensOut: number;
  tokensCached: number;
  costUsd: number;
  latencyMs: number;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  steps?: RunStep[];
}
export interface MessageDetail {
  message: MessageListItem;
  bodyText: string;
  attachments: { filename: string; mediaType: string; url: string }[];
  drafts: DraftDTO[];
  runs: RunDTO[];
}
export interface ReplyDTO {
  id: string;
  to: string;
  subject: string;
  body: string;
  status: 'draft' | 'sent';
  sentAt: string | null;
}
export interface OrderDTO {
  id: string;
  number: string;
  draftId: string;
  messageId: string | null;
  customer: { id: string; name: string } | null;
  approvedBy: string;
  approvedByName: string | null;
  approvedAt: string;
  lines: DraftOrder['lines'];
  totalCents: number;
  currency: 'EUR';
  reply: ReplyDTO | null;
}
export interface CostSummary {
  byProvider: {
    provider: ProviderId | string;
    model: string;
    runs: number;
    costUsd: number;
    avgCostPerRunUsd: number;
    p50LatencyMs: number;
  }[];
  orders: number;
  costPerOrderUsd: number | null;
  today: { spentUsd: number; budgetUsd: number };
}
export interface MeDTO {
  user: { id: string; name: string };
  role: 'admin' | 'rep' | 'viewer';
  activeTenant: string;
  tenants: {
    id: string;
    name: string;
    niche: string;
    provider: ProviderId;
    models: Record<ProviderId, { extract: string; resolve: string }>;
    inboxAddress: string;
  }[];
}
export interface SampleDTO {
  id: string;
  tenantId: string;
  title: string;
  from: string;
  subject: string;
  hasPdf: boolean;
}
