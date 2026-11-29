import { PDFDocument } from 'pdf-lib';
import type { InboundInput } from './parse';

export const MAX_PDF_BYTES = 5 * 1024 * 1024;
export const MAX_PDF_PAGES = 20;
const ALLOWED = new Set(['application/pdf', 'text/plain']);

export type LimitResult =
  { ok: true; input: InboundInput } | { ok: false; status: 413 | 422; reason: string };

/** Enforces intake limits. Attachments of other types are dropped (signatures, logos), not rejected. */
export async function checkLimits(input: InboundInput): Promise<LimitResult> {
  const kept = input.attachments.filter((a) => ALLOWED.has(a.mediaType));
  for (const a of kept) {
    if (a.mediaType !== 'application/pdf') continue;
    if (a.bytes.byteLength > MAX_PDF_BYTES) {
      return { ok: false, status: 413, reason: `${a.filename} is larger than 5 MB. Send a smaller PDF.` };
    }
    let pages: number;
    try {
      pages = (
        await PDFDocument.load(a.bytes, { updateMetadata: false, ignoreEncryption: true })
      ).getPageCount();
    } catch {
      return { ok: false, status: 422, reason: `${a.filename} is not a readable PDF.` };
    }
    if (pages > MAX_PDF_PAGES) {
      return { ok: false, status: 422, reason: `${a.filename} has ${pages} pages; the limit is 20 pages.` };
    }
  }
  return { ok: true, input: { ...input, attachments: kept } };
}
