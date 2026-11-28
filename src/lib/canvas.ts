import { extOf } from './format';
import { FriendlyError } from './types';

/** Browsers (Safari especially) refuse canvases much larger than ~16.7 megapixels. */
export const MAX_PIXELS = 16_000_000;

export type Drawable = ImageBitmap | HTMLCanvasElement | HTMLImageElement;

export interface Decoded {
  source: Drawable;
  width: number;
  height: number;
}

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function loadViaImg(blob: Blob): Promise<Decoded> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ source: img, width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('decode failed'));
    };
    img.src = url;
  });
}

async function decodeBlob(blob: Blob, orientation: 'from-image' | 'none'): Promise<Decoded> {
  try {
    const bmp = await createImageBitmap(blob, { imageOrientation: orientation });
    return { source: bmp, width: bmp.width, height: bmp.height };
  } catch {
    return loadViaImg(blob);
  }
}

/** Decode any image the browser understands, plus iPhone HEIC photos. */
export async function decodeImageFile(file: Blob & { name?: string }): Promise<Decoded> {
  const ext = extOf(file.name ?? '');
  const isHeic = ext === 'heic' || ext === 'heif' || /hei[cf]/.test(file.type);
  try {
    return await decodeBlob(file, 'from-image');
  } catch {
    if (isHeic) {
      try {
        const { default: heic2any } = await import('heic2any');
        const out = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.95 });
        const jpg = Array.isArray(out) ? out[0] : out;
        return await decodeBlob(jpg, 'from-image');
      } catch {
        /* fall through */
      }
    }
    if (ext === 'tif' || ext === 'tiff') {
      throw new FriendlyError('This browser can’t open TIFF images. Try opening the file in Safari, or save it as JPG first.');
    }
    throw new FriendlyError('This image couldn’t be opened. It may be damaged or in an unusual format.');
  }
}

export async function decodeBytes(bytes: Uint8Array, mime: string): Promise<Decoded> {
  return decodeBlob(new Blob([bytes as BlobPart], { type: mime }), 'none');
}

/** Clamp dimensions so the canvas stays within browser limits. */
export function clampDims(w: number, h: number): [number, number] {
  const px = w * h;
  if (px <= MAX_PIXELS) return [Math.max(1, Math.round(w)), Math.max(1, Math.round(h))];
  const s = Math.sqrt(MAX_PIXELS / px);
  return [Math.max(1, Math.floor(w * s)), Math.max(1, Math.floor(h * s))];
}

/**
 * Draw `src` into a new canvas of w×h with good-quality downscaling
 * (halving in steps avoids the jagged look of one big downscale).
 */
export function drawScaled(
  src: Drawable,
  srcW: number,
  srcH: number,
  w: number,
  h: number,
  opts: { background?: string; grayscale?: boolean } = {},
): HTMLCanvasElement {
  [w, h] = clampDims(w, h);
  let cur: Drawable = src;
  let cw = srcW;
  let ch = srcH;
  while (cw / 2 >= w && ch / 2 >= h) {
    const [nw, nh] = clampDims(Math.round(cw / 2), Math.round(ch / 2));
    const step = makeCanvas(nw, nh);
    const sctx = step.getContext('2d')!;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(cur, 0, 0, nw, nh);
    cur = step;
    cw = nw;
    ch = nh;
  }
  const out = makeCanvas(w, h);
  const ctx = out.getContext('2d', { willReadFrequently: !!opts.grayscale })!;
  if (opts.background) {
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(cur, 0, 0, out.width, out.height);
  if (opts.grayscale) toGray(out);
  return out;
}

export function toGray(c: HTMLCanvasElement) {
  const ctx = c.getContext('2d')!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const y = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
    d[i] = d[i + 1] = d[i + 2] = y;
  }
  ctx.putImageData(img, 0, 0);
}

export function hasTransparency(src: Drawable, w: number, h: number): boolean {
  // Sample on a small canvas – plenty to spot transparent areas, and fast.
  const s = Math.min(1, 512 / Math.max(w, h));
  const c = makeCanvas(w * s, h * s);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}

export function encodeCanvas(c: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    c.toBlob((b) => (b ? resolve(b) : reject(new FriendlyError('Your browser ran out of memory. Try a smaller size or fewer files at once.'))), mime, quality);
  });
}

/** Write a DPI value into a JPEG's JFIF header (adds one if missing). */
export async function setJpegDpi(blob: Blob, dpi: number): Promise<Blob> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return blob;
  const d = Math.max(1, Math.min(65535, Math.round(dpi)));
  const isJfif =
    buf[2] === 0xff && buf[3] === 0xe0 && buf[6] === 0x4a && buf[7] === 0x46 && buf[8] === 0x49 && buf[9] === 0x46 && buf[10] === 0;
  if (isJfif) {
    buf[13] = 1; // units: dots per inch
    buf[14] = d >> 8;
    buf[15] = d & 0xff;
    buf[16] = d >> 8;
    buf[17] = d & 0xff;
    return new Blob([buf], { type: 'image/jpeg' });
  }
  const app0 = new Uint8Array([
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, d >> 8, d & 0xff, d >> 8, d & 0xff, 0x00, 0x00,
  ]);
  return new Blob([buf.subarray(0, 2), app0, buf.subarray(2)], { type: 'image/jpeg' });
}

export function release(src: Drawable) {
  if ('close' in src && typeof src.close === 'function') src.close();
  if (src instanceof HTMLCanvasElement) {
    src.width = 0;
    src.height = 0;
  }
}
