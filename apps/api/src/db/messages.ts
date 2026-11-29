import type { MessageStatus } from '@ito/shared';
import { nowIso, type TenantScope } from './scope';

export interface InboundMessage {
  id: string;
  tenantId: string;
  source: 'email' | 'upload' | 'sample';
  from: string;
  subject: string;
  bodyText: string;
  r2Key: string;
  messageIdHeader: string | null;
  sampleId: string | null;
  purpose: 'prod' | 'eval';
  receivedAt: string;
  status: MessageStatus;
  attachments: { filename: string; mediaType: string }[];
}
type Row = {
  id: string;
  tenant_id: string;
  source: InboundMessage['source'];
  from_addr: string;
  subject: string;
  body_text: string;
  r2_key: string;
  message_id_header: string | null;
  sample_id: string | null;
  purpose: 'prod' | 'eval';
  received_at: string;
  status: MessageStatus;
  attachments: string;
};
const map = (r: Row): InboundMessage => ({
  id: r.id,
  tenantId: r.tenant_id,
  source: r.source,
  from: r.from_addr,
  subject: r.subject,
  bodyText: r.body_text,
  r2Key: r.r2_key,
  messageIdHeader: r.message_id_header,
  sampleId: r.sample_id,
  purpose: r.purpose,
  receivedAt: r.received_at,
  status: r.status,
  attachments: JSON.parse(r.attachments || '[]') as InboundMessage['attachments'],
});

export type NewMessage = Pick<
  InboundMessage,
  'id' | 'source' | 'from' | 'subject' | 'bodyText' | 'r2Key' | 'messageIdHeader' | 'sampleId'
> & { purpose?: 'prod' | 'eval'; attachments?: InboundMessage['attachments'] };

export async function insert(s: TenantScope, m: NewMessage): Promise<void> {
  await s.db
    .prepare(
      `INSERT INTO inbound_messages (id, tenant_id, source, from_addr, subject, body_text, r2_key, message_id_header, sample_id, purpose, received_at, status, attachments)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'received', ?)`,
    )
    .bind(
      m.id,
      s.tenantId,
      m.source,
      m.from,
      m.subject,
      m.bodyText,
      m.r2Key,
      m.messageIdHeader,
      m.sampleId,
      m.purpose ?? 'prod',
      nowIso(),
      JSON.stringify(m.attachments ?? []),
    )
    .run();
}
export async function get(s: TenantScope, id: string): Promise<InboundMessage | null> {
  const r = await s.db
    .prepare('SELECT * FROM inbound_messages WHERE tenant_id = ? AND id = ?')
    .bind(s.tenantId, id)
    .first<Row>();
  return r ? map(r) : null;
}
export async function findByHeaderId(s: TenantScope, header: string): Promise<InboundMessage | null> {
  const r = await s.db
    .prepare('SELECT * FROM inbound_messages WHERE tenant_id = ? AND message_id_header = ?')
    .bind(s.tenantId, header)
    .first<Row>();
  return r ? map(r) : null;
}
export async function setStatus(s: TenantScope, id: string, status: MessageStatus): Promise<void> {
  await s.db
    .prepare('UPDATE inbound_messages SET status = ? WHERE tenant_id = ? AND id = ?')
    .bind(status, s.tenantId, id)
    .run();
}
export async function list(s: TenantScope, purpose: 'prod' | 'eval' = 'prod'): Promise<InboundMessage[]> {
  const { results } = await s.db
    .prepare(
      'SELECT * FROM inbound_messages WHERE tenant_id = ? AND purpose = ? ORDER BY received_at DESC LIMIT 200',
    )
    .bind(s.tenantId, purpose)
    .all<Row>();
  return results.map(map);
}

/** Atomically moves a message to `to` only from one of `from`. True when a row changed. */
export async function transition(
  s: TenantScope,
  id: string,
  from: MessageStatus[],
  to: MessageStatus,
): Promise<boolean> {
  const r = await s.db
    .prepare(
      `UPDATE inbound_messages SET status = ? WHERE tenant_id = ? AND id = ? AND purpose = 'prod' AND status IN (SELECT value FROM json_each(?))`,
    )
    .bind(to, s.tenantId, id, JSON.stringify(from))
    .run();
  return r.meta.changes === 1;
}
