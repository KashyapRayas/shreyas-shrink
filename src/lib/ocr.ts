import { PDFDocument, StandardFonts } from 'pdf-lib';
import coreUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url';
import workerUrl from 'tesseract.js/dist/worker.min.js?url';
import { clampDims, makeCanvas, release } from './canvas';
import { stemOf, tick } from './format';
import { openWithPdfJs } from './pdf';
import { place, safe, viewSize } from './stamp';
import { FriendlyError, type CompressResult, type Progress } from './types';

/**
 * Read scanned pages and either hide the words under the picture (searchable PDF) or hand back the text.
 * Everything, including the language data, is served with the app, so nothing leaves the device.
 */

type TessWorker = Awaited<ReturnType<(typeof import('tesseract.js'))['createWorker']>>;
let workerPromise: Promise<TessWorker> | null = null;
let onFraction: (f: number) => void = () => {};

const abs = (u: string) => new URL(u, document.baseURI).href;

function getWorker(): Promise<TessWorker> {
  workerPromise ??= (async () => {
    const { createWorker } = await import('tesseract.js');
    return createWorker('eng', 1, {
      workerPath: abs(workerUrl),
      corePath: abs(coreUrl),
      langPath: abs('./ocr'),
      logger: (m: { status: string; progress: number }) => {
        if (m.status === 'recognizing text') onFraction(m.progress);
      },
    });
  })();
  return workerPromise;
}

export async function closeOcr() {
  const w = workerPromise;
  workerPromise = null;
  if (w) await (await w).terminate().catch(() => {});
}

interface Word {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

function collectWords(blocks: unknown): Word[] {
  const words: Word[] = [];
  const walk = (n: any) => {
    if (!n) return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (typeof n.text === 'string' && n.bbox && !n.lines && !n.paragraphs && !n.words) {
      words.push({ text: n.text, bbox: n.bbox });
      return;
    }
    walk(n.paragraphs);
    walk(n.lines);
    walk(n.words);
  };
  walk(blocks);
  return words;
}

export async function ocrPdf(file: File, mode: 'pdf' | 'text', progress: Progress): Promise<CompressResult> {
  progress(0.02, 'Getting ready');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const doc = await openWithPdfJs(bytes);
  const total = doc.numPages;
  let out: PDFDocument | null = null;
  let font: Awaited<ReturnType<PDFDocument['embedFont']>> | null = null;
  if (mode === 'pdf') {
    try {
      out = await PDFDocument.load(bytes, { updateMetadata: false });
    } catch {
      throw new FriendlyError('Can’t open this PDF. It may have a password or be damaged.');
    }
    font = await out.embedFont(StandardFonts.Helvetica);
  }
  const pdfPages = out?.getPages();
  const worker = await getWorker();
  const textParts: string[] = [];
  let read = 0;
  let skipped = 0;
  let wordCount = 0;

  for (let p = 1; p <= total; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const chars = content.items.reduce((s, i) => s + ('str' in i ? i.str.trim().length : 0), 0);
    if (chars > 40) {
      // already has real text: leave it alone
      skipped++;
      if (mode === 'text') textParts.push(content.items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join(''));
      page.cleanup();
      continue;
    }
    onFraction = (f) => progress(((p - 1 + f) / total) * 0.97, `Reading page ${p} of ${total}`);
    onFraction(0);
    await tick();
    const base = page.getViewport({ scale: 1 });
    const [w, h] = clampDims((base.width * 300) / 72, (base.height * 300) / 72);
    const scale = Math.min(w / base.width, 3400 / Math.max(base.width, base.height));
    const vp = page.getViewport({ scale });
    const canvas = makeCanvas(vp.width, vp.height);
    await page.render({ canvas, viewport: vp, background: 'white' }).promise;
    const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
    release(canvas);
    page.cleanup();
    read++;
    if (mode === 'text') textParts.push(data.text ?? '');
    else if (pdfPages && font) {
      const target = pdfPages[p - 1];
      const [, vh] = viewSize(target);
      for (const word of collectWords(data.blocks)) {
        const t = safe(word.text.trim());
        if (!t) continue;
        const bw = (word.bbox.x1 - word.bbox.x0) / scale;
        const bh = (word.bbox.y1 - word.bbox.y0) / scale;
        if (bw <= 0 || bh <= 0) continue;
        const unit = font.widthOfTextAtSize(t, 1) || 1;
        const size = Math.min(bw / unit, bh * 1.3);
        const vx = word.bbox.x0 / scale;
        const vy = vh - word.bbox.y1 / scale + bh * 0.2;
        const pl = place(target, vx, vy, 0);
        target.drawText(t, { x: pl.x, y: pl.y, size, font, rotate: pl.angle, opacity: 0 });
        wordCount++;
      }
    }
  }

  progress(0.98, 'Saving');
  const stem = stemOf(file.name);
  const notes: string[] = [];
  if (skipped) notes.push(`${skipped} page${skipped === 1 ? '' : 's'} already had text and ${skipped === 1 ? 'was' : 'were'} left alone.`);
  if (read) notes.push('Check names, dates and numbers. Scans can be misread.');
  if (!read) notes.unshift('Every page already has text. Nothing to read.');

  if (mode === 'text') {
    const text = textParts.map((t, i) => (total > 1 ? `--- Page ${i + 1} ---\n` : '') + t.trim()).join('\n\n');
    return { blob: new Blob([text], { type: 'text/plain;charset=utf-8' }), name: `${stem}.txt`, missedTarget: false, notes };
  }
  if (!read) return { blob: file, name: file.name, missedTarget: false, notes };
  if (!wordCount) notes.unshift('No words were found. The scan may be blank or too faint.');
  const saved = await out!.save({ useObjectStreams: true });
  return { blob: new Blob([saved as BlobPart], { type: 'application/pdf' }), name: `${stem}-searchable.pdf`, missedTarget: false, notes };
}
