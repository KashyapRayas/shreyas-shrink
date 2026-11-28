import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  type PDFObject,
} from 'pdf-lib';
import { inflate } from 'pako';
import { clampDims, decodeBytes, drawScaled, encodeCanvas, makeCanvas, release, toGray } from './canvas';
import { formatBytes, stemOf, tick } from './format';
import { ladderPasses, searchLadder } from './ladder';
import { FriendlyError, type CompressResult, type Options, type Progress } from './types';

// ---------------------------------------------------------------- pdf.js (lazy)

type PdfJs = typeof import('pdfjs-dist');
let pdfjsPromise: Promise<PdfJs> | null = null;
export function getPdfJs(): Promise<PdfJs> {
  pdfjsPromise ??= (async () => {
    const pdfjs = await import('pdfjs-dist');
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    return pdfjs;
  })();
  return pdfjsPromise;
}

async function openWithPdfJs(bytes: Uint8Array) {
  const pdfjs = await getPdfJs();
  try {
    return await pdfjs.getDocument({ data: bytes.slice() }).promise;
  } catch (e) {
    if ((e as Error)?.name === 'PasswordException') {
      throw new FriendlyError('This PDF is password-protected. Open it, remove the password (or “Print to PDF”), then try again.');
    }
    throw new FriendlyError('This PDF couldn’t be opened. It may be damaged.');
  }
}

// ---------------------------------------------------------------- method 1: keep text, shrink pictures

const KEEP_TEXT_LEVELS = [
  { maxDim: 2400, q: 0.8 },
  { maxDim: 2000, q: 0.72 },
  { maxDim: 1700, q: 0.65 },
  { maxDim: 1400, q: 0.6 },
  { maxDim: 1200, q: 0.55 },
  { maxDim: 1000, q: 0.5 },
  { maxDim: 850, q: 0.45 },
  { maxDim: 700, q: 0.4 },
  { maxDim: 550, q: 0.35 },
];

interface ImgInfo {
  ref: PDFRef;
  stream: PDFRawStream;
  kind: 'dct' | 'flate';
  w: number;
  h: number;
  comps: number;
  predictor: number;
  columns: number;
}

const N = (s: string) => PDFName.of(s);

function num(o: PDFObject | undefined): number | undefined {
  return o instanceof PDFNumber ? o.asNumber() : undefined;
}

function first(o: PDFObject | undefined, dict: PDFDict, key: string): PDFObject | undefined {
  // Filter / DecodeParms may be a single value or a one-element array
  const v = dict.lookup(N(key));
  if (v instanceof PDFArray) return v.size() === 1 ? v.lookup(0) : v;
  return v ?? o;
}

function colorComponents(cs: PDFObject | undefined): number | null {
  if (cs instanceof PDFName) {
    const n = cs.asString();
    if (n === '/DeviceRGB') return 3;
    if (n === '/DeviceGray') return 1;
    if (n === '/DeviceCMYK') return 4;
    return null;
  }
  if (cs instanceof PDFArray && cs.size() >= 1) {
    const kind = cs.lookup(0);
    if (!(kind instanceof PDFName)) return null;
    const k = kind.asString();
    if (k === '/CalRGB') return 3;
    if (k === '/CalGray') return 1;
    if (k === '/ICCBased') {
      const s = cs.lookup(1);
      if (s instanceof PDFStream) return num(s.dict.lookup(N('N'))) ?? null;
    }
  }
  return null;
}

