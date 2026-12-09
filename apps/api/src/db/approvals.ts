import type { TenantScope } from './scope';

export async function insert(
  s: TenantScope,
  a: { id: string; draftId: string; userId: string; tokenHash: string; expiresAt: string },
): Promise<void> {
  await s.db
    .prepare(
      'INSERT INTO approvals (id, tenant_id, draft_id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .bind(a.id, s.tenantId, a.draftId, a.userId, a.tokenHash, a.expiresAt)
    .run();
}

/** Atomically marks a matching, unused, unexpired token as used. True only for the first caller. */
export async function consume(
  s: TenantScope,
  draftId: string,
  tokenHash: string,
  now: string,
): Promise<boolean> {
  const r = await s.db
    .prepare(
      `UPDATE approvals SET used_at = ? WHERE tenant_id = ? AND draft_id = ? AND token_hash = ? AND used_at IS NULL AND expires_at > ?`,
    )
    .bind(now, s.tenantId, draftId, tokenHash, now)
    .run();
  return r.meta.changes === 1;
}

/** Marks every unused token of a draft as used, so an edited draft needs a fresh approval. */
export async function revokeForDraft(s: TenantScope, draftId: string, now: string): Promise<void> {
  await s.db
    .prepare('UPDATE approvals SET used_at = ? WHERE tenant_id = ? AND draft_id = ? AND used_at IS NULL')
    .bind(now, s.tenantId, draftId)
    .run();
}
