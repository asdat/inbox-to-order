import { describe, expect, it } from 'vitest';
import { checkLimits } from '../src/intake/limits';
import type { InboundInput } from '../src/intake/parse';
import { makePdf } from './pdf';

const base: InboundInput = {
  from: 'a@b.example',
  subject: 's',
  text: 'order',
  messageIdHeader: null,
  attachments: [],
  sampleId: null,
};
const pdf = async (pages: number, name = 'a.pdf') => ({
  filename: name,
  mediaType: 'application/pdf',
  bytes: await makePdf(pages),
});

describe('per-message limits', () => {
  it('sums pages across PDFs', async () => {
    const r = await checkLimits({ ...base, attachments: [await pdf(12, 'a.pdf'), await pdf(12, 'b.pdf')] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain('20 pages');
  });
  it('caps the number of attachments at 5', async () => {
    const many = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => pdf(1, `p${i}.pdf`)));
    const r = await checkLimits({ ...base, attachments: many });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain('5 attachments');
  });
  it('caps the message text at 50 000 characters', async () => {
    const r = await checkLimits({ ...base, text: 'x'.repeat(50_001) });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(413);
  });
  it('caps text/plain attachments at 200 KB', async () => {
    const big = { filename: 't.txt', mediaType: 'text/plain', bytes: new Uint8Array(200 * 1024 + 1) };
    expect((await checkLimits({ ...base, attachments: [big] })).ok).toBe(false);
  });
  it('accepts two small PDFs within the totals', async () => {
    expect(
      (await checkLimits({ ...base, attachments: [await pdf(3, 'a.pdf'), await pdf(3, 'b.pdf')] })).ok,
    ).toBe(true);
  });
});

describe('shared text budget', () => {
  it('counts text attachments and the body against one 50 000 character budget', async () => {
    const t = (n: number) => ({
      filename: `t${n}.txt`,
      mediaType: 'text/plain',
      bytes: new Uint8Array(30_000).fill(0x61),
    });
    const r = await checkLimits({ ...base, text: 'x'.repeat(10_000), attachments: [t(1), t(2)] });
    expect(r.ok).toBe(false);
  });
  it('caps the subject at 300 characters', async () => {
    expect((await checkLimits({ ...base, subject: 's'.repeat(301) })).ok).toBe(false);
  });
});
