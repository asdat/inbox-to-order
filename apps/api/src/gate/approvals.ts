import { createTrace } from '../agent/trace';
import type { Role } from '../auth/session';
import * as approvals from '../db/approvals';
import * as drafts from '../db/drafts';
import * as outbound from '../db/outbound';
import * as runs from '../db/runs';
import { newId, nowIso, type TenantScope } from '../db/scope';
import type { Env } from '../env';
import { registry } from '../tools';

export const APPROVAL_TTL_MS = 10 * 60 * 1000;

export type GateCode = 'forbidden' | 'not_found' | 'blocked' | 'token_invalid' | 'not_awaiting';
export class GateError extends Error {
  constructor(
    readonly code: GateCode,
    message: string,
  ) {
    super(message);
  }
}
export const GATE_STATUS: Record<GateCode, 403 | 404 | 409 | 422> = {
  forbidden: 403,
  not_found: 404,
  blocked: 422,
  token_invalid: 409,
  not_awaiting: 409,
};

export interface GateUser {
  id: string;
  role: Role;
}

async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function requireWriter(user: GateUser) {
  if (user.role !== 'rep' && user.role !== 'admin')
    throw new GateError('forbidden', 'Only reps and admins can approve orders');
}

async function approvableDraft(s: TenantScope, draftId: string) {
  const draft = await drafts.get(s, draftId);
  if (!draft) throw new GateError('not_found', 'Draft not found');
  if (draft.status !== 'awaiting_approval') throw new GateError('not_awaiting', `Draft is ${draft.status}`);
  const blocking = draft.flags.filter((f) => f.severity === 'block');
  if (blocking.length)
    throw new GateError('blocked', `Fix first: ${blocking.map((f) => f.reason).join(' ')}`);
  return draft;
}

/** Issues a single-use approval token bound to one draft. Only its SHA-256 is stored. */
export async function issueApproval(
  s: TenantScope,
  draftId: string,
  user: GateUser,
): Promise<{ token: string; expiresAt: string }> {
  requireWriter(user);
  await approvableDraft(s, draftId);
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const token = btoa(String.fromCharCode(...raw))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const expiresAt = new Date(Date.now() + APPROVAL_TTL_MS).toISOString();
  await approvals.insert(s, {
    id: newId('apr'),
    draftId,
    userId: user.id,
    tokenHash: await sha256(token),
    expiresAt,
  });
  return { token, expiresAt };
}

async function gateStep(s: TenantScope, runId: string, name: string, input: unknown, output: unknown) {
  const trace = createTrace(s, runId, { startSeq: await runs.maxSeq(s, runId) });
  await trace.record({
    kind: 'gate',
    name,
    input,
    output,
    tokensIn: 0,
    tokensOut: 0,
    tokensCached: 0,
    costUsd: 0,
    latencyMs: 0,
    error: null,
  });
}

/** The only path to createOrder: role, draft state, block flags, then an atomic token consume. */
export async function executeApproved(
  env: Env,
  s: TenantScope,
  draftId: string,
  token: string,
  user: GateUser,
) {
  requireWriter(user);
  const draft = await approvableDraft(s, draftId);
  if (!(await approvals.consume(s, draftId, await sha256(token), nowIso()))) {
    throw new GateError(
      'token_invalid',
      'This approval is no longer valid. Open the draft and approve again.',
    );
  }
  const result = await registry
    .getWriteTool('createOrder')
    .handler({ draftId, approvedBy: user.id }, { scope: s, env, runId: draft.runId, userId: user.id });
  await gateStep(s, draft.runId, 'createOrder', { draftId, approvedBy: user.id }, result);
  return result as { orderId: string; number: string; replyId: string };
}

export async function executeSend(env: Env, s: TenantScope, outboundId: string, user: GateUser) {
  requireWriter(user);
  const msg = await outbound.get(s, outboundId);
  if (!msg) throw new GateError('not_found', 'Reply not found');
  if (msg.status !== 'draft') throw new GateError('not_awaiting', 'Reply was already sent');
  return registry
    .getWriteTool('sendReply')
    .handler({ outboundId }, { scope: s, env, runId: null, userId: user.id });
}

export async function rejectDraft(s: TenantScope, draftId: string, user: GateUser, reason: string) {
  requireWriter(user);
  const draft = await drafts.get(s, draftId);
  if (!draft) throw new GateError('not_found', 'Draft not found');
  const res = await drafts.setStatusStmt(s, draftId, 'rejected', 'awaiting_approval').run();
  if (res.meta.changes !== 1) throw new GateError('not_awaiting', `Draft is ${draft.status}`);
  await s.db
    .prepare('UPDATE draft_orders SET failure_reason = ? WHERE tenant_id = ? AND id = ?')
    .bind(`Rejected: ${reason}`, s.tenantId, draftId)
    .run();
  await s.db
    .prepare("UPDATE inbound_messages SET status = 'rejected' WHERE tenant_id = ? AND id = ?")
    .bind(s.tenantId, draft.messageId)
    .run();
  await gateStep(s, draft.runId, 'reject', { draftId, by: user.id, reason }, { status: 'rejected' });
}
