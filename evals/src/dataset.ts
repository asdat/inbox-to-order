import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderPdf, toBase64 } from './make-pdfs';
import type { EvalCase } from './types';

export const DATASETS = join(import.meta.dirname, '..', 'datasets');

export function loadCases(filter: { tenant?: string; subset?: string } = {}): EvalCase[] {
  const out: EvalCase[] = [];
  for (const tenant of readdirSync(DATASETS).sort())
    for (const id of readdirSync(join(DATASETS, tenant)).sort())
      out.push(JSON.parse(readFileSync(join(DATASETS, tenant, id, 'case.json'), 'utf8')) as EvalCase);
  return out.filter(
    (c) =>
      (!filter.tenant || c.tenant === filter.tenant) && (!filter.subset || c.tags.includes(filter.subset)),
  );
}

/** The message as the API takes it: PDFs rendered and base64-encoded. */
export async function renderMessage(c: EvalCase) {
  return {
    from: c.message.from,
    subject: c.message.subject,
    text: c.message.text,
    attachments: await Promise.all(
      c.message.attachments.map(async (a) => ({
        filename: a.filename,
        mediaType: 'application/pdf',
        base64: toBase64(await renderPdf(a.pdfLines)),
      })),
    ),
  };
}
