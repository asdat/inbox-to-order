import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../app';
import { requireSession } from '../auth/middleware';
import {
  executeApproved,
  executeSend,
  GATE_STATUS,
  GateError,
  issueApproval,
  rejectDraft,
} from '../gate/approvals';
import { fail } from '../http';

const user = (c: { var: AppEnv['Variables'] }) => ({ id: c.var.session.sub, role: c.var.session.role });

async function gate<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof GateError) fail(GATE_STATUS[e.code], e.message);
    throw e;
  }
}

export const draftRoutes = new Hono<AppEnv>()
  .use('/drafts/*', requireSession())
  .use('/outbound/*', requireSession())
  .post('/drafts/:id/approval', async (c) =>
    c.json(await gate(() => issueApproval(c.var.scope, c.req.param('id'), user(c)))),
  )
  .post('/drafts/:id/approve', async (c) => {
    const body = z.object({ token: z.string().min(1) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) fail(400, 'token is required');
    return c.json(
      await gate(() => executeApproved(c.env, c.var.scope, c.req.param('id'), body.data.token, user(c))),
    );
  })
  .post('/drafts/:id/reject', async (c) => {
    const body = z
      .object({ reason: z.string().min(1).max(500) })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) fail(400, 'reason is required');
    await gate(() => rejectDraft(c.var.scope, c.req.param('id'), user(c), body.data.reason));
    return c.json({ ok: true });
  })
  .post('/outbound/:id/send', async (c) =>
    c.json(await gate(() => executeSend(c.env, c.var.scope, c.req.param('id'), user(c)))),
  );
