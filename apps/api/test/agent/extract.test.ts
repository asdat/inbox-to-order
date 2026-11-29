import { describe, expect, it } from 'vitest';
import { createTrace } from '../../src/agent/trace';
import { extractOrder } from '../../src/agent/extract';
import { FakeProvider, structuredResult } from '../../src/llm/fake';
import type { InboundInput } from '../../src/intake/parse';

const input: InboundInput = {
  from: 'ivana.kovac@kovac-gradnja.example',
  subject: 'Narudžba',
  text: 'Molim 80 vreća cementa.',
  messageIdHeader: null,
  sampleId: null,
  attachments: [],
};
const good = {
  isOrder: true,
  language: 'hr',
  customerHints: { name: 'Kovač Gradnja', email: 'ivana.kovac@kovac-gradnja.example', customerNumber: null },
  lines: [{ raw: '80 vreća cementa', qty: 80, unit: 'bag' }],
  requestedDelivery: null,
  deliveryAddress: null,
  notes: null,
};

describe('extractOrder', () => {
  it('returns a valid order with a model step and a validation step', async () => {
    const trace = createTrace(null, 'run_1');
    const res = await extractOrder(
      new FakeProvider([structuredResult(good)]),
      'claude-haiku-5-5',
      input,
      trace,
    );
    expect(res.ok).toBe(true);
    expect(trace.steps().map((s) => s.kind)).toEqual(['model_call', 'validation']);
    expect(trace.totalCostUsd()).toBeGreaterThan(0);
  });

  it('retries once with the validation error and succeeds', async () => {
    const p = new FakeProvider([structuredResult({ ...good, lines: 'nope' }), structuredResult(good)]);
    const res = await extractOrder(p, 'claude-haiku-5-5', input, createTrace(null, 'r'));
    expect(res.ok).toBe(true);
    expect(p.calls).toHaveLength(2);
    expect(JSON.stringify(p.calls[1]!.messages.at(-1))).toContain('lines');
  });

  it('fails after the second invalid output', async () => {
    const p = new FakeProvider([structuredResult({}), structuredResult({})]);
    const res = await extractOrder(p, 'claude-haiku-5-5', input, createTrace(null, 'r'));
    expect(res).toMatchObject({ ok: false });
    if (!res.ok) expect(res.reason).toMatch(/^Extraction did not match schema/);
  });

  it('sends PDFs as document parts', async () => {
    const p = new FakeProvider([structuredResult(good)]);
    const withPdf = {
      ...input,
      attachments: [
        { filename: 'po.pdf', mediaType: 'application/pdf', bytes: new Uint8Array([37, 80, 68, 70]) },
      ],
    };
    await extractOrder(p, 'claude-haiku-5-5', withPdf, createTrace(null, 'r'));
    const parts = p.calls[0]!.messages[0]!.content;
    expect(parts.find((c) => c.type === 'document')).toMatchObject({
      type: 'document',
      data: 'JVBERg==',
      filename: 'po.pdf',
    });
  });

  it('treats a refusal as a failed extraction', async () => {
    const p = new FakeProvider([{ ...structuredResult(null), stopReason: 'refusal' }]);
    const res = await extractOrder(p, 'claude-haiku-5-5', input, createTrace(null, 'r'));
    expect(res).toMatchObject({ ok: false, reason: expect.stringContaining('declined') });
  });

  it('does not store PDF bytes in the trace', async () => {
    const trace = createTrace(null, 'r');
    const withPdf = {
      ...input,
      attachments: [{ filename: 'po.pdf', mediaType: 'application/pdf', bytes: new Uint8Array(1000) }],
    };
    await extractOrder(new FakeProvider([structuredResult(good)]), 'claude-haiku-5-5', withPdf, trace);
    expect(JSON.stringify(trace.steps()[0]!.input).length).toBeLessThan(2000);
  });
});
