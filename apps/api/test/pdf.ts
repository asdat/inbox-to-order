import { PDFDocument, StandardFonts } from 'pdf-lib';

export async function makePdf(pages: number, lines: string[] = ['Purchase order']): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([595, 842]);
    lines.forEach((l, j) => page.drawText(l, { x: 50, y: 780 - j * 18, size: 12, font }));
  }
  return doc.save();
}

/** A valid one-page PDF followed by `bytes` of trailing padding (readers ignore bytes after %%EOF). */
export async function makeBigPdf(bytes: number): Promise<Uint8Array> {
  const pdf = await makePdf(1);
  const out = new Uint8Array(pdf.byteLength + bytes);
  out.set(pdf);
  out.fill(0x0a, pdf.byteLength);
  return out;
}
