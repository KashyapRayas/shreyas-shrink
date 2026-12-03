import { PDFDocument } from 'pdf-lib';
import { clampDims, encodeCanvas, makeCanvas, release } from './canvas';
import { tick } from './format';
import { openWithPdfJs } from './pdf';
import { FriendlyError, type Progress } from './types';

/** A rectangle as fractions (0–1) of the page as the reader sees it, measured from the top left. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type PageBoxes = Record<number, Box[]>;

interface TextItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
  hasEOL?: boolean;
}

/** Box around characters [a, b) of a text run, in page fractions. Works for rotated pages and text. */
function itemBox(item: TextItem, fa: number, fb: number, vt: number[], scale: number, vw: number, vh: number): Box {
  const [ea, eb, ec, ed, ee, ef] = multiply(vt, item.transform);
  const n = Math.max(1, item.str.length);
  const adv = Math.hypot(ea, eb) || 1;
  const upLen = Math.hypot(ec, ed) || 1;
  const total = item.width * scale;
  const h = Math.max(item.height * scale, upLen * 0.8);
  const startX = ee + (ea / adv) * total * fa;
  const startY = ef + (eb / adv) * total * fa;
  const run = total * (fb - fa);
  const ax = (ea / adv) * run;
  const ay = (eb / adv) * run;
  // "up" along the text's own vertical axis; pad a little for descenders
  const ux = (ec / upLen) * h;
  const uy = (ed / upLen) * h;
  const pts = [
    [startX - ux * 0.2, startY - uy * 0.2],
    [startX - ux * 0.2 + ax, startY - uy * 0.2 + ay],
    [startX + ux * 1.05, startY + uy * 1.05],
    [startX + ux * 1.05 + ax, startY + uy * 1.05 + ay],
  ];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  // a little extra either side, in case the estimate is slightly off: better too much black than too little
  const pad = Math.max(2, (total / n) * 0.35);
  const x0 = Math.max(0, Math.min(...xs) - pad);
  const y0 = Math.max(0, Math.min(...ys) - pad);
  const x1 = Math.min(vw, Math.max(...xs) + pad);
  const y1 = Math.min(vh, Math.max(...ys) + pad);
  return { x: x0 / vw, y: y0 / vh, w: (x1 - x0) / vw, h: (y1 - y0) / vh };
}

let mctx: CanvasRenderingContext2D | null = null;
function measureCtx() {
  mctx ??= document.createElement('canvas').getContext('2d');
  return mctx;
}

