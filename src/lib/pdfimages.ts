import JSZip from 'jszip';
import { clampDims, encodeCanvas, makeCanvas, release, setJpegDpi } from './canvas';
import { stemOf, tick } from './format';
import { openWithPdfJs } from './pdf';
import type { Progress } from './types';

export type ImageOut = 'jpeg' | 'png';

/** Render every page of a PDF to a picture. One page → the picture itself, several → a zip. */
export async function pdfToImages(
  file: File,
  format: ImageOut,
  dpi: number,
  progress: Progress,
): Promise<{ blob: Blob; name: string; pages: number }> {
  progress(0.02, 'Opening');
  const doc = await openWithPdfJs(new Uint8Array(await file.arrayBuffer()));
  const stem = stemOf(file.name);
  const ext = format === 'png' ? 'png' : 'jpg';
  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const pad = String(doc.numPages).length;
  const files: { name: string; blob: Blob }[] = [];

  for (let i = 1; i <= doc.numPages; i++) {
    progress((i - 1) / doc.numPages, `Page ${i} of ${doc.numPages}`);
    await tick();
    const page = await doc.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const [w, h] = clampDims((base.width * dpi) / 72, (base.height * dpi) / 72);
    const vp = page.getViewport({ scale: w / base.width });
    const canvas = makeCanvas(vp.width, vp.height);
    await page.render({ canvas, viewport: vp, background: 'white' }).promise;
    let blob = await encodeCanvas(canvas, mime, format === 'jpeg' ? 0.9 : undefined);
    if (format === 'jpeg') blob = await setJpegDpi(blob, dpi);
    release(canvas);
    page.cleanup();
    const name = doc.numPages === 1 ? `${stem}.${ext}` : `${stem}-page-${String(i).padStart(pad, '0')}.${ext}`;
    files.push({ name, blob });
  }
  const pages = doc.numPages;

  if (files.length === 1) return { blob: files[0].blob, name: files[0].name, pages };
  progress(0.97, 'Packing');
  const zip = new JSZip();
  for (const f of files) zip.file(f.name, f.blob, { compression: 'STORE' });
  return { blob: await zip.generateAsync({ type: 'blob', compression: 'STORE' }), name: `${stem}-pages.zip`, pages };
}
