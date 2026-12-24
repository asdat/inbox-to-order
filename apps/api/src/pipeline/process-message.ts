import type { MessageStatus, ProviderId } from '@ito/shared';
import { extractOrder } from '../agent/extract';
import { runResolve } from '../agent/loop';
import { createTrace } from '../agent/trace';
import * as drafts from '../db/drafts';
import * as messages from '../db/messages';
import * as runs from '../db/runs';
import { newId, type TenantScope } from '../db/scope';
import * as tenants from '../db/tenants';
import type { Env } from '../env';
import { loadInbound } from '../intake/store';
import { providerFor } from '../llm/select';
import { LlmError, type LlmProvider } from '../llm/types';
import { validateDraft } from '../rules/validate-draft';
import { canSpend, recordSpend } from './budget';

export interface ProcessOptions {
  provider?: ProviderId;
  models?: { extract: string; resolve: string };
  purpose: 'prod' | 'eval';
  retryDelayMs?: number;
  today?: string;
}
export interface ProcessResult {
  runId: string | null;
  draftId: string | null;
  status: MessageStatus;
}

const BUDGET_REASON = "Today's demo budget ran out during this run.";

/**
 * Checks the daily budget before every model call, not only when a run starts, so runs that
 * start together cannot each spend past the cap. Overshoot is bounded by calls already in flight.
 */
function budgeted(env: Env, p: LlmProvider): LlmProvider {
  return {
    id: p.id,
    async generate(req) {
      if (!(await canSpend(env))) throw new LlmError('budget', 'The daily demo budget is spent');
      return p.generate(req);
    },
  };
}

/** The whole pipeline for one inbound message: budget → extract → resolve → validate → draft. */
export async function processMessage(
  env: Env,
  s: TenantScope,
  messageId: string,
  opts: ProcessOptions,
): Promise<ProcessResult> {
  const msg = await messages.get(s, messageId);
  if (!msg) throw new Error(`Message ${messageId} not found`);
  const tenant = await tenants.get(env.DB, s.tenantId);
  if (!tenant) throw new Error(`Tenant ${s.tenantId} not found`);
  const today = opts.today ?? new Date().toISOString().slice(0, 10);

  // Claim first: a message that changed meanwhile (its old draft approved) is left alone.
  if (!(await messages.claim(s, messageId))) {
    const now = await messages.get(s, messageId);
    return { runId: null, draftId: null, status: now?.status ?? msg.status };
  }
  if (opts.purpose === 'prod' && !(await canSpend(env))) {
    await messages.setStatus(s, messageId, 'budget_reached');
    return { runId: null, draftId: null, status: 'budget_reached' };
  }

  const providerId = opts.provider ?? tenant.settings.provider;
  const models = opts.models ?? tenant.settings.models[providerId];
  const runId = newId('run');
  await runs.insert(s, {
    id: runId,
    messageId,
    purpose: opts.purpose,
    provider: providerId,
    model: models.resolve,
  });
  const trace = createTrace(s, runId, { onCost: (usd) => recordSpend(env, usd) });
  const started = Date.now();

  const finish = async (status: 'succeeded' | 'failed', error: string | null) => {
    const steps = trace.steps();
    await runs.finish(s, runId, {
      status,
      tokensIn: steps.reduce((a, x) => a + x.tokensIn, 0),
      tokensOut: steps.reduce((a, x) => a + x.tokensOut, 0),
      tokensCached: steps.reduce((a, x) => a + x.tokensCached, 0),
      costUsd: trace.totalCostUsd(),
      latencyMs: Date.now() - started,
      error,
    });
  };
  const fail = async (
    reason: string,
    extracted: Parameters<typeof drafts.insert>[1]['extracted'] = null,
    status: 'failed' | 'budget_reached' = 'failed',
  ): Promise<ProcessResult> => {
    await drafts.supersedeOpen(s, messageId);
    const draftId = newId('drf');
    await drafts.insert(s, {
      id: draftId,
      messageId,
      runId,
      customerId: null,
      lines: [],
      flags: [],
      totalCents: 0,
      status: 'failed',
      failureReason: reason,
      extracted,
    });
    await messages.setStatus(s, messageId, status);
    await finish('failed', reason);
    return { runId, draftId, status };
  };

  try {
    const input = await loadInbound(env, s, messageId);
    if (!input) return await fail('The stored message could not be read.');
    const provider =
      opts.purpose === 'prod' ? budgeted(env, providerFor(env, providerId)) : providerFor(env, providerId);

    let extracted;
    try {
      extracted = await extractOrder(provider, models.extract, input, trace, today);
    } catch (e) {
      const err = e instanceof LlmError ? e : new LlmError('server', String(e));
      const detail = err.kind + ': ' + err.message;
      await trace.record({
        kind: 'model_call',
        name: 'extract',
        input: { model: models.extract },
        output: null,
        tokensIn: 0,
        tokensOut: 0,
        tokensCached: 0,
        costUsd: 0,
        latencyMs: 0,
        error: detail,
      });
      if (err.kind === 'budget') return await fail(BUDGET_REASON, null, 'budget_reached');
      return await fail('Extraction failed: ' + detail);
    }
    if (!extracted.ok) return await fail(extracted.reason);
    if (!extracted.order.isOrder) {
      await messages.setStatus(s, messageId, 'not_an_order');
      await finish('succeeded', null);
      return { runId, draftId: null, status: 'not_an_order' };
    }

    const outcome = await runResolve(
      provider,
      models.resolve,
      extracted.order,
      { scope: s, env, runId, userId: null },
      trace,
      {
        maxSteps: tenant.settings.maxSteps,
        maxCostUsd: tenant.settings.maxCostUsd,
        tenantName: tenant.name,
        today,
        retryDelayMs: opts.retryDelayMs,
      },
    );
    if (outcome.kind === 'stopped' && outcome.reason === 'budget')
      return await fail(BUDGET_REASON, extracted.order, 'budget_reached');
    if (outcome.kind === 'stopped')
      return await fail(`Agent stopped (${outcome.reason}): ${outcome.detail}`, extracted.order);

    const validated = await validateDraft(s, outcome.proposal, {
      extracted: extracted.order,
      today,
      sender: { address: msg.from, verified: msg.senderVerified },
    });
    await trace.record({
      kind: 'validation',
      name: 'validateDraft',
      input: null,
      output: { flags: validated.flags.map((f) => f.id), totalCents: validated.totalCents },
      tokensIn: 0,
      tokensOut: 0,
      tokensCached: 0,
      costUsd: 0,
      latencyMs: 0,
      error: null,
    });
    await drafts.supersedeOpen(s, messageId);
    const draftId = newId('drf');
    await drafts.insert(s, {
      id: draftId,
      messageId,
      runId,
      ...validated,
      status: 'awaiting_approval',
      failureReason: null,
      extracted: extracted.order,
    });
    await messages.setStatus(s, messageId, 'awaiting_approval');
    await finish('succeeded', null);
    return { runId, draftId, status: 'awaiting_approval' };
  } catch (e) {
    return await fail('Unexpected error: ' + (e instanceof Error ? e.message : String(e)));
  }
}
