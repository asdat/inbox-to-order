import { env } from 'cloudflare:workers';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as drafts from '../../src/db/drafts';
import * as messages from '../../src/db/messages';
import * as runs from '../../src/db/runs';
import { scopeFor } from '../../src/db/scope';
import * as spend from '../../src/db/spend';
import { storeInbound } from '../../src/intake/store';
import { FakeProvider, structuredResult, toolCallResult } from '../../src/llm/fake';
import { setFakeProvider } from '../../src/llm/select';
import { LlmError } from '../../src/llm/types';
import { processMessage } from '../../src/pipeline/process-message';
import { applySeed } from '../../src/seed/apply';
import { kovacExtracted, kovacProposal, notAnOrder } from './fixtures';

const fakeEnv = { ...env, LLM_FAKE: '1' } as Cloudflare.Env;
const s = () => scopeFor(env.DB, 'build');
let n = 0;
async function newMessage() {
  const { messageId } = await storeInbound(
    fakeEnv,
    s(),
    {
      from: 'ivana.kovac@kovac-gradnja.example',
      subject: 'Narudžba',
      text: 'Molim 80 vreća cementa CEM II 42.5',
      messageIdHeader: `<m${++n}@kovac-gradnja.example>`,
      sampleId: null,
      attachments: [],
    },
    'upload',
  );
  return messageId;
}
function useFake(p: FakeProvider) {
  setFakeProvider(() => p);
  return p;
}
const happy = () =>
  new FakeProvider([
    structuredResult(kovacExtracted),
    toolCallResult({ name: 'findCustomer', input: { email: 'ivana.kovac@kovac-gradnja.example' } }),
    toolCallResult({ name: 'proposeDraftOrder', input: kovacProposal }),
  ]);

beforeAll(async () => {
  await applySeed(env.DB);
});
afterEach(async () => {
  setFakeProvider(null);
  await env.DB.prepare('DELETE FROM llm_spend').run();
});