function findImages(doc: PDFDocument): ImgInfo[] {
  const ctx = doc.context;
  const all = ctx.enumerateIndirectObjects();
  const maskRefs = new Set<string>();
  for (const [, obj] of all) {
    if (obj instanceof PDFRawStream) {
      for (const key of ['SMask', 'Mask']) {
        const m = obj.dict.get(N(key));
        if (m instanceof PDFRef) maskRefs.add(m.toString());
      }
    }
  }
  const out: ImgInfo[] = [];
  for (const [ref, obj] of all) {
    if (!(obj instanceof PDFRawStream)) continue;
    const d = obj.dict;
    const sub = d.lookup(N('Subtype'));
    if (!(sub instanceof PDFName) || sub.asString() !== '/Image') continue;
    if (maskRefs.has(ref.toString())) continue; // masks must stay greyscale/untouched
    if (d.lookup(N('ImageMask')) === PDFBool.True || d.has(N('Decode'))) continue;
    if (obj.contents.length < 20_000) continue; // tiny images aren't worth it

    const w = num(d.lookup(N('Width')));
    const h = num(d.lookup(N('Height')));
    const bpc = num(d.lookup(N('BitsPerComponent')));
    const comps = colorComponents(d.lookup(N('ColorSpace')));
    if (!w || !h || !comps || comps === 4) continue;

    const filter = first(undefined, d, 'Filter');
    if (!(filter instanceof PDFName)) continue;
    const f = filter.asString();
    if (f === '/DCTDecode') {
      out.push({ ref, stream: obj, kind: 'dct', w, h, comps, predictor: 1, columns: w });
    } else if (f === '/FlateDecode' && bpc === 8) {
      const parms = first(undefined, d, 'DecodeParms');
      let predictor = 1;
      let columns = w;
      if (parms instanceof PDFDict) {
        predictor = num(parms.lookup(N('Predictor'))) ?? 1;
        columns = num(parms.lookup(N('Columns'))) ?? w;
        const colors = num(parms.lookup(N('Colors'))) ?? comps;
        if (colors !== comps || columns !== w) continue;
      }
      if (predictor !== 1 && predictor < 10) continue; // TIFF predictor – skip
      out.push({ ref, stream: obj, kind: 'flate', w, h, comps, predictor, columns });
    }
  }
  return out;
}

function unPng(data: Uint8Array, bpp: number, rowLen: number, rows: number): Uint8Array | null {
  const out = new Uint8Array(rowLen * rows);
  let prev = new Uint8Array(rowLen);
  for (let r = 0; r < rows; r++) {
    const start = r * (rowLen + 1);
    if (start + rowLen + 1 > data.length) return null;
    const type = data[start];
    const cur = out.subarray(r * rowLen, (r + 1) * rowLen);
    for (let i = 0; i < rowLen; i++) {
      const x = data[start + 1 + i];
      const a = i >= bpp ? cur[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      let v: number;
      switch (type) {
        case 0: v = x; break;
        case 1: v = x + a; break;
        case 2: v = x + b; break;
        case 3: v = x + ((a + b) >> 1); break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default: return null;
      }
      cur[i] = v & 0xff;
    }
    prev = cur;
  }
  return out;
}

async function decodeInfo(info: ImgInfo) {
  if (info.kind === 'dct') {
    const d = await decodeBytes(info.stream.contents, 'image/jpeg');
    return d;
  }
  let raw = inflate(info.stream.contents) as Uint8Array;
  const rowLen = info.w * info.comps;
  if (info.predictor >= 10) {
    const r = unPng(raw, info.comps, rowLen, info.h);
    if (!r) return null;
    raw = r;
  }
  if (raw.length < rowLen * info.h) return null;
  const [cw, ch] = [info.w, info.h];
  if (cw * ch > 40_000_000) return null;
  const rgba = new Uint8ClampedArray(cw * ch * 4);
  for (let p = 0, s = 0; p < rgba.length; p += 4) {
    if (info.comps === 1) {
      rgba[p] = rgba[p + 1] = rgba[p + 2] = raw[s++];
    } else {
      rgba[p] = raw[s++];
      rgba[p + 1] = raw[s++];
      rgba[p + 2] = raw[s++];
    }
    rgba[p + 3] = 255;
  }
  const c = makeCanvas(cw, ch);
  c.getContext('2d')!.putImageData(new ImageData(rgba, cw, ch), 0, 0);
  return { source: c, width: cw, height: ch };
}

async function shrinkPictures(
  bytes: Uint8Array,
  level: (typeof KEEP_TEXT_LEVELS)[number],
  grayscale: boolean,
  progress: (f: number) => void,
): Promise<Uint8Array & { size: number }> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const images = findImages(doc);
  for (let i = 0; i < images.length; i++) {
    const info = images[i];
    progress(i / Math.max(1, images.length));
    await tick();
    let dec;
    try {
      dec = await decodeInfo(info);
    } catch {
      dec = null;
    }
    if (!dec) continue;
    const s = Math.min(1, level.maxDim / Math.max(dec.width, dec.height));
    const [w, h] = clampDims(dec.width * s, dec.height * s);
    const c = drawScaled(dec.source, dec.width, dec.height, w, h, { background: '#ffffff', grayscale });
    release(dec.source);
    const jpg = new Uint8Array(await (await encodeCanvas(c, 'image/jpeg', level.q)).arrayBuffer());
    release(c);
    if (jpg.length >= info.stream.contents.length) continue;

    const dict = info.stream.dict.clone(doc.context);
    dict.delete(N('DecodeParms'));
    dict.delete(N('Length'));
    dict.set(N('Filter'), N('DCTDecode'));
    dict.set(N('Width'), PDFNumber.of(w));
    dict.set(N('Height'), PDFNumber.of(h));
    dict.set(N('ColorSpace'), N('DeviceRGB'));
    dict.set(N('BitsPerComponent'), PDFNumber.of(8));
    doc.context.assign(info.ref, PDFRawStream.of(dict, jpg));
  }
  const out = (await doc.save({ useObjectStreams: true, updateFieldAppearances: false })) as Uint8Array & { size: number };
  out.size = out.length;
  return out;
}

