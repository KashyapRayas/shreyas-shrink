/*
  PDF → Word (.docx), entirely in the browser.

  How it works:
  - pdf.js gives us every piece of text with its position, size and font.
  - Pieces are grouped into lines, lines into paragraphs (using spacing, indents and
    short last lines), and each paragraph keeps its alignment, bold/italic and size.
  - Pictures on text pages (logos, signatures) are found from the drawing commands,
    cropped from a rendered copy of the page and placed where they appeared.
  - Pages with (almost) no real text are scans: they are added as a full-page picture.
*/
import { makeCanvas, encodeCanvas, release } from './canvas';
import { stemOf, tick } from './format';
import { getPdfJs, openWithPdfJs } from './pdf';
import type { CompressResult, Progress } from './types';

type Docx = typeof import('docx');
type Block = import('docx').Paragraph;

interface Style {
  family: string;
  bold: boolean;
  italic: boolean;
}
interface Piece {
  str: string;
  x: number;
  y: number; // baseline, measured from the top of the page
  w: number;
  size: number;
  style: Style;
}
interface Run {
  text: string;
  size: number;
  style: Style;
}
interface Line {
  y: number;
  x0: number;
  x1: number;
  size: number;
  runs: Run[];
  text: string;
}
interface Para {
  lines: Line[];
  x0: number;
  x1: number;
  size: number;
  runs: Run[];
}
interface Pic {
  top: number;
  left: number;
  width: number;
  height: number;
}

/* ------------------------------------------------------------------ fonts */

const FAMILIES: [RegExp, string][] = [
  [/times/i, 'Times New Roman'],
  [/arial|helvetica|liberationsans|arimo/i, 'Arial'],
  [/calibri|carlito/i, 'Calibri'],
  [/cambria|caladea/i, 'Cambria'],
  [/georgia/i, 'Georgia'],
  [/garamond/i, 'Garamond'],
  [/book\s*antiqua|palatino/i, 'Book Antiqua'],
  [/century\s*schoolbook/i, 'Century Schoolbook'],
  [/courier|mono|consolas/i, 'Courier New'],
  [/verdana/i, 'Verdana'],
  [/tahoma/i, 'Tahoma'],
  [/segoe/i, 'Segoe UI'],
  [/aptos/i, 'Aptos'],
  [/bookman/i, 'Bookman Old Style'],
];

function styleOf(page: any, fontName: string, styles: Record<string, { fontFamily?: string }>, cache: Map<string, Style>): Style {
  const hit = cache.get(fontName);
  if (hit) return hit;
  let real = '';
  let bold = false;
  let italic = false;
  try {
    const f = page.commonObjs.get(fontName);
    real = String(f?.name ?? '');
    bold = !!(f?.bold || f?.black);
    italic = !!f?.italic;
  } catch {
    /* font not loaded – fall back to the generic family */
  }
  const name = real.replace(/^[A-Z]{6}\+/, '');
  bold ||= /bold|black|heavy|semibold|demi/i.test(name);
  italic ||= /italic|oblique/i.test(name);
  const generic = styles[fontName]?.fontFamily ?? 'serif';
  const family =
    FAMILIES.find(([re]) => re.test(name))?.[1] ??
    (/mono/.test(generic) ? 'Courier New' : /sans/.test(generic) ? 'Arial' : 'Times New Roman');
  const s = { family, bold, italic };
  cache.set(fontName, s);
  return s;
}

const sameStyle = (a: Style, b: Style) => a.family === b.family && a.bold === b.bold && a.italic === b.italic;

/* ------------------------------------------------------------------ layout */

function toLines(pieces: Piece[]): Line[] {
  pieces.sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: Piece[][] = [];
  for (const p of pieces) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0].y - p.y) <= Math.max(row[0].size, p.size) * 0.45) row.push(p);
    else rows.push([p]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    const runs: Run[] = [];
    let end = -Infinity;
    for (const p of row) {
      const gap = p.x - end;
      let text = p.str;
      const prev = runs[runs.length - 1];
      if (prev && gap > p.size * 0.18 && !/\s$/.test(prev.text) && !/^\s/.test(text)) {
        text = (gap > p.size * 2.5 ? '\t' : ' ') + text;
      }
      if (prev && sameStyle(prev.style, p.style) && Math.abs(prev.size - p.size) < 0.6) prev.text += text;
      else runs.push({ text, size: p.size, style: p.style });
      end = Math.max(end, p.x + p.w);
    }
    const size = Math.max(...row.map((p) => p.size));
    return {
      y: Math.min(...row.map((p) => p.y)),
      x0: row[0].x,
      x1: end,
      size,
      runs,
      text: runs.map((r) => r.text).join(''),
    };
  });
}

