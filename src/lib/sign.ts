import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { FriendlyError } from './types';
import { place, safe, viewSize } from './stamp';

/** Something placed on a page. Positions are fractions (0–1) of the page as the reader sees it, from the top left. */
export interface Placed {
  id: number;
  page: number;
  kind: 'signature' | 'text';
  x: number;
  y: number;
  /** width as a fraction of the page width */
  w: number;
  /** signatures: width ÷ height of the picture. Text: unused */
  ratio: number;
  text?: string;
}

export interface Signature {
  url: string;
  bytes: Uint8Array;
  /** width ÷ height */
  ratio: number;
}

/** Text size for a placed text item, in points, from its width setting. */
export const textSize = (w: number, pageWidth: number) => Math.max(8, Math.min(40, w * pageWidth * 0.2));

export function itemHeight(it: Placed, pageW: number, pageH: number): number {
  if (it.kind === 'signature') return (it.w * pageW) / it.ratio / pageH;
  return (textSize(it.w, pageW) * 1.25) / pageH;
}

export async function signPdf(bytes: Uint8Array, items: Placed[], sig: Signature | null): Promise<Uint8Array> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch {
    throw new FriendlyError('Can’t open this PDF. It may have a password or be damaged.');
  }
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const img = sig ? await doc.embedPng(sig.bytes) : null;
  const pages = doc.getPages();
  for (const it of items) {
    const page = pages[it.page];
    if (!page) continue;
    const [vw, vh] = viewSize(page);
    if (it.kind === 'signature' && img) {
      const w = it.w * vw;
      const h = w / it.ratio;
      const p = place(page, it.x * vw, vh - it.y * vh - h, 0);
      page.drawImage(img, { x: p.x, y: p.y, width: w, height: h, rotate: p.angle });
    } else if (it.kind === 'text' && it.text) {
      const size = textSize(it.w, vw);
      const p = place(page, it.x * vw, vh - it.y * vh - size, 0);
      page.drawText(safe(it.text), { x: p.x, y: p.y, size, font, color: rgb(0.08, 0.08, 0.08), rotate: p.angle });
    }
  }
  return doc.save({ useObjectStreams: true });
}

/** Crop transparent margins and return a PNG. */
export async function signatureFromCanvas(c: HTMLCanvasElement): Promise<Signature | null> {
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const { width, height } = c;
  const d = ctx.getImageData(0, 0, width, height).data;
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (d[(y * width + x) * 4 + 3] > 12) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const pad = 6;
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  x1 = Math.min(width - 1, x1 + pad);
  y1 = Math.min(height - 1, y1 + pad);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1;
  out.height = y1 - y0 + 1;
  out.getContext('2d')!.drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  const blob: Blob = await new Promise((r) => out.toBlob((b) => r(b!), 'image/png'));
  return { url: URL.createObjectURL(blob), bytes: new Uint8Array(await blob.arrayBuffer()), ratio: out.width / out.height };
}
