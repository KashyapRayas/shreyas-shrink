export type ResizeMode = 'none' | 'percent' | 'fit' | 'exact' | 'crop';
export type ImageFormat = 'auto' | 'jpeg' | 'png' | 'webp';
export type PdfMethod = 'auto' | 'keepText' | 'flatten';

export interface Options {
  /** Maximum size of each output file, in bytes. null = "just make it smaller". */
  targetBytes: number | null;
  resize: {
    mode: ResizeMode;
    percent: number;
    width: number | null;
    height: number | null;
    keepRatio: boolean;
  };
  imageFormat: ImageFormat;
  grayscale: boolean;
  /** Print resolution written into JPG files (e.g. 200 / 300). null = leave default. */
  dpi: number | null;
  pdfMethod: PdfMethod;
  /** Per-photo crop position, used when an exact width × height changes the shape. */
  focus?: { x: number; y: number };
}

export const defaultOptions: Options = {
  targetBytes: 1_000_000,
  resize: { mode: 'none', percent: 50, width: 1600, height: 1600, keepRatio: true },
  imageFormat: 'auto',
  grayscale: false,
  dpi: null,
  pdfMethod: 'auto',
};

export interface CompressResult {
  blob: Blob;
  name: string;
  /** true when we could not get under the requested size */
  missedTarget: boolean;
  /** Short, friendly explanations shown under the file */
  notes: string[];
  width?: number;
  height?: number;
}

export type Progress = (fraction: number, label?: string) => void;

export class FriendlyError extends Error {}
