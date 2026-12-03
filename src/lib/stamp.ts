import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { tick } from './format';
import { FriendlyError, type Progress } from './types';

export type Corner = 'bl' | 'bc' | 'br' | 'tl' | 'tc' | 'tr';

export interface StampOptions {
  /** Diagonal text across every page, e.g. CONFIDENTIAL. Empty = none. */
  watermark: string;
  /** Number each page. */
  numbering: boolean;
  /** Text before the number, e.g. "ABC-" for Bates numbers. */
  prefix: string;
  start: number;
  /** Pad to this many digits: 7 → 0000001. */
  digits: number;
  /** "Page 3 of 10" style instead of a bare number (ignored when a prefix is set). */
  pageOfTotal: boolean;
  corner: Corner;
}

export const defaultStamp: StampOptions = {
  watermark: '',
  numbering: false,
  prefix: '',
  start: 1,
  digits: 1,
  pageOfTotal: false,
  corner: 'br',
};

/** Standard fonts only cover Latin-1; anything else would throw. */
export function safe(s: string): string {
  return s.replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
}

/** Map a point in the page as the reader sees it to the page's own coordinates (handles /Rotate). */
export function place(page: PDFPage, vx: number, vy: number, theta: number) {
  const { width: W, height: H } = page.getSize();
  const r = (((page.getRotation().angle % 360) + 360) % 360) as 0 | 90 | 180 | 270;
  const [x, y] = r === 90 ? [W - vy, vx] : r === 180 ? [W - vx, H - vy] : r === 270 ? [vy, H - vx] : [vx, vy];
  return { x, y, angle: degrees(theta + r) };
}

export function viewSize(page: PDFPage): [number, number] {
  const { width: W, height: H } = page.getSize();
  return page.getRotation().angle % 180 === 90 ? [H, W] : [W, H];
}

function drawWatermark(page: PDFPage, font: PDFFont, text: string) {
  const [vw, vh] = viewSize(page);
  const size0 = 100;
  const w0 = font.widthOfTextAtSize(text, size0);
  const diag = Math.hypot(vw, vh) * 0.7;
  const size = Math.max(18, Math.min(120, (size0 * diag) / w0));
  const w = font.widthOfTextAtSize(text, size);
  const a = Math.atan2(vh, vw);
  // draw origin is the text's bottom-left; back it off from the page centre along the diagonal
  const vx = vw / 2 - (w / 2) * Math.cos(a) + size * 0.35 * Math.sin(a);
  const vy = vh / 2 - (w / 2) * Math.sin(a) - size * 0.35 * Math.cos(a);
  const p = place(page, vx, vy, (a * 180) / Math.PI);
  page.drawText(text, { x: p.x, y: p.y, size, font, rotate: p.angle, color: rgb(0.6, 0.6, 0.6), opacity: 0.28 });
}

function drawNumber(page: PDFPage, font: PDFFont, text: string, corner: Corner) {
  const [vw, vh] = viewSize(page);
  const size = 10;
  const w = font.widthOfTextAtSize(text, size);
  const m = 28;
  const vx = corner.endsWith('l') ? m : corner.endsWith('r') ? vw - m - w : (vw - w) / 2;
  const vy = corner.startsWith('b') ? m - 6 : vh - m - 2;
  // white halo so the number stays legible on dark scans
  const halo = place(page, vx - 3, vy - 3, 0);
  page.drawRectangle({ x: halo.x, y: halo.y, width: w + 6, height: size + 6, rotate: halo.angle, color: rgb(1, 1, 1), opacity: 0.85 });
  const t = place(page, vx, vy, 0);
  page.drawText(text, { x: t.x, y: t.y, size, font, rotate: t.angle, color: rgb(0.1, 0.1, 0.1) });
}

export function numberLabel(o: StampOptions, n: number, page: number, total: number): string {
  const num = String(n).padStart(Math.max(1, o.digits), '0');
  if (o.prefix) return safe(`${o.prefix}${num}`);
  return o.pageOfTotal ? `Page ${page} of ${total}` : num;
}

/**
 * Stamp one or more PDFs. When `startAt` is given, numbering carries on from there
 * (so a set of files is numbered as one run). Returns the finished bytes and the next number.
 */
export async function stampPdf(
  bytes: Uint8Array,
  o: StampOptions,
  startAt: number,
  progress: Progress,
): Promise<{ bytes: Uint8Array; next: number; first: number; last: number }> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch {
    throw new FriendlyError('Can’t open this PDF. It may have a password or be damaged.');
  }
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const mono = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const mark = safe(o.watermark.trim()).toUpperCase();
  let n = startAt;
  for (let i = 0; i < pages.length; i++) {
    progress(i / pages.length, 'Stamping pages');
    if (i % 20 === 19) await tick();
    const page = pages[i];
    if (mark) drawWatermark(page, font, mark);
    if (o.numbering) {
      drawNumber(page, mono, numberLabel(o, n, i + 1, pages.length), o.corner);
      n++;
    }
  }
  const out = await doc.save({ useObjectStreams: true });
  return { bytes: out, next: n, first: startAt, last: n - 1 };
}
