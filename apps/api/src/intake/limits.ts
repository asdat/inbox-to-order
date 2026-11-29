import { PDFDocument } from 'pdf-lib';
import type { InboundInput } from './parse';

// Per-PDF and per-message caps. They bound what one message can cost in model input.
export const MAX_PDF_BYTES = 5 * 1024 * 1024; // per PDF and summed over all PDFs
export const MAX_PDF_PAGES = 20; // summed over all PDFs
export const MAX_ATTACHMENTS = 5;
export const MAX_TEXT_CHARS = 50_000; // body + text attachments + subject, together
export const MAX_SUBJECT_CHARS = 300;
export const MAX_TEXT_ATTACHMENT_BYTES = 200 * 1024;
const ALLOWED = new Set(['application/pdf', 'text/plain']);

export type LimitResult =
  { ok: true; input: InboundInput } | { ok: false; status: 413 | 422; reason: string };

/** Enforces intake limits. Attachments of other types are dropped (signatures, logos), not rejected. */
export async function checkLimits(input: InboundInput): Promise<LimitResult> {
  if (input.subject.length > MAX_SUBJECT_CHARS) {
    return { ok: false, status: 413, reason: 'The subject is longer than 300 characters.' };
  }
  let textBudget = input.text.length + input.subject.length;
  if (textBudget > MAX_TEXT_CHARS) {
    return { ok: false, status: 413, reason: 'The message text is longer than 50 000 characters.' };
  }
  const kept = input.attachments.filter((a) => ALLOWED.has(a.mediaType));
  if (kept.length > MAX_ATTACHMENTS) {
    return {
      ok: false,
      status: 413,
      reason: `Too many files: the limit is ${MAX_ATTACHMENTS} attachments per message.`,
    };
  }
  let totalBytes = 0;
  let totalPages = 0;
  for (const a of kept) {
    if (a.mediaType === 'text/plain') {
      if (a.bytes.byteLength > MAX_TEXT_ATTACHMENT_BYTES) {
        return { ok: false, status: 413, reason: `${a.filename} is larger than 200 KB.` };
      }
      textBudget += a.bytes.byteLength;
      if (textBudget > MAX_TEXT_CHARS) {
        return {
          ok: false,
          status: 413,
          reason: 'The message text and text attachments are longer than 50 000 characters.',
        };
      }
      continue;
    }
    totalBytes += a.bytes.byteLength;
    if (a.bytes.byteLength > MAX_PDF_BYTES || totalBytes > MAX_PDF_BYTES) {
      return {
        ok: false,
        status: 413,
        reason: `PDFs are larger than 5 MB in total (${a.filename}). Send a smaller PDF.`,
      };
    }
    let pages: number;
    try {
      pages = (
        await PDFDocument.load(a.bytes, { updateMetadata: false, ignoreEncryption: true })
      ).getPageCount();
    } catch {
      return { ok: false, status: 422, reason: `${a.filename} is not a readable PDF.` };
    }
    totalPages += pages;
    if (totalPages > MAX_PDF_PAGES) {
      return {
        ok: false,
        status: 422,
        reason: `The PDFs have ${totalPages} pages in total; the limit is 20 pages.`,
      };
    }
  }
  return { ok: true, input: { ...input, attachments: kept } };
}
