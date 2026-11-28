import { clampDims, decodeImageFile, drawScaled, encodeCanvas, hasTransparency, makeCanvas, release, setJpegDpi } from './canvas';
import { cropBox, cropTarget } from './crop';
import { extOf, formatBytes, stemOf } from './format';
import type { CompressResult, Options, Progress } from './types';

const MIME: Record<string, { mime: string; ext: string }> = {
  jpeg: { mime: 'image/jpeg', ext: 'jpg' },
  png: { mime: 'image/png', ext: 'png' },
  webp: { mime: 'image/webp', ext: 'webp' },
};

/** Work out output dimensions from the resize settings. */
export function targetDims(w: number, h: number, r: Options['resize']): [number, number] {
  switch (r.mode) {
    case 'percent': {
      const p = Math.min(100, Math.max(1, r.percent)) / 100;
      return [Math.round(w * p), Math.round(h * p)];
    }
    case 'fit': {
      const sw = r.width ? r.width / w : Infinity;
      const sh = r.height ? r.height / h : Infinity;
      const s = Math.min(1, sw, sh);
      return [Math.round(w * s), Math.round(h * s)];
    }
    case 'crop':
      if (r.width && r.height) return [r.width, r.height];
      return [w, h];
    case 'exact': {
      if (r.keepRatio || !r.width || !r.height) {
        if (r.width) return [r.width, Math.round((r.width * h) / w)];
        if (r.height) return [Math.round((r.height * w) / h), r.height];
        return [w, h];
      }
      return [r.width, r.height];
    }
    default:
      return [w, h];
  }
}

export async function compressImage(file: File, opts: Options, progress: Progress): Promise<CompressResult> {
  progress(0.05, 'Opening');
  const dec = await decodeImageFile(file);
  const origW = dec.width;
  const origH = dec.height;
  let cropped = false;

  // Exact width × height in a different shape: cut out the chosen part first, then scale it.
  const crop = cropTarget(opts.resize);
  if (crop) {
    const { sx, sy, sw, sh } = cropBox(dec.width, dec.height, crop[0], crop[1], opts.focus);
    if (sw < dec.width - 1 || sh < dec.height - 1) {
      const [cw, ch] = clampDims(Math.round(sw), Math.round(sh));
      const c = makeCanvas(cw, ch);
      const ctx = c.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(dec.source, sx, sy, sw, sh, 0, 0, cw, ch);
      release(dec.source);
      dec.source = c;
      dec.width = cw;
      dec.height = ch;
      cropped = true;
    }
  }

  const [bw, bh] = targetDims(dec.width, dec.height, opts.resize);
  const inExt = extOf(file.name);
  const inputIsJpeg = file.type === 'image/jpeg' || inExt === 'jpg' || inExt === 'jpeg';

  const fmtKey = opts.imageFormat === 'auto' ? 'jpeg' : opts.imageFormat;
  const { mime, ext } = MIME[fmtKey];
  const name = `${stemOf(file.name)}-compressed.${ext}`;
  const notes: string[] = [];

  const sameFormat = (fmtKey === 'jpeg' && inputIsJpeg) || file.type === mime;
  const forcedChange =
    !sameFormat || opts.resize.mode !== 'none' || opts.grayscale || !!opts.dpi;

  // Already small enough and nothing else asked for: hand back the original untouched.
  if (opts.targetBytes && file.size <= opts.targetBytes && !forcedChange) {
    release(dec.source);
    return {
      blob: file,
      name: file.name,
      missedTarget: false,
      notes: [`Already under ${formatBytes(opts.targetBytes)}. Left as is.`],
      width: dec.width,
      height: dec.height,
    };
  }

  let background: string | undefined;
  if (mime === 'image/jpeg') {
    background = '#ffffff';
    if (!inputIsJpeg && hasTransparency(dec.source, dec.width, dec.height)) {
      notes.push('See-through areas were filled with white.');
    }
  }

  const finish = async (blob: Blob, w: number, h: number, missed: boolean): Promise<CompressResult> => {
    if (opts.dpi && mime === 'image/jpeg') blob = await setJpegDpi(blob, opts.dpi);
    if (cropped) notes.push(`Cropped to ${w}×${h} px`);
    else if (w !== origW || h !== origH) notes.push(`Resized ${origW}×${origH} → ${w}×${h} px`);
    release(dec.source);
    return { blob, name, missedTarget: missed, notes, width: w, height: h };
  };

  const render = (w: number, h: number) =>
    drawScaled(dec.source, dec.width, dec.height, w, h, { background, grayscale: opts.grayscale });

  // No size limit: one pass at good quality.
  if (!opts.targetBytes) {
    progress(0.5, 'Shrinking');
    const c = render(bw, bh);
    const blob = await encodeCanvas(c, mime, 0.82);
    const [W, H] = [c.width, c.height];
    release(c);
    if (blob.size >= file.size && !forcedChange) {
      release(dec.source);
      return {
        blob: file,
        name: file.name,
        missedTarget: false,
        notes: ['Already as small as it gets without losing quality.'],
        width: dec.width,
        height: dec.height,
      };
    }
    return finish(blob, W, H, false);
  }

  // Size limit: search for the highest quality (then largest size) that fits.
  const target = opts.targetBytes - (opts.dpi && mime === 'image/jpeg' ? 32 : 0);
  const lossy = mime !== 'image/png';
  let scale = 1;
  let smallest: { blob: Blob; w: number; h: number } | null = null;

  for (let attempt = 0; attempt < 12; attempt++) {
    const w = Math.max(1, Math.round(bw * scale));
    const h = Math.max(1, Math.round(bh * scale));
    progress(0.1 + Math.min(0.85, attempt * 0.12), attempt === 0 ? 'Shrinking' : 'Fine-tuning');
    const c = render(w, h);
    const W = c.width;
    const H = c.height;
    let ratio: number;

    if (!lossy) {
      const b = await encodeCanvas(c, mime);
      release(c);
      if (b.size <= target) return finish(b, W, H, false);
      if (!smallest || b.size < smallest.blob.size) smallest = { blob: b, w: W, h: H };
      ratio = target / b.size;
    } else {
      // Don't drop below decent quality while the picture is still large – shrink it instead.
      const qMin = Math.max(W, H) > 1200 ? 0.5 : 0.25;
      const atMin = await encodeCanvas(c, mime, qMin);
      if (atMin.size <= target) {
        let good = atMin;
        const atHi = await encodeCanvas(c, mime, 0.92);
        if (atHi.size <= target) good = atHi;
        else {
          let lo = qMin;
          let hi = 0.92;
          for (let i = 0; i < 5; i++) {
            const mid = (lo + hi) / 2;
            const b = await encodeCanvas(c, mime, mid);
            if (b.size <= target) {
              lo = mid;
              good = b;
            } else hi = mid;
          }
        }
        release(c);
        return finish(good, W, H, false);
      }
      release(c);
      if (!smallest || atMin.size < smallest.blob.size) smallest = { blob: atMin, w: W, h: H };
      ratio = target / atMin.size;
    }

    scale *= Math.min(0.9, Math.sqrt(ratio) * 0.95);
    if (bw * scale < 16 || bh * scale < 16) break;
  }

  notes.push(`Can’t go under ${formatBytes(opts.targetBytes)} and stay readable. This is the smallest.`);
  return finish(smallest!.blob, smallest!.w, smallest!.h, true);
}
