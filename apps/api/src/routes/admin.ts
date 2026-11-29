import { ProviderId } from '@ito/shared';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { AppEnv } from '../app';
import { requireJson } from '../auth/middleware';
import * as drafts from '../db/drafts';
import * as runs from '../db/runs';
import { scopeFor } from '../db/scope';
import * as tenants from '../db/tenants';
import { fail } from '../http';
import { checkLimits } from '../intake/limits';
import { safeName } from '../intake/parse';
import { storeInbound } from '../intake/store';
import { processMessage } from '../pipeline/process-message';
import { resetDemo } from '../demo/reset';
import { indexCatalog } from '../search/index-catalog';

const EvalCaseBody = z.object({
  caseId: z.string().min(1).max(100),
  tenant: z.string().min(1),
  provider: ProviderId.optional(),
  message: z.object({
    from: z.string(),
    subject: z.string(),
    text: z.string(),
    attachments: z
      .array(z.object({ filename: z.string(), mediaType: z.string(), base64: z.string() }))
      .max(5),
  }),
});

async function sha256(s: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
}

/**
 * Operator routes (evals, reset, reindex) take Bearer EVALS_TOKEN, never a session: admin@demo is a
 * public demo login. Compared over hashes so the comparison does not leak the token length.
 */
const requireOpsToken = () =>
  createMiddleware<AppEnv>(async (c, next) => {
    const expected = c.env.EVALS_TOKEN;
    const got = /^Bearer (.+)$/.exec(c.req.header('authorization') ?? '')?.[1];
    if (!expected || !got) fail(401, 'Missing eval token');
    const [a, b] = await Promise.all([sha256(got), sha256(expected)]);
    if (!crypto.subtle.timingSafeEqual(a, b)) fail(401, 'Invalid eval token');
    await next();
  });

export const adminRoutes = new Hono<AppEnv>()
  .post('/admin/reindex', requireOpsToken(), async (c) => {
    const indexed: Record<string, number> = {};
    for (const t of await tenants.list(c.env.DB)) indexed[t.id] = await indexCatalog(c.env, t.id);
    return c.json({ indexed });
  })
  .post('/admin/reset', requireOpsToken(), async (c) => {
    await resetDemo(c.env);
    return c.json({ ok: true });
  })
  .post('/admin/evals/case', requireOpsToken(), requireJson(), async (c) => {
    const parsed = EvalCaseBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) fail(400, 'Malformed eval case');
    const { caseId, tenant, provider, message } = parsed.data;
    if (!(await tenants.get(c.env.DB, tenant))) fail(400, `Unknown tenant ${tenant}`);
    const s = scopeFor(c.env.DB, tenant);
    const checked = await checkLimits({
      from: message.from,
      subject: message.subject,
      text: message.text,
      // Unique per call: every eval run is a fresh message, never a duplicate of an earlier run.
      messageIdHeader: `eval:${caseId}:${crypto.randomUUID()}`,
      sampleId: null,
      attachments: message.attachments.map((a) => ({
        filename: safeName(a.filename),
        mediaType: a.mediaType,
        bytes: Uint8Array.from(atob(a.base64), (ch) => ch.charCodeAt(0)),
      })),
    });
    if (!checked.ok) fail(checked.status, checked.reason);
    const { messageId } = await storeInbound(c.env, s, checked.input, 'upload', 'eval');
    const out = await processMessage(c.env, s, messageId, { provider, purpose: 'eval' });
    const run = out.runId ? await runs.get(s, out.runId) : null;
    const draft = out.draftId ? await drafts.get(s, out.draftId) : null;
    const actual =
      out.status === 'not_an_order'
        ? { isOrder: false, customerId: null, lines: [], flags: [] }
        : {
            isOrder: true,
            customerId: draft?.customerId ?? null,
            lines: (draft?.lines ?? []).map((l) => ({ sku: l.sku ?? '', qty: l.qty, unit: l.unit })),
            flags: [...new Set((draft?.flags ?? []).map((f) => f.code))],
          };
    return c.json({
      actual,
      status: out.status,
      runId: out.runId,
      costUsd: run?.costUsd ?? 0,
      latencyMs: run?.latencyMs ?? 0,
      failureReason: draft?.failureReason ?? null,
    });
  });
