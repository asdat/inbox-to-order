import { ProviderId } from '@ito/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../app';
import { requireRole, requireSession } from '../auth/middleware';
import * as messages from '../db/messages';
import { fail } from '../http';
import { startProcessing } from '../intake/store';

export const messageRoutes = new Hono<AppEnv>()
  .use('/messages/*', requireSession())
  .post('/messages/:id/rerun', requireRole('rep', 'admin'), async (c) => {
    const body = z.object({ provider: ProviderId }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) fail(400, 'provider must be anthropic or openai');
    const { success } = await c.env.RERUN_LIMIT.limit({ key: `rerun:${c.var.session.sub}` });
    if (!success) fail(429, 'Too many re-runs, try again in a minute');
    const msg = await messages.get(c.var.scope, c.req.param('id'));
    if (!msg) fail(404, 'Message not found');
    await messages.setStatus(c.var.scope, msg.id, 'received');
    await startProcessing(
      c.env,
      c.var.scope.tenantId,
      msg.id,
      body.data.provider,
      `r${Date.now().toString(36)}`,
    );
    return c.json({ messageId: msg.id }, 202);
  });