// ---------------------------------------------------------------- method 2: flatten pages to images

const FLATTEN_LEVELS = [
  { dpi: 150, q: 0.75 },
  { dpi: 150, q: 0.6 },
  { dpi: 125, q: 0.55 },
  { dpi: 110, q: 0.5 },
  { dpi: 96, q: 0.5 },
  { dpi: 85, q: 0.45 },
  { dpi: 72, q: 0.42 },
  { dpi: 72, q: 0.33 },
  { dpi: 60, q: 0.3 },
  { dpi: 50, q: 0.28 },
];

type PdfJsDoc = Awaited<ReturnType<typeof openWithPdfJs>>;

async function flattenPages(
  src: PdfJsDoc,
  level: (typeof FLATTEN_LEVELS)[number],
  grayscale: boolean,
  progress: (f: number) => void,
): Promise<Uint8Array & { size: number }> {
  const out = await PDFDocument.create();
  for (let i = 1; i <= src.numPages; i++) {
    progress((i - 1) / src.numPages);
    await tick();
    const page = await src.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const [w, h] = clampDims((base.width * level.dpi) / 72, (base.height * level.dpi) / 72);
    const vp = page.getViewport({ scale: w / base.width });
    const canvas = makeCanvas(vp.width, vp.height);
    await page.render({ canvas, viewport: vp, background: 'white' }).promise;
    if (grayscale) toGray(canvas);
    const jpg = new Uint8Array(await (await encodeCanvas(canvas, 'image/jpeg', level.q)).arrayBuffer());
    release(canvas);
    page.cleanup();
    const img = await out.embedJpg(jpg);
    const p = out.addPage([base.width, base.height]);
    p.drawImage(img, { x: 0, y: 0, width: base.width, height: base.height });
  }
  const bytes = (await out.save({ useObjectStreams: true })) as Uint8Array & { size: number };
  bytes.size = bytes.length;
  return bytes;
}

// ---------------------------------------------------------------- public API

const FLATTEN_NOTE = 'Pages were turned into images to reach this size, so text can no longer be selected or searched.';
const KEEP_NOTE = 'Text is still selectable and searchable.';