function multiply(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

/** Find every place any of `terms` appears (ignoring capitals). Returns boxes per page and the match count. */
export async function findText(bytes: Uint8Array, terms: string[], progress?: Progress): Promise<{ boxes: PageBoxes; matches: number; pagesWithText: number }> {
  const needles = terms.map((t) => t.trim().toLowerCase()).filter(Boolean);
  const doc = await openWithPdfJs(bytes);
  const boxes: PageBoxes = {};
  let matches = 0;
  let pagesWithText = 0;
  for (let p = 1; p <= doc.numPages; p++) {
    progress?.((p - 1) / doc.numPages, 'Searching');
    if (p % 10 === 0) await tick();
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items = (content.items as unknown[]).filter((i): i is TextItem => !!i && typeof i === 'object' && 'str' in i && 'transform' in i);
    if (items.some((i) => i.str.trim())) pagesWithText++;

    // Measure with the PDF's own fonts so a match in the middle of a line is placed exactly
    const fontFor = new Map<string, string | null>();
    try {
      await page.getOperatorList();
      for (const name of new Set(items.map((i) => (i as unknown as { fontName?: string }).fontName ?? ''))) {
        const loaded = name && page.commonObjs.has(name) ? (page.commonObjs.get(name) as { loadedName?: string })?.loadedName : undefined;
        if (loaded) await document.fonts.load(`16px "${loaded}"`).catch(() => {});
        fontFor.set(name, loaded ?? null);
      }
    } catch {
      /* fall back to character counts */
    }
    const g = measureCtx();
    const fraction = (it: TextItem, a: number, b: number): [number, number] => {
      const n = Math.max(1, it.str.length);
      const family = fontFor.get((it as unknown as { fontName?: string }).fontName ?? '');
      if (family && g && it.str.length > 1) {
        g.font = `100px "${family}"`;
        const whole = g.measureText(it.str).width;
        if (whole > 0) return [g.measureText(it.str.slice(0, a)).width / whole, g.measureText(it.str.slice(0, b)).width / whole];
      }
      return [a / n, b / n];
    };

    // One string for the whole page, remembering which run each character came from
    let text = '';
    const owner: { item: number; offset: number }[] = [];
    items.forEach((it, idx) => {
      if (text && !/\s$/.test(text) && !/^\s/.test(it.str)) {
        text += ' ';
        owner.push({ item: -1, offset: 0 });
      }
      for (let k = 0; k < it.str.length; k++) {
        text += it.str[k];
        owner.push({ item: idx, offset: k });
      }
      if (it.hasEOL && !/\s$/.test(text)) {
        text += ' ';
        owner.push({ item: -1, offset: 0 });
      }
    });
    const lower = text.toLowerCase();
    const found: Box[] = [];
    for (const needle of needles) {
      let from = 0;
      for (;;) {
        const at = lower.indexOf(needle, from);
        if (at < 0) break;
        from = at + needle.length;
        matches++;
        // group the matched characters by the run they belong to
        const spans = new Map<number, [number, number]>();
        for (let k = at; k < at + needle.length; k++) {
          const o = owner[k];
          if (!o || o.item < 0) continue;
          const s = spans.get(o.item);
          if (s) s[1] = o.offset + 1;
          else spans.set(o.item, [o.offset, o.offset + 1]);
        }
        spans.forEach(([a, b], idx) => {
          const [fa, fb] = fraction(items[idx], a, b);
          found.push(itemBox(items[idx], fa, fb, vp.transform, 1, vp.width, vp.height));
        });
      }
    }
    if (found.length) boxes[p - 1] = found;
    page.cleanup();
  }
  return { boxes, matches, pagesWithText };
}

/**
 * Black out the chosen areas for good. Pages with boxes are redrawn as pictures with the boxes
 * painted in, so the covered text no longer exists anywhere in the file. Other pages are kept as is.
 */
export async function redactPdf(bytes: Uint8Array, boxes: PageBoxes, progress: Progress): Promise<Uint8Array> {
  let src: PDFDocument;
  try {
    src = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch {
    throw new FriendlyError('Can’t open this PDF. It may have a password or be damaged.');
  }
  const doc = await openWithPdfJs(bytes);
  const out = await PDFDocument.create();
  const n = src.getPageCount();
  for (let i = 0; i < n; i++) {
    progress(i / n, `Page ${i + 1} of ${n}`);
    await tick();
    const list = boxes[i];
    if (!list?.length) {
      const [copy] = await out.copyPages(src, [i]);
      out.addPage(copy);
      continue;
    }
    const page = await doc.getPage(i + 1);
    const base = page.getViewport({ scale: 1 });
    const [w, h] = clampDims((base.width * 200) / 72, (base.height * 200) / 72);
    const vp = page.getViewport({ scale: w / base.width });
    const canvas = makeCanvas(vp.width, vp.height);
    await page.render({ canvas, viewport: vp, background: 'white' }).promise;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#000';
    for (const b of list) ctx.fillRect(b.x * canvas.width, b.y * canvas.height, b.w * canvas.width, b.h * canvas.height);
    const jpg = new Uint8Array(await (await encodeCanvas(canvas, 'image/jpeg', 0.88)).arrayBuffer());
    release(canvas);
    page.cleanup();
    const img = await out.embedJpg(jpg);
    out.addPage([base.width, base.height]).drawImage(img, { x: 0, y: 0, width: base.width, height: base.height });
  }
  out.setTitle('');
  out.setAuthor('');
  out.setSubject('');
  out.setKeywords([]);
  out.setCreator('');
  out.setProducer('');
  return out.save({ useObjectStreams: true });
}