describe('processMessage', () => {
  it('turns a message into a draft awaiting approval', async () => {
    useFake(happy());
    const id = await newMessage();
    const out = await processMessage(fakeEnv, s(), id, { purpose: 'prod', retryDelayMs: 0 });
    expect(out.status).toBe('awaiting_approval');
    const d = await drafts.get(s(), out.draftId!);
    expect(d).toMatchObject({ status: 'awaiting_approval', customerId: 'cus_kg-0142', runId: out.runId });
    expect(d!.lines[0]).toMatchObject({ sku: 'BM-CEM-II-AM-25', qty: 80 });
    const run = await runs.get(s(), out.runId!);
    expect(run).toMatchObject({ status: 'succeeded', provider: 'openai' });
    expect(run!.costUsd).toBeGreaterThan(0);
    expect((await runs.listSteps(s(), out.runId!)).map((x) => x.kind)).toEqual([
      'model_call',
      'validation',
      'model_call',
      'tool_call',
      'model_call',
      'tool_call',
      'validation',
    ]);
    expect((await messages.get(s(), id))!.status).toBe('awaiting_approval');
    expect(await spend.get(env.DB, spend.today())).toBeCloseTo(run!.costUsd, 8);
  });

  it('marks a non-order after one model call with no draft (Review Focus 1)', async () => {
    const p = useFake(new FakeProvider([structuredResult(notAnOrder)]));
    const id = await newMessage();
    const out = await processMessage(fakeEnv, s(), id, { purpose: 'prod', retryDelayMs: 0 });
    expect(out).toMatchObject({ status: 'not_an_order', draftId: null });
    expect(p.calls).toHaveLength(1);
    expect(await drafts.listByMessage(s(), id)).toEqual([]);
  });

  it('processing twice leaves exactly one live draft (Review Focus 2)', async () => {
    const id = await newMessage();
    useFake(happy());
    const first = await processMessage(fakeEnv, s(), id, { purpose: 'prod', retryDelayMs: 0 });
    // A duplicate run on a finished message is a no-op: no model call, the first draft stays live.
    const dup = useFake(happy());
    const again = await processMessage(fakeEnv, s(), id, { purpose: 'prod', retryDelayMs: 0 });
    expect(again).toEqual({ runId: null, draftId: null, status: 'awaiting_approval' });
    expect(dup.calls.length).toBe(0);
    expect(
      (await drafts.listByMessage(s(), id)).filter((d) => d.status === 'awaiting_approval').map((d) => d.id),
    ).toEqual([first.draftId]);
    // A re-run (the route moves the message back to received) replaces it.
    await messages.setStatus(s(), id, 'received');
    useFake(happy());
    const second = await processMessage(fakeEnv, s(), id, { purpose: 'prod', retryDelayMs: 0 });
    const all = await drafts.listByMessage(s(), id);
    expect(all.filter((d) => d.status === 'awaiting_approval').map((d) => d.id)).toEqual([second.draftId]);
    expect(all.find((d) => d.id === first.draftId)!.status).toBe('superseded');
  });

  it('stops before any model call when the daily budget is spent', async () => {
    await spend.add(env.DB, spend.today(), 2);
    const p = useFake(happy());
    const id = await newMessage();
    const out = await processMessage(fakeEnv, s(), id, { purpose: 'prod', retryDelayMs: 0 });
    expect(out).toMatchObject({ status: 'budget_reached', runId: null });
    expect(p.calls).toHaveLength(0);
    expect((await messages.get(s(), id))!.status).toBe('budget_reached');
  });

  it('eval runs ignore the demo budget', async () => {
    await spend.add(env.DB, spend.today(), 2);
    useFake(happy());
    const out = await processMessage(fakeEnv, s(), await newMessage(), { purpose: 'eval', retryDelayMs: 0 });
    expect(out.status).toBe('awaiting_approval');
  });

  it('a provider error fails the run and still counts the spend (Review Focus 5)', async () => {
    useFake(
      new FakeProvider((_req, call) => {
        if (call === 0) return structuredResult(kovacExtracted);
        throw new LlmError('server', 'upstream 500');
      }),
    );
    const id = await newMessage();
    const out = await processMessage(fakeEnv, s(), id, { purpose: 'prod', retryDelayMs: 0 });
    expect(out.status).toBe('failed');
    const run = await runs.get(s(), out.runId!);
    expect(run).toMatchObject({ status: 'failed' });
    expect(run!.error).toContain('upstream 500');
    const steps = await runs.listSteps(s(), out.runId!);
    expect(steps.at(-1)!.error).toContain('upstream 500');
    expect(await spend.get(env.DB, spend.today())).toBeGreaterThan(0);
    const [d] = await drafts.listByMessage(s(), id);
    expect(d).toMatchObject({ status: 'failed', failureReason: expect.stringContaining('upstream 500') });
  });

  it('an extraction that throws fails cleanly', async () => {
    useFake(
      new FakeProvider(() => {
        throw new LlmError('bad_request', 'invalid key');
      }),
    );
    const out = await processMessage(fakeEnv, s(), await newMessage(), { purpose: 'prod', retryDelayMs: 0 });
    expect(out.status).toBe('failed');
  });

  it('honours a provider override for re-runs', async () => {
    let asked: string | null = null;
    setFakeProvider((id) => {
      asked = id;
      return happy();
    });
    const out = await processMessage(fakeEnv, s(), await newMessage(), {
      purpose: 'prod',
      provider: 'anthropic',
      retryDelayMs: 0,
    });
    expect(asked).toBe('anthropic');
    expect((await runs.get(s(), out.runId!))!.provider).toBe('anthropic');
  });
});

describe('processMessage claims the message', () => {
  it('does nothing for a message approved meanwhile: no run, no draft, no model call', async () => {
    const p = useFake(happy());
    const id = await newMessage();
    await messages.setStatus(s(), id, 'approved');
    const out = await processMessage(fakeEnv, s(), id, { purpose: 'prod', retryDelayMs: 0 });
    expect(out).toEqual({ runId: null, draftId: null, status: 'approved' });
    expect(p.calls.length).toBe(0);
    expect((await messages.get(s(), id))!.status).toBe('approved');
  });
});

describe('daily budget during a run', () => {
  it('stops before the next model call once the budget is spent mid-run', async () => {
    const p = useFake(happy());
    const orig = p.generate.bind(p);
    // Another run spends the rest of today's budget while this one extracts.
    p.generate = async (r) => {
      const res = await orig(r);
      await spend.add(env.DB, spend.today(), 5);
      return res;
    };
    const id = await newMessage();
    const out = await processMessage(fakeEnv, s(), id, { purpose: 'prod', retryDelayMs: 0 });
    expect(p.calls).toHaveLength(1);
    expect(out.status).toBe('budget_reached');
    expect((await messages.get(s(), id))!.status).toBe('budget_reached');
    expect(await runs.get(s(), out.runId!)).toMatchObject({ status: 'failed' });
  });
});