function median(nums: number[]): number {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function toParas(lines: Line[], left: number, right: number): Para[] {
  const gaps = lines.slice(1).map((l, i) => l.y - lines[i].y).filter((g) => g > 0);
  const lineGap = median(gaps) || 14;
  const width = right - left;
  const paras: Para[] = [];
  let cur: Para | null = null;

  for (const line of lines) {
    const prev = cur?.lines[cur.lines.length - 1];
    let split = !prev;
    if (prev && cur) {
      const gap = line.y - prev.y;
      const sizeJump = Math.abs(line.size - prev.size) > prev.size * 0.15;
      const shortPrev = prev.x1 < right - width * 0.15 && /[.:;!?)"”]$/.test(prev.text.trim());
      const indented = line.x0 - cur.x0 > line.size * 1.2 && cur.lines.length > 1;
      const outdented = cur.x0 - line.x0 > line.size * 1.2;
      const bullet = /^\s*([•●▪◦‣\-–]|\(?[0-9a-zA-Z]{1,3}[.)])\s/.test(line.text);
      split = gap > lineGap * 1.35 || gap < 0 || sizeJump || shortPrev || indented || outdented || bullet;
    }
    if (split) {
      cur = { lines: [line], x0: line.x0, x1: line.x1, size: line.size, runs: line.runs.map((r) => ({ ...r })) };
      paras.push(cur);
      continue;
    }
    // join with the previous line: undo hyphenation, otherwise add a space
    const last = cur!.runs[cur!.runs.length - 1];
    const first = { ...line.runs[0] };
    if (/[A-Za-z]-$/.test(last.text) && /^[a-z]/.test(first.text)) last.text = last.text.slice(0, -1);
    else if (!/\s$/.test(last.text)) first.text = ' ' + first.text.replace(/^\s+/, '');
    const rest = [first, ...line.runs.slice(1).map((r) => ({ ...r }))];
    for (const r of rest) {
      const tail = cur!.runs[cur!.runs.length - 1];
      if (sameStyle(tail.style, r.style) && Math.abs(tail.size - r.size) < 0.6) tail.text += r.text;
      else cur!.runs.push(r);
    }
    cur!.lines.push(line);
    cur!.x0 = Math.min(cur!.x0, line.x0);
    cur!.x1 = Math.max(cur!.x1, line.x1);
    cur!.size = Math.max(cur!.size, line.size);
  }
  return paras;
}

/* ------------------------------------------------------------------ pictures */

type M = number[];
const mul = (m1: M, m2: M): M => [
  m1[0] * m2[0] + m1[2] * m2[1],
  m1[1] * m2[0] + m1[3] * m2[1],
  m1[0] * m2[2] + m1[2] * m2[3],
  m1[1] * m2[2] + m1[3] * m2[3],
  m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
  m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
];

function findPictures(ops: { fnArray: number[]; argsArray: any[] }, OPS: any, view: M, pageW: number, pageH: number): Pic[] {
  const pics: Pic[] = [];
  let ctm: M = [1, 0, 0, 1, 0, 0];
  const stack: M[] = [];
  const imageOps = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageXObjectRepeat]);
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = mul(ctm, args);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(ctm);
      if (Array.isArray(args?.[0]) && args[0].length === 6) ctm = mul(ctm, args[0]);
    } else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    else if (imageOps.has(fn)) {
      const m = mul(view, ctm);
      const pts = [
        [m[4], m[5]],
        [m[0] + m[4], m[1] + m[5]],
        [m[2] + m[4], m[3] + m[5]],
        [m[0] + m[2] + m[4], m[1] + m[3] + m[5]],
      ];
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const left = Math.max(0, Math.min(...xs));
      const top = Math.max(0, Math.min(...ys));
      const width = Math.min(pageW, Math.max(...xs)) - left;
      const height = Math.min(pageH, Math.max(...ys)) - top;
      if (width > 18 && height > 12) pics.push({ top, left, width, height });
    }
  }
  return pics;
}

async function renderPage(page: any, scale: number) {
  const vp = page.getViewport({ scale });
  const canvas = makeCanvas(vp.width, vp.height);
  await page.render({ canvas, viewport: vp, background: 'white' }).promise;
  return canvas;
}

async function crop(canvas: HTMLCanvasElement, scale: number, r: Pic): Promise<Uint8Array> {
  const c = makeCanvas(r.width * scale, r.height * scale);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(canvas, r.left * scale, r.top * scale, r.width * scale, r.height * scale, 0, 0, c.width, c.height);
  const bytes = new Uint8Array(await (await encodeCanvas(c, 'image/jpeg', 0.88)).arrayBuffer());
  release(c);
  return bytes;
}

/* ------------------------------------------------------------------ main */

