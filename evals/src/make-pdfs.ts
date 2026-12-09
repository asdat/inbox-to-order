import { PDFDocument, StandardFonts } from 'pdf-lib';

// Helvetica (WinAnsi) has no glyphs for č/ć/š/ž/đ: fold them so the PDF still renders. The model
// reads the PDF, so the folded text is what it sees, the same as a scanned order typed without
// diacritics.
const FOLD: Record<string, string> = {
  č: 'c',
  ć: 'c',
  š: 's',
  ž: 'z',
  đ: 'd',
  Č: 'C',
  Ć: 'C',
  Š: 'S',
  Ž: 'Z',
  Đ: 'D',
  '–': '-',
};
const fold = (s: string) => s.replace(/[čćšžđČĆŠŽĐ–]/g, (ch) => FOLD[ch] ?? ch);

/** Renders text lines into a one-page A4 PDF. Deterministic: no creation date. */
export async function renderPdf(lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setCreationDate(new Date(0));
  doc.setModificationDate(new Date(0));
  doc.setProducer('inbox-to-order evals');
  doc.setCreator('inbox-to-order evals');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  let y = 790;
  for (const line of lines) {
    page.drawText(fold(line), { x: 56, y, size: 11, font });
    y -= 18;
  }
  return doc.save({ useObjectStreams: false });
}

export const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
