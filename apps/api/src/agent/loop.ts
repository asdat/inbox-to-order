import { ProposedDraft, type ExtractedOrder } from '@ito/shared';
import {
  LlmError,
  type GenerateRequest,
  type GenerateResult,
  type LlmProvider,
  type Message,
  type Part,
} from '../llm/types';
import { registry as defaultRegistry } from '../tools';
import type { ToolContext } from '../tools/define';
import type { Registry } from '../tools/registry';
import { recordModelCall } from './extract';
import { resolveSystem } from './prompts';
import type { Trace } from './trace';

export type StopReason = 'max_steps' | 'max_cost' | 'no_proposal' | 'provider_error' | 'budget';
export type ResolveOutcome =
  { kind: 'proposed'; proposal: ProposedDraft } | { kind: 'stopped'; reason: StopReason; detail: string };

export interface ResolveOptions {
  maxSteps: number;
  maxCostUsd: number;
  tenantName: string;
  today: string;
  retryDelayMs?: number;
  registry?: Registry;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const usd = (n: number) => 'USD ' + n.toFixed(4);

async function generateWithRetry(
  p: LlmProvider,
  req: GenerateRequest,
  delayMs: number,
): Promise<GenerateResult> {
  try {
    return await p.generate(req);
  } catch (e) {
    if (!(e instanceof LlmError) || !e.retryable) throw e;
    if (delayMs > 0) await sleep(delayMs);
    return p.generate(req);
  }
}

/**
 * The agent loop: one model call per iteration, every tool call executed in order and traced,
 * until a valid proposeDraftOrder call. Limits on model calls and cost are enforced here.
 */
export async function runResolve(
  p: LlmProvider,
  model: string,
  extracted: ExtractedOrder,
  ctx: ToolContext,
  trace: Trace,
  opts: ResolveOptions,
): Promise<ResolveOutcome> {
  const reg = opts.registry ?? defaultRegistry;
  const tools = reg.agentToolDefinitions();
  const system = resolveSystem(opts.tenantName, opts.today);
  const messages: Message[] = [
    {
      role: 'user',
      content: [
        {
          type: 'text',
          text:
            'Extracted order:\n' + JSON.stringify(extracted, null, 2) + '\n\nResolve it into a draft order.',
        },
      ],
    },
  ];
  let nudged = false;

  for (let step = 0; step < opts.maxSteps; step++) {
    let res: GenerateResult;
    try {
      res = await generateWithRetry(
        p,
        { model, system, messages, tools, toolChoice: 'required', maxTokens: 4000 },
        opts.retryDelayMs ?? 2000,
      );
    } catch (e) {
      const err = e instanceof LlmError ? e : new LlmError('server', String(e));
      const detail = err.kind + ': ' + err.message;
      await trace.record({
        kind: 'model_call',
        name: 'resolve',
        input: { model },
        output: null,
        tokensIn: 0,
        tokensOut: 0,
        tokensCached: 0,
        costUsd: 0,
        latencyMs: 0,
        error: detail,
      });
      return { kind: 'stopped', reason: err.kind === 'budget' ? 'budget' : 'provider_error', detail };
    }
    await recordModelCall(trace, 'resolve', model, messages, res);
    messages.push({ role: 'assistant', content: res.parts });

    const calls = res.parts.filter((x): x is Extract<Part, { type: 'tool_call' }> => x.type === 'tool_call');
    if (calls.length === 0) {
      if (res.stopReason === 'refusal')
        return {
          kind: 'stopped',
          reason: 'no_proposal',
          detail: 'The model declined to process this order.',
        };
      if (nudged)
        return {
          kind: 'stopped',
          reason: 'no_proposal',
          detail: 'The model ended without calling proposeDraftOrder.',
        };
      nudged = true;
      messages.push({
        role: 'user',
        content: [
          { type: 'text', text: 'Call proposeDraftOrder now with your best draft. Do not answer in text.' },
        ],
      });
      continue;
    }

    let proposal: ProposedDraft | null = null;
    const results: Part[] = [];
    for (const call of calls) {
      const started = Date.now();
      const outcome = await reg.executeAgentTool(call.name, call.input, ctx);
      await trace.record({
        kind: 'tool_call',
        name: call.name,
        input: call.input,
        output: outcome.ok ? outcome.output : null,
        tokensIn: 0,
        tokensOut: 0,
        tokensCached: 0,
        costUsd: 0,
        latencyMs: Date.now() - started,
        error: outcome.ok ? null : outcome.error,
      });
      results.push({
        type: 'tool_result',
        callId: call.id,
        output: outcome.ok ? outcome.output : outcome.error,
        isError: !outcome.ok,
      });
      if (outcome.ok && call.name === 'proposeDraftOrder') proposal = ProposedDraft.parse(call.input);
    }
    if (proposal) return { kind: 'proposed', proposal };
    messages.push({ role: 'user', content: results });

    if (trace.totalCostUsd() >= opts.maxCostUsd) {
      return {
        kind: 'stopped',
        reason: 'max_cost',
        detail: 'Run cost reached ' + usd(trace.totalCostUsd()) + ' (limit ' + usd(opts.maxCostUsd) + ').',
      };
    }
  }
  return {
    kind: 'stopped',
    reason: 'max_steps',
    detail: 'No draft after ' + opts.maxSteps + ' model calls.',
  };
}