const PAGE_NUMBER = /^\s*(page\s*)?\d{1,4}(\s*(of|\/)\s*\d{1,4})?\s*$/i;
const PX = 96 / 72; // docx image sizes are in pixels at 96 dpi
const TW = 20; // twips per point

export async function pdfToWord(file: File, progress: Progress): Promise<CompressResult> {
  progress(0.02, 'Opening');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdf = await openWithPdfJs(bytes);
  const pdfjs = await getPdfJs();
  const D: Docx = await import('docx');
  const notes: string[] = [];

  type PageData = { w: number; h: number; lines: Line[]; pics: Pic[]; scanned: boolean; page: any };
  const pages: PageData[] = [];
  const sizeSamples: number[] = [];

  try {
    // Pass 1: read text, fonts and picture positions
    for (let n = 1; n <= pdf.numPages; n++) {
      progress(0.05 + (0.45 * (n - 1)) / pdf.numPages, 'Reading text');
      await tick();
      const page = await pdf.getPage(n);
      const vp = page.getViewport({ scale: 1 });
      const ops = await page.getOperatorList();
      const tc = await page.getTextContent();
      const cache = new Map<string, Style>();
      const pieces: Piece[] = [];
      for (const it of tc.items as any[]) {
        if (!('str' in it) || !it.str || !it.str.trim()) {
          if (it?.str === ' ' && pieces.length) pieces[pieces.length - 1].str += ' ';
          continue;
        }
        const t = pdfjs.Util.transform(vp.transform, it.transform);
        const size = Math.hypot(t[2], t[3]) || Math.hypot(t[0], t[1]);
        if (Math.abs(t[1]) > size * 0.2) continue; // rotated text (stamps, margins) – skip
        pieces.push({ str: it.str, x: t[4], y: t[5], w: it.width * (size / (Math.hypot(it.transform[2], it.transform[3]) || size)), size, style: styleOf(page, it.fontName, tc.styles as any, cache) });
      }
      const chars = pieces.reduce((s, p) => s + p.str.length, 0);
      const scanned = chars < 25;
      let lines = toLines(pieces).filter((l) => !(PAGE_NUMBER.test(l.text) && (l.y < vp.height * 0.1 || l.y > vp.height * 0.88)));
      for (const l of lines) for (const r of l.runs) for (let k = 0; k < r.text.length; k += 8) sizeSamples.push(r.size);
      let pics = scanned ? [] : findPictures(ops as any, pdfjs.OPS, vp.transform, vp.width, vp.height);
      pics = pics.filter((p) => p.width * p.height < vp.width * vp.height * 0.8); // ignore full-page backgrounds
      if (scanned) lines = [];
      pages.push({ w: vp.width, h: vp.height, lines, pics, scanned, page });
    }

    const body = median(sizeSamples) || 11;
    const textPages = pages.filter((p) => !p.scanned);
    const allLines = textPages.flatMap((p) => p.lines);
    const left = allLines.length ? median(textPages.map((p) => Math.min(...p.lines.map((l) => l.x0)).valueOf()).filter(Number.isFinite)) : 72;
    const right = allLines.length ? median(textPages.map((p) => Math.max(...p.lines.map((l) => l.x1))).filter(Number.isFinite)) : pages[0].w - 72;
    const pageW = pages[0].w;
    const pageH = pages[0].h;
    const mL = Math.min(108, Math.max(36, left || 72));
    const mR = Math.min(108, Math.max(36, pageW - (right || pageW - 72)));
    const mT = 54;
    const mB = 54;
    const contentW = pageW - mL - mR;

    // Pass 2: build the Word document
    const children: Block[] = [];
    let picCount = 0;
    for (let i = 0; i < pages.length; i++) {
      progress(0.5 + (0.45 * i) / pages.length, 'Building Word file');
      await tick();
      const pg = pages[i];
      const breakBefore = i > 0;

      if (pg.scanned) {
        const scale = 150 / 72;
        const canvas = await renderPage(pg.page, scale);
        const jpg = new Uint8Array(await (await encodeCanvas(canvas, 'image/jpeg', 0.75)).arrayBuffer());
        release(canvas);
        const k = Math.min(contentW / pg.w, (pageH - mT - mB - 10) / pg.h);
        children.push(
          new D.Paragraph({
            pageBreakBefore: breakBefore,
            alignment: D.AlignmentType.CENTER,
            children: [new D.ImageRun({ type: 'jpg', data: jpg, transformation: { width: pg.w * k * PX, height: pg.h * k * PX } })],
          }),
        );
        continue;
      }

      // pictures cropped from a rendered page
      const items: { y: number; make: (first: boolean) => Promise<Block> | Block }[] = [];
      if (pg.pics.length) {
        const scale = 2;
        const canvas = await renderPage(pg.page, scale);
        for (const pic of pg.pics) {
          const jpg = await crop(canvas, scale, pic);
          picCount++;
          const k = Math.min(1, contentW / pic.width);
          const centered = Math.abs(pic.left + pic.width / 2 - pg.w / 2) < pg.w * 0.06;
          items.push({
            y: pic.top,
            make: (first) =>
              new D.Paragraph({
                pageBreakBefore: first && breakBefore,
                alignment: centered ? D.AlignmentType.CENTER : D.AlignmentType.LEFT,
                indent: centered ? undefined : { left: Math.max(0, (pic.left - mL) * TW) },
                spacing: { after: 120 },
                children: [new D.ImageRun({ type: 'jpg', data: jpg, transformation: { width: pic.width * k * PX, height: pic.height * k * PX } })],
              }),
          });
        }
        release(canvas);
      }

      const paras = toParas(pg.lines, left, right);
      paras.forEach((p, idx) => {
        const next = paras[idx + 1];
        const lastLine = p.lines[p.lines.length - 1];
        const gapAfter = next ? next.lines[0].y - lastLine.y - next.size * 1.2 : 0;
        const width = right - left;
        const mid = (p.x0 + p.x1) / 2;
        const isCenter = Math.abs(mid - pg.w / 2) < pg.w * 0.05 && p.x1 - p.x0 < width * 0.8 && p.x0 > left + width * 0.08;
        const isRight = !isCenter && Math.abs(p.x1 - right) < 6 && p.x0 > left + width * 0.35;
        const justified = p.lines.length > 2 && p.lines.slice(0, -1).filter((l) => Math.abs(l.x1 - right) < 4).length >= (p.lines.length - 1) * 0.7;
        const heading = p.size >= body * 1.25 && p.runs.reduce((s, r) => s + r.text.length, 0) < 160;
        const restX0 = p.lines.length > 1 ? Math.min(...p.lines.slice(1).map((l) => l.x0)) : p.x0;
        const firstIndent = p.lines[0].x0 - restX0;

        items.push({
          y: p.lines[0].y - p.size,
          make: (first) =>
            new D.Paragraph({
              pageBreakBefore: first && breakBefore,
              heading: heading ? (p.size >= body * 1.6 ? D.HeadingLevel.HEADING_1 : D.HeadingLevel.HEADING_2) : undefined,
              alignment: isCenter
                ? D.AlignmentType.CENTER
                : isRight
                  ? D.AlignmentType.RIGHT
                  : justified
                    ? D.AlignmentType.BOTH
                    : D.AlignmentType.LEFT,
              indent:
                isCenter || isRight
                  ? undefined
                  : {
                      left: Math.max(0, Math.round((restX0 - left) * TW)),
                      firstLine: firstIndent > 4 ? Math.round(firstIndent * TW) : undefined,
                    },
              spacing: { before: 0, after: Math.round(Math.min(30, Math.max(0, gapAfter)) * TW), line: 240 },
              children: p.runs.map(
                (r) =>
                  new D.TextRun({
                    text: r.text.replace(/\s+$/, (m) => (m.includes('\t') ? '\t' : ' ')),
                    bold: r.style.bold,
                    italics: r.style.italic,
                    size: Math.round(r.size * 2),
                    font: r.style.family,
                    color: '000000',
                  }),
              ),
            }),
        });
      });

      items.sort((a, b) => a.y - b.y);
      if (!items.length && breakBefore) children.push(new D.Paragraph({ pageBreakBefore: true, children: [] }));
      for (let k = 0; k < items.length; k++) children.push(await items[k].make(k === 0));
    }

    progress(0.97, 'Saving');
    const doc = new D.Document({
      creator: "Shreya's Shrink",
      styles: { default: { document: { run: { font: 'Times New Roman', size: Math.round(body * 2) } } } },
      sections: [
        {
          properties: {
            page: {
              size: { width: Math.round(pageW * TW), height: Math.round(pageH * TW) },
              margin: { left: Math.round(mL * TW), right: Math.round(mR * TW), top: mT * TW, bottom: mB * TW },
            },
          },
          children,
        },
      ],
    });
    const blob = await D.Packer.toBlob(doc);

    const scannedCount = pages.filter((p) => p.scanned).length;
    if (scannedCount === pages.length) {
      notes.push('This PDF is a scan, so pages were added as pictures. The text can’t be edited.');
    } else {
      notes.push('Text is editable. Check tables and columns against the original.');
      if (scannedCount) notes.push(`${scannedCount} scanned page${scannedCount > 1 ? 's were added as pictures' : ' was added as a picture'}.`);
      if (picCount) notes.push(`${picCount} picture${picCount > 1 ? 's' : ''} (like logos or signatures) copied over.`);
    }
    return { blob, name: `${stemOf(file.name)}.docx`, missedTarget: false, notes };
  } finally {
    await pdf.loadingTask.destroy();
  }
}
