import { PDFDocument, degrees } from 'pdf-lib';
import { makeCanvas, release } from './canvas';
import { tick } from './format';
import { openWithPdfJs } from './pdf';
import { FriendlyError } from './types';

export interface PageSpec {
  /** 0-based page number in the source PDF */
  index: number;
  /** extra clockwise rotation in degrees: 0, 90, 180, 270 */
  rotate: number;
}

/** Small preview of every page, as object URLs. Caller revokes them. */
export async function renderThumbs(
  bytes: Uint8Array,
  onThumb: (index: number, url: string, w: number, h: number) => void,
  isCancelled: () => boolean,
): Promise<number> {
  const doc = await openWithPdfJs(bytes);
  for (let i = 1; i <= doc.numPages; i++) {
    if (isCancelled()) break;
    await tick();
    const page = await doc.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: 220 / Math.max(base.width, base.height) });
    const canvas = makeCanvas(vp.width, vp.height);
    await page.render({ canvas, viewport: vp, background: 'white' }).promise;
    const blob: Blob = await new Promise((r) => canvas.toBlob((b) => r(b!), 'image/jpeg', 0.7));
    onThumb(i - 1, URL.createObjectURL(blob), base.width, base.height);
    release(canvas);
    page.cleanup();
  }
  const n = doc.numPages;
  return n;
}

export async function pageCount(bytes: Uint8Array): Promise<number> {
  try {
    return (await PDFDocument.load(bytes, { updateMetadata: false })).getPageCount();
  } catch {
    throw new FriendlyError('Can’t open this PDF. It may have a password or be damaged.');
  }
}

/** Build a new PDF from the chosen pages, in the chosen order, with rotations applied. */
export async function buildPdf(bytes: Uint8Array, pages: PageSpec[]): Promise<Uint8Array> {
  let src: PDFDocument;
  try {
    src = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch {
    throw new FriendlyError('Can’t open this PDF. It may have a password or be damaged.');
  }
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, pages.map((p) => p.index));
  copied.forEach((page, i) => {
    const extra = pages[i].rotate;
    if (extra) page.setRotation(degrees((((page.getRotation().angle + extra) % 360) + 360) % 360));
    out.addPage(page);
  });
  return out.save({ useObjectStreams: true });
}

/**
 * Turn "1-3, 7, 10-12" into 0-based page indexes. Returns null if it can't be read.
 * Pages may repeat or appear out of order; that is how the user wants them.
 */
export function parseRanges(text: string, total: number): number[] | null {
  const out: number[] = [];
  for (const part of text.split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(part);
    if (!m) return null;
    const a = +m[1];
    const b = m[2] ? +m[2] : a;
    if (a < 1 || b < 1 || a > total || b > total) return null;
    if (a <= b) for (let i = a; i <= b; i++) out.push(i - 1);
    else for (let i = a; i >= b; i--) out.push(i - 1);
  }
  return out.length ? out : null;
}

/** Collapse [0,1,2,5,6] into "1-3, 6-7". */
export function formatRanges(indexes: number[]): string {
  const sorted = [...new Set(indexes)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    parts.push(j > i ? `${sorted[i] + 1}-${sorted[j] + 1}` : `${sorted[i] + 1}`);
    i = j;
  }
  return parts.join(', ');
}
