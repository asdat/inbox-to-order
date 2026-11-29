import { env } from 'cloudflare:workers';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as messages from '../src/db/messages';
import { scopeFor } from '../src/db/scope';
import { FakeProvider, structuredResult, toolCallResult } from '../src/llm/fake';
import { setFakeProvider } from '../src/llm/select';
import { applySeed } from '../src/seed/apply';
import { call } from './helpers';
import { kovacExtracted, kovacProposal, notAnOrder } from './pipeline/fixtures';

const body = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    caseId: 'bm-test-1',
    tenant: 'build',
    provider: 'openai',
    message: {
      from: 'ivana.kovac@kovac-gradnja.example',
      subject: 'Narudžba',
      text: 'Molim 80 vreća cementa CEM II 42.5',
      attachments: [],
    },
    ...over,
  });
const post = (b: string, token: string | null = 'test-evals') =>
  call('/api/admin/evals/case', {
    method: 'POST',
    body: b,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });

beforeAll(async () => {
  await applySeed(env.DB);
});
afterEach(() => setFakeProvider(null));

describe('POST /api/admin/evals/case', () => {
  it('rejects a missing or wrong token', async () => {
    expect((await post(body(), null)).status).toBe(401);
    expect((await post(body(), 'nope')).status).toBe(401);
  });

  it('rejects an unknown tenant or malformed case', async () => {
    expect((await post(body({ tenant: 'nope' }))).status).toBe(400);
    expect((await post(body({ message: { from: 'x' } }))).status).toBe(400);
  });

  it('runs the pipeline synchronously and returns the actual draft', async () => {
    setFakeProvider(
      () =>
        new FakeProvider([
          structuredResult(kovacExtracted),
          toolCallResult({ name: 'proposeDraftOrder', input: kovacProposal }),
        ]),
    );
    const res = await post(body());
    expect(res.status).toBe(200);
    const out = (await res.json()) as {
      actual: unknown;
      costUsd: number;
      latencyMs: number;
      runId: string;
      status: string;
    };
    expect(out.status).toBe('awaiting_approval');
    expect(out.actual).toEqual({
      isOrder: true,
      customerId: 'cus_kg-0142',
      lines: [{ sku: 'BM-CEM-II-AM-25', qty: 80, unit: 'bag' }],
      flags: [],
    });
    expect(out.costUsd).toBeGreaterThan(0);
    expect(out.latencyMs).toBeGreaterThanOrEqual(0);
    expect(out.runId).toMatch(/^run_/);
    // Stored as an eval message, hidden from the inbox.
    const row = await env.DB.prepare(
      'SELECT purpose, source FROM inbound_messages ORDER BY received_at DESC, rowid DESC LIMIT 1',
    ).first();
    expect(row).toEqual({ purpose: 'eval', source: 'upload' });
    const listed = await messages.list(scopeFor(env.DB, 'build'));
    expect(listed.every((m) => m.purpose !== 'eval')).toBe(true);
  });

  it('reports a non-order as isOrder false', async () => {
    setFakeProvider(() => new FakeProvider([structuredResult(notAnOrder)]));
    const out = (await (await post(body({ caseId: 'bm-test-2' }))).json()) as {
      actual: unknown;
      status: string;
    };
    expect(out.status).toBe('not_an_order');
    expect(out.actual).toEqual({ isOrder: false, customerId: null, lines: [], flags: [] });
  });
});
