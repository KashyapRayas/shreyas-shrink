import type { Options } from './types';

/** Where the crop window sits: 0 = left/top edge, 0.5 = centre, 1 = right/bottom edge. */
export interface Focus {
  x: number;
  y: number;
}

export const CENTER: Focus = { x: 0.5, y: 0.5 };

/**
 * Exact width AND height with "Keep proportions" off means the photo is cropped to that shape.
 * Returns the output size, or null when no cropping is involved.
 */
export function cropTarget(r: Options['resize']): [number, number] | null {
  return r.mode === 'exact' && !r.keepRatio && r.width && r.height ? [r.width, r.height] : null;
}

/** The part of the source (in source pixels) that fills a w×h output, placed by `focus`. */
export function cropBox(srcW: number, srcH: number, w: number, h: number, focus: Focus = CENTER) {
  const scale = Math.max(w / srcW, h / srcH);
  const sw = Math.min(srcW, w / scale);
  const sh = Math.min(srcH, h / scale);
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return { sx: (srcW - sw) * clamp(focus.x), sy: (srcH - sh) * clamp(focus.y), sw, sh };
}

export const focusKey = (f?: Focus) => (f ? `${f.x.toFixed(3)},${f.y.toFixed(3)}` : '');
