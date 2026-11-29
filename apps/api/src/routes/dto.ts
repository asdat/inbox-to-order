import type { DraftDTO, MessageListItem, RunDTO } from '@ito/shared';
import * as customers from '../db/customers';
import type { StoredDraft } from '../db/drafts';
import type { InboundMessage } from '../db/messages';
import type { Run } from '../db/runs';
import type { TenantScope } from '../db/scope';

export const messageItem = (m: InboundMessage): MessageListItem => ({
  id: m.id,
  from: m.from,
  subject: m.subject,
  receivedAt: m.receivedAt,
  status: m.status,
  source: m.source,
  hasPdf: m.attachments.some((a) => a.mediaType === 'application/pdf'),
});

export async function draftDto(s: TenantScope, d: StoredDraft): Promise<DraftDTO> {
  const c = d.customerId ? await customers.get(s, d.customerId) : null;
  const { updatedAt: _u, ...rest } = d;
  return { ...rest, customer: c ? { id: c.id, name: c.name, customerNumber: c.customerNumber } : null };
}

export const runDto = (r: Run): RunDTO => {
  const { purpose: _p, ...rest } = r;
  return rest;
};
