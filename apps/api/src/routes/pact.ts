import type { ExtractedOrder } from '@ito/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../app';
import { issue, SESSION_COOKIE } from '../auth/session';
import * as drafts from '../db/drafts';
import * as messages from '../db/messages';
import * as runs from '../db/runs';
import { scopeFor } from '../db/scope';
import { executeApproved, issueApproval } from '../gate/approvals';
import { fail } from '../http';
import { messageKey } from '../intake/store';
import { validateDraft } from '../rules/validate-draft';
import { applySeed } from '../seed/apply';

const REP = { id: 'usr_office_rep', role: 'rep' as const };
const Body = z.object({ state: z.string(), params: z.record(z.string(), z.unknown()).optional() });

/**
 * Provider states for Pact verification. Mounted always, but answers 404 unless PACT_MODE is "1",
 * which only `bun run pact:verify` sets on a local `wrangler dev`.
 */
export const pactRoutes = new Hono<AppEnv>().post('/__pact/state', async (c) => {
  if (c.env.PACT_MODE !== '1') fail(404, 'Not found');
  const body = Body.safeParse(await c.req.json().catch(() => null));
  if (!body.success) fail(400, 'state is required');
  const { state, params } = body.data;
  const env = c.env;
  const s = scopeFor(env.DB, 'office');
  await applySeed(env.DB);
  await env.DB.prepare('DELETE FROM llm_spend').run();

  const seedDraft = async () => {
    await messages.insert(s, {
      id: 'msg_pact',
      source: 'sample',
      from: 'office@lumenlegal.example',
      subject: 'Monthly supplies',
      bodyText: 'Hi team, 20 boxes of A4 white 80g please.',
      r2Key: messageKey('office', 'msg_pact'),
      messageIdHeader: null,
      sampleId: null,
      senderVerified: true,
    });
    await messages.setStatus(s, 'msg_pact', 'awaiting_approval');
    await runs.insert(s, {
      id: 'run_pact',
      messageId: 'msg_pact',
      purpose: 'prod',
      provider: 'anthropic',
      model: 'claude-sonnet-5-5',
    });
    await runs.finish(s, 'run_pact', {
      status: 'succeeded',
      tokensIn: 3000,
      tokensOut: 300,
      tokensCached: 0,
      costUsd: 0.012,
      latencyMs: 4200,
      error: null,
    });
    const extracted: ExtractedOrder = {
      isOrder: true,
      language: 'en',
      customerHints: { name: null, email: 'office@lumenlegal.example', customerNumber: null },
      lines: [{ raw: '20 boxes of A4 white 80g', qty: 20, unit: 'box' }],
      requestedDelivery: null,
      deliveryAddress: null,
      notes: null,
    };
    const v = await validateDraft(
      s,
      {
        customerId: 'cus_ll-0019',
        lines: [
          {
            raw: '20 boxes of A4 white 80g',
            productId: 'prd_of-pap-a4-80-box',
            qty: 20,
            unit: 'box',
            confidence: 0.95,
            note: null,
          },
        ],
        agentFlags: [],
      },
      {
        extracted,
        today: new Date().toISOString().slice(0, 10),
        sender: { address: 'office@lumenlegal.example', verified: true },
      },
    );
    await drafts.insert(s, {
      id: 'drf_pact',
      messageId: 'msg_pact',
      runId: 'run_pact',
      ...v,
      status: 'awaiting_approval',
      failureReason: null,
      extracted,
    });
  };

  let token: string | undefined;
  if (state === 'office rep with a draft awaiting approval') {
    await seedDraft();
    if (params?.withToken) token = (await issueApproval(s, 'drf_pact', REP)).token;
  } else if (state === 'draft already approved') {
    await seedDraft();
    const t = (await issueApproval(s, 'drf_pact', REP)).token;
    await executeApproved(env, s, 'drf_pact', t, REP);
  } else if (state !== 'no messages') fail(400, `Unknown state ${state}`);

  const session = await issue(env.SESSION_SECRET, {
    sub: REP.id,
    name: 'Ana R.',
    role: 'rep',
    tid: 'office',
    act: 'office',
  });
  return c.json({ cookie: `${SESSION_COOKIE}=${session}`, ...(token ? { token } : {}) });
});