export async function compressPdfBytes(
  bytes: Uint8Array,
  opts: Options,
  progress: Progress,
): Promise<{ bytes: Uint8Array; missedTarget: boolean; notes: string[]; unchanged?: boolean }> {
  const T = opts.targetBytes;
  if (T && bytes.length <= T && !opts.grayscale) {
    return { bytes, missedTarget: false, notes: [`Already under ${formatBytes(T)}, so it was left exactly as it was.`], unchanged: true };
  }

  let canKeepText = opts.pdfMethod !== 'flatten';
  const canFlatten = opts.pdfMethod !== 'keepText';
  const notes: string[] = [];
  try {
    if (canKeepText) await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (e) {
    if ((e as Error)?.name === 'EncryptedPDFError' || /encrypt/i.test(String(e))) {
      if (opts.pdfMethod === 'keepText') {
        throw new FriendlyError('This PDF has security restrictions, so its text can’t be kept. Choose “Auto” or “Smallest” in More options.');
      }
    }
    canKeepText = false;
  }

  const phases = (canKeepText ? 1 : 0) + (canFlatten ? 1 : 0);
  let phase = 0;
  const phaseProgress = (label: string, passes: number) => (pass: number) => (f: number) =>
    progress((phase + Math.min(1, (pass + f) / passes)) / phases, label);

  // No size limit – one sensible pass.
  if (!T) {
    if (canKeepText) {
      const p = phaseProgress('Shrinking pictures', 1)(0);
      const out = await shrinkPictures(bytes, KEEP_TEXT_LEVELS[1], opts.grayscale, p);
      if (out.length < bytes.length * 0.97 || opts.grayscale) return { bytes: out, missedTarget: false, notes: [KEEP_NOTE] };
      if (opts.pdfMethod !== 'auto' || !canFlatten) {
        return { bytes, missedTarget: false, notes: ['This PDF is already compact — there’s nothing more to squeeze out without turning pages into images.'], unchanged: true };
      }
      phase++;
    }
    const doc = await openWithPdfJs(bytes);
    const out = await flattenPages(doc, FLATTEN_LEVELS[1], opts.grayscale, phaseProgress('Compressing pages', 1)(0));
    await doc.loadingTask.destroy();
    if (out.length >= bytes.length) {
      return { bytes, missedTarget: false, notes: ['This PDF is already compact — it was left as it was.'], unchanged: true };
    }
    return { bytes: out, missedTarget: false, notes: [FLATTEN_NOTE] };
  }

  let best: Uint8Array | null = null;
  let bestNote = '';

  if (canKeepText) {
    const passes = ladderPasses(KEEP_TEXT_LEVELS.length);
    const pp = phaseProgress('Shrinking pictures', passes);
    const r = await searchLadder(KEEP_TEXT_LEVELS.length, T, (i, pass) =>
      shrinkPictures(bytes, KEEP_TEXT_LEVELS[i], opts.grayscale, pp(pass)),
    );
    if (r.fits) return { bytes: r.result, missedTarget: false, notes: [KEEP_NOTE] };
    best = r.result;
    bestNote = KEEP_NOTE;
    phase++;
  }

  if (canFlatten) {
    const doc = await openWithPdfJs(bytes);
    const passes = ladderPasses(FLATTEN_LEVELS.length);
    const pp = phaseProgress('Compressing pages', passes);
    try {
      const r = await searchLadder(FLATTEN_LEVELS.length, T, (i, pass) =>
        flattenPages(doc, FLATTEN_LEVELS[i], opts.grayscale, pp(pass)),
      );
      if (r.fits) return { bytes: r.result, missedTarget: false, notes: [FLATTEN_NOTE] };
      if (!best || r.result.length < best.length) {
        best = r.result;
        bestNote = FLATTEN_NOTE;
      }
    } finally {
      await doc.loadingTask.destroy();
    }
  }

  if (!best || best.length >= bytes.length) {
    best = bytes;
    bestNote = '';
  }
  notes.push(`Couldn’t get it under ${formatBytes(T)} while keeping it readable. This is the smallest version.`);
  if (bestNote) notes.push(bestNote);
  if (opts.pdfMethod === 'keepText') notes.push('Tip: choose “Smallest” under More options to compress further.');
  return { bytes: best, missedTarget: true, notes };
}

export async function compressPdf(file: File, opts: Options, progress: Progress): Promise<CompressResult> {
  progress(0.02, 'Opening PDF');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const r = await compressPdfBytes(bytes, opts, progress);
  if (r.unchanged) return { blob: file, name: file.name, missedTarget: r.missedTarget, notes: r.notes };
  return {
    blob: new Blob([r.bytes as BlobPart], { type: 'application/pdf' }),
    name: `${stemOf(file.name)}-compressed.pdf`,
    missedTarget: r.missedTarget,
    notes: r.notes,
  };
}
