import { env } from 'cloudflare:workers';
import type { ExtractedOrder } from '@ito/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { runResolve } from '../../src/agent/loop';
import { createTrace } from '../../src/agent/trace';
import { scopeFor } from '../../src/db/scope';
import { FakeProvider, toolCallResult, textResult } from '../../src/llm/fake';
import { LlmError } from '../../src/llm/types';
import { applySeed } from '../../src/seed/apply';

beforeAll(async () => {
  await applySeed(env.DB);
});

const extracted: ExtractedOrder = {
  isOrder: true,
  language: 'hr',
  customerHints: { name: null, email: 'ivana.kovac@kovac-gradnja.example', customerNumber: null },
  lines: [{ raw: '80 vreća cementa CEM II', qty: 80, unit: 'bag' }],
  requestedDelivery: null,
  deliveryAddress: null,
  notes: null,
};
const proposal = {
  customerId: 'cus_kg-0142',
  lines: [
    {
      raw: '80 vreća cementa CEM II',
      productId: 'prd_bm-cem-ii-am-25',
      qty: 80,
      unit: 'bag',
      confidence: 0.92,
      note: null,
    },
  ],
  agentFlags: [],
};
const ctx = () => ({ scope: scopeFor(env.DB, 'build'), env, runId: null, userId: null });
const opts = { maxSteps: 12, maxCostUsd: 0.1, tenantName: 'NordBuild', today: '2026-11-29', retryDelayMs: 0 };

describe('runResolve', () => {
  it('runs tools and ends on proposeDraftOrder', async () => {
    const p = new FakeProvider([
      toolCallResult({ name: 'findCustomer', input: { email: 'ivana.kovac@kovac-gradnja.example' } }),
      toolCallResult({ name: 'searchCatalog', input: { query: 'cement CEM II' } }),
      toolCallResult({ name: 'proposeDraftOrder', input: proposal }),
    ]);
    const trace = createTrace(null, 'r');
    const out = await runResolve(p, 'claude-sonnet-5-5', extracted, ctx(), trace, opts);
    expect(out).toEqual({ kind: 'proposed', proposal });
    expect(trace.steps().filter((s) => s.kind === 'model_call')).toHaveLength(3);
    expect(trace.steps().filter((s) => s.kind === 'tool_call')).toHaveLength(3);
    // The model only ever sees read + propose tools.
    expect(p.calls[0]!.tools!.map((t) => t.name)).not.toContain('createOrder');
    // Tool results go back to the model.
    expect(p.calls[1]!.messages.at(-1)!.content[0]).toMatchObject({ type: 'tool_result', isError: false });
  });

  it('stops at exactly maxSteps model calls', async () => {
    const p = new FakeProvider(() =>
      toolCallResult({ name: 'checkStock', input: { productId: 'prd_bm-cem-ii-am-25' } }),
    );
    const out = await runResolve(p, 'claude-sonnet-5-5', extracted, ctx(), createTrace(null, 'r'), opts);
    expect(out).toMatchObject({ kind: 'stopped', reason: 'max_steps' });
    expect(p.calls).toHaveLength(12);
  });

  it('stops when the run cost reaches maxCostUsd', async () => {
    const pricey = () => ({
      ...toolCallResult({ name: 'checkStock', input: { productId: 'prd_bm-cem-ii-am-25' } }),
      usage: { inputTokens: 30_000, outputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0 },
    });
    const p = new FakeProvider(() => pricey());
    const out = await runResolve(p, 'claude-sonnet-5-5', extracted, ctx(), createTrace(null, 'r'), opts);
    expect(out).toMatchObject({ kind: 'stopped', reason: 'max_cost' });
    expect(p.calls).toHaveLength(2);
  });

  it('returns invalid tool input to the model as an error and continues', async () => {
    const p = new FakeProvider([
      toolCallResult({ name: 'checkStock', input: { productId: 42 } }),
      toolCallResult({ name: 'proposeDraftOrder', input: proposal }),
    ]);
    const trace = createTrace(null, 'r');
    const out = await runResolve(p, 'claude-sonnet-5-5', extracted, ctx(), trace, opts);
    expect(out.kind).toBe('proposed');
    expect(p.calls[1]!.messages.at(-1)!.content[0]).toMatchObject({ type: 'tool_result', isError: true });
    expect(trace.steps().find((s) => s.kind === 'tool_call')!.error).toMatch(/Invalid input/);
  });

  it('a model asking for a write tool gets an error result', async () => {
    const p = new FakeProvider([
      toolCallResult({ name: 'createOrder', input: {} }),
      toolCallResult({ name: 'proposeDraftOrder', input: proposal }),
    ]);
    const trace = createTrace(null, 'r');
    await runResolve(p, 'claude-sonnet-5-5', extracted, ctx(), trace, opts);
    expect(trace.steps().find((s) => s.name === 'createOrder')!.error).toMatch(
      /createOrder (is not available|$)|Unknown tool createOrder/,
    );
  });

  it('nudges once when the model answers in text, then gives up', async () => {
    const p = new FakeProvider([textResult('Here is the order'), textResult('Done')]);
    const out = await runResolve(p, 'claude-sonnet-5-5', extracted, ctx(), createTrace(null, 'r'), opts);
    expect(out).toMatchObject({ kind: 'stopped', reason: 'no_proposal' });
    expect(JSON.stringify(p.calls[1]!.messages.at(-1))).toContain('proposeDraftOrder');
  });

  it('retries a retryable provider error once, then stops with provider_error', async () => {
    const p = new FakeProvider(() => {
      throw new LlmError('rate_limited', 'slow down');
    });
    const trace = createTrace(null, 'r');
    const out = await runResolve(p, 'claude-sonnet-5-5', extracted, ctx(), trace, opts);
    expect(out).toMatchObject({
      kind: 'stopped',
      reason: 'provider_error',
      detail: expect.stringContaining('rate_limited'),
    });
    expect(p.calls).toHaveLength(2);
    expect(trace.steps().at(-1)!.error).toContain('slow down');
  });

  it('does not retry a bad request', async () => {
    const p = new FakeProvider(() => {
      throw new LlmError('bad_request', 'bad');
    });
    await runResolve(p, 'claude-sonnet-5-5', extracted, ctx(), createTrace(null, 'r'), opts);
    expect(p.calls).toHaveLength(1);
  });
});
