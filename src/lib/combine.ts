import { PDFDocument } from 'pdf-lib';
import { decodeImageFile, drawScaled, encodeCanvas, release } from './canvas';
import { kindOf, tick } from './format';
import { compressPdfBytes } from './pdf';
import { FriendlyError, type Options, type Progress } from './types';

export type PageSize = 'a4' | 'letter' | 'image';

const SIZES: Record<'a4' | 'letter', [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
};

export async function combineToPdf(
  files: File[],
  pageSize: PageSize,
  opts: Options,
  progress: Progress,
): Promise<{ bytes: Uint8Array; notes: string[]; missedTarget: boolean }> {
  const out = await PDFDocument.create();
  const share = opts.targetBytes ? 0.4 : 0.9;

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    progress((i / files.length) * share, `Adding ${f.name}`);
    await tick();
    const kind = kindOf(f);
    if (kind === 'pdf') {
      let src: PDFDocument;
      try {
        src = await PDFDocument.load(await f.arrayBuffer(), { updateMetadata: false });
      } catch {
        throw new FriendlyError(`“${f.name}” couldn’t be added. It may be password-protected or damaged.`);
      }
      const pages = await out.copyPages(src, src.getPageIndices());
      pages.forEach((p) => out.addPage(p));
      continue;
    }
    if (kind !== 'image') throw new FriendlyError(`“${f.name}” isn’t a picture or PDF, so it can’t be combined.`);

    const dec = await decodeImageFile(f);
    const s = Math.min(1, 2400 / Math.max(dec.width, dec.height));
    const c = drawScaled(dec.source, dec.width, dec.height, dec.width * s, dec.height * s, {
      background: '#ffffff',
      grayscale: opts.grayscale,
    });
    release(dec.source);
    const jpg = new Uint8Array(await (await encodeCanvas(c, 'image/jpeg', 0.85)).arrayBuffer());
    const [iw, ih] = [c.width, c.height];
    release(c);
    const img = await out.embedJpg(jpg);

    if (pageSize === 'image') {
      // Treat pictures as 150 dpi so the page comes out a sensible paper-like size.
      const w = (iw * 72) / 150;
      const h = (ih * 72) / 150;
      out.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
    } else {
      let [pw, ph] = SIZES[pageSize];
      if (iw > ih) [pw, ph] = [ph, pw]; // landscape picture → landscape page
      const margin = 24;
      const k = Math.min((pw - margin * 2) / iw, (ph - margin * 2) / ih);
      const w = iw * k;
      const h = ih * k;
      out.addPage([pw, ph]).drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
    }
  }

  const bytes = await out.save({ useObjectStreams: true });
  if (!opts.targetBytes) return { bytes, notes: [], missedTarget: false };

  const r = await compressPdfBytes(bytes, opts, (f, label) => progress(share + f * (1 - share), label));
  const hasPdf = files.some((f) => kindOf(f) === 'pdf');
  const notes = r.notes.filter((n) => !n.startsWith('Already under') && (hasPdf || !n.startsWith('Text is still')));
  return { bytes: r.bytes, notes, missedTarget: r.missedTarget };
}
