import { env } from 'cloudflare:workers';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as drafts from '../../src/db/drafts';
import { scopeFor } from '../../src/db/scope';
import { storeInbound } from '../../src/intake/store';
import { setFakeProvider } from '../../src/llm/select';
import { processMessage } from '../../src/pipeline/process-message';
import { SAMPLES } from '../../src/samples';
import { applySeed } from '../../src/seed/apply';

const fakeEnv = { ...env, LLM_FAKE: '1' } as Cloudflare.Env;

beforeAll(async () => {
  await applySeed(env.DB);
});
afterEach(() => setFakeProvider(null));

describe('scripted demo provider (LLM_FAKE=1, no fake registered)', () => {
  it('answers a sample email with the sample expected draft', async () => {
    setFakeProvider(null);
    const sample = SAMPLES.find((x) => x.id === 'of-clean-1')!;
    const s = scopeFor(env.DB, sample.tenantId);
    const { messageId } = await storeInbound(fakeEnv, s, sample.input, 'sample');
    const out = await processMessage(fakeEnv, s, messageId, { purpose: 'prod', retryDelayMs: 0 });
    expect(out.status).toBe('awaiting_approval');
    const d = await drafts.get(s, out.draftId!);
    expect(d!.customerId).toBe('cus_ll-0019');
    expect(d!.lines.map((l) => [l.sku, l.qty, l.unit])).toEqual(
      sample.expected!.lines.map((l) => [l.sku, l.qty, l.unit]),
    );
  });

  it('treats an unknown email as not an order', async () => {
    const s = scopeFor(env.DB, 'office');
    const { messageId } = await storeInbound(
      fakeEnv,
      s,
      {
        from: 'x@y.example',
        subject: 'Hello',
        text: 'Just saying hi',
        messageIdHeader: '<hi@y.example>',
        sampleId: null,
        attachments: [],
      },
      'upload',
    );
    const out = await processMessage(fakeEnv, s, messageId, { purpose: 'prod', retryDelayMs: 0 });
    expect(out.status).toBe('not_an_order');
  });
});
