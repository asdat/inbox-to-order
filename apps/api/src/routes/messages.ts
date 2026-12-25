import { ProviderId } from '@ito/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../app';
import { requireRole, requireSession } from '../auth/middleware';
import * as drafts from '../db/drafts';
import * as messages from '../db/messages';
import { fail } from '../http';
import { startProcessing } from '../intake/store';
import { releaseRunSlot, requireRunSlot } from '../pipeline/run-limit';

const RERUNNABLE = [
  'failed',
  'not_an_order',
  'awaiting_approval',
  'budget_reached',
  'rejected',
] as const satisfies readonly string[];

export const messageRoutes = new Hono<AppEnv>()
  .use('/messages/*', requireSession())
  .post('/messages/:id/rerun', requireRole('rep', 'admin'), async (c) => {
    const body = z.object({ provider: ProviderId }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) fail(400, 'provider must be anthropic or openai');
    const { success } = await c.env.RERUN_LIMIT.limit({ key: `rerun:${c.var.session.sub}` });
    if (!success) fail(429, 'Too many re-runs, try again in a minute');
    const msg = await messages.get(c.var.scope, c.req.param('id'));
    if (!msg || msg.purpose !== 'prod') fail(404, 'Message not found');
    const refused = () => fail(409, `A ${msg.status} message cannot be re-run`);
    if (!(RERUNNABLE as readonly string[]).includes(msg.status)) refused();
    const slot = await requireRunSlot(c.env);
    // Only finished, unapproved messages can be re-run; the check and the change are one statement.
    if (!(await messages.transition(c.var.scope, msg.id, [...RERUNNABLE], 'received'))) {
      await releaseRunSlot(c.env, slot);
      refused();
    }
    // Retire the open draft now, so it cannot be approved while the new run works.
    await drafts.supersedeOpen(c.var.scope, msg.id);
    await startProcessing(
      c.env,
      c.var.scope.tenantId,
      msg.id,
      body.data.provider,
      `r${Date.now().toString(36)}`,
    );
    return c.json({ messageId: msg.id }, 202);
  });
