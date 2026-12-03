import type { DraftLine, DraftOrder, DraftStatus, ExtractedOrder, Flag } from '@ito/shared';
import { json, nowIso, type TenantScope } from './scope';

export type StoredDraft = DraftOrder & {
  extracted: ExtractedOrder | null;
  createdAt: string;
  updatedAt: string;
};

type Row = {
  id: string;
  tenant_id: string;
  message_id: string;
  run_id: string;
  customer_id: string | null;
  lines: string;
  flags: string;
  extracted: string | null;
  total_cents: number;
  currency: 'EUR';
  status: DraftStatus;
  failure_reason: string | null;
  created_at: string;
  updated_at: string;
};
const map = (r: Row): StoredDraft => ({
  id: r.id,
  tenantId: r.tenant_id,
  messageId: r.message_id,
  runId: r.run_id,
  customerId: r.customer_id,
  lines: json<DraftLine[]>(r.lines, []),
  flags: json<Flag[]>(r.flags, []),
  extracted: json<ExtractedOrder | null>(r.extracted, null),
  totalCents: r.total_cents,
  currency: r.currency,
  status: r.status,
  failureReason: r.failure_reason,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export type NewDraft = Omit<DraftOrder, 'tenantId' | 'currency'> & { extracted: ExtractedOrder | null };

export async function insert(s: TenantScope, d: NewDraft): Promise<void> {
  const now = nowIso();
  await s.db
    .prepare(
      `INSERT INTO draft_orders (id, tenant_id, message_id, run_id, customer_id, lines, flags, extracted, total_cents, status, failure_reason, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      d.id,
      s.tenantId,
      d.messageId,
      d.runId,
      d.customerId,
      JSON.stringify(d.lines),
      JSON.stringify(d.flags),
      d.extracted ? JSON.stringify(d.extracted) : null,
      d.totalCents,
      d.status,
      d.failureReason,
      now,
      now,
    )
    .run();
}
export async function get(s: TenantScope, id: string): Promise<StoredDraft | null> {
  const r = await s.db
    .prepare('SELECT * FROM draft_orders WHERE tenant_id = ? AND id = ?')
    .bind(s.tenantId, id)
    .first<Row>();
  return r ? map(r) : null;
}
export async function listByMessage(s: TenantScope, messageId: string): Promise<StoredDraft[]> {
  const { results } = await s.db
    .prepare('SELECT * FROM draft_orders WHERE tenant_id = ? AND message_id = ? ORDER BY created_at DESC')
    .bind(s.tenantId, messageId)
    .all<Row>();
  return results.map(map);
}
export async function update(
  s: TenantScope,
  id: string,
  patch: Pick<DraftOrder, 'customerId' | 'lines' | 'flags' | 'totalCents'>,
): Promise<void> {
  await s.db
    .prepare(
      `UPDATE draft_orders SET customer_id = ?, lines = ?, flags = ?, total_cents = ?, updated_at = ?
       WHERE tenant_id = ? AND id = ? AND status = 'awaiting_approval'`,
    )
    .bind(
      patch.customerId,
      JSON.stringify(patch.lines),
      JSON.stringify(patch.flags),
      patch.totalCents,
      nowIso(),
      s.tenantId,
      id,
    )
    .run();
}
export function setStatusStmt(
  s: TenantScope,
  id: string,
  status: DraftStatus,
  from: DraftStatus,
): D1PreparedStatement {
  return s.db
    .prepare(
      'UPDATE draft_orders SET status = ?, updated_at = ? WHERE tenant_id = ? AND id = ? AND status = ?',
    )
    .bind(status, nowIso(), s.tenantId, id, from);
}
export async function supersedeOpen(s: TenantScope, messageId: string): Promise<void> {
  await s.db
    .prepare(
      `UPDATE draft_orders SET status = 'superseded', updated_at = ? WHERE tenant_id = ? AND message_id = ? AND status IN ('awaiting_approval', 'failed')`,
    )
    .bind(nowIso(), s.tenantId, messageId)
    .run();
}
