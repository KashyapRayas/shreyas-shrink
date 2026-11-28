import JSZip from 'jszip';
import { decodeBytes, drawScaled, encodeCanvas, hasTransparency, release } from './canvas';
import { extOf, formatBytes, stemOf, tick } from './format';
import { ladderPasses, searchLadder } from './ladder';
import { FriendlyError, type CompressResult, type Options, type Progress } from './types';

/** Word / Excel / PowerPoint (and OpenDocument) files are zip archives – we shrink the pictures inside. */

const LEVELS = [
  { maxDim: 2200, q: 0.82 },
  { maxDim: 1800, q: 0.75 },
  { maxDim: 1500, q: 0.68 },
  { maxDim: 1250, q: 0.62 },
  { maxDim: 1000, q: 0.55 },
  { maxDim: 850, q: 0.5 },
  { maxDim: 700, q: 0.45 },
  { maxDim: 550, q: 0.4 },
  { maxDim: 420, q: 0.35 },
];

const MEDIA_RE = /(^|\/)(media|Pictures)\/[^/]+\.(jpe?g|png)$/i;
const MIME: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
};

interface Media {
  path: string;
  bytes: Uint8Array;
  isPng: boolean;
}

async function build(
  zip: JSZip,
  media: Media[],
  textFiles: Map<string, string>,
  level: (typeof LEVELS)[number],
  grayscale: boolean,
  progress: (f: number) => void,
): Promise<Blob> {
  const out = new JSZip();
  const replaced = new Map<string, Uint8Array>();
  const renames: { from: string; to: string }[] = [];

  for (let i = 0; i < media.length; i++) {
    progress((i / Math.max(1, media.length)) * 0.85);
    await tick();
    const m = media[i];
    let dec;
    try {
      dec = await decodeBytes(m.bytes, m.isPng ? 'image/png' : 'image/jpeg');
    } catch {
      continue; // unreadable picture – keep it as is
    }
    const s = Math.min(1, level.maxDim / Math.max(dec.width, dec.height));
    const w = Math.max(1, Math.round(dec.width * s));
    const h = Math.max(1, Math.round(dec.height * s));
    const keepPng = m.isPng && hasTransparency(dec.source, dec.width, dec.height);
    const c = drawScaled(dec.source, dec.width, dec.height, w, h, {
      background: keepPng ? undefined : '#ffffff',
      grayscale,
    });
    release(dec.source);
    const blob = keepPng ? await encodeCanvas(c, 'image/png') : await encodeCanvas(c, 'image/jpeg', level.q);
    release(c);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (bytes.length >= m.bytes.length * 0.95) continue;

    if (m.isPng && !keepPng) {
      // Opaque PNG → JPEG: give it a new name and update every reference to it.
      let to = m.path.replace(/\.png$/i, '.jpeg');
      while (zip.file(to)) to = to.replace(/\.jpeg$/, '_c.jpeg');
      renames.push({ from: m.path, to });
      replaced.set(to, bytes);
    } else {
      replaced.set(m.path, bytes);
    }
  }

  const renamed = new Set(renames.map((r) => r.from));
  const isOdf = !!zip.file('mimetype');

  // Copy everything across in the original order (ODF needs "mimetype" first, uncompressed).
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const path = entry.name;
    if (renamed.has(path)) {
      const to = renames.find((r) => r.from === path)!.to;
      out.file(to, replaced.get(to)!, { compression: 'STORE', createFolders: false });
      continue;
    }
    if (path === 'mimetype') {
      out.file(path, await entry.async('uint8array'), { compression: 'STORE', createFolders: false });
      continue;
    }
    if (replaced.has(path)) {
      out.file(path, replaced.get(path)!, { compression: 'STORE', createFolders: false });
      continue;
    }
    let text = textFiles.get(path);
    if (text !== undefined) {
      for (const r of renames) {
        const a = r.from.split('/').slice(-2).join('/');
        const b = r.to.split('/').slice(-2).join('/');
        text = text.split(a).join(b);
      }
      if (renames.length && path === '[Content_Types].xml') {
        if (!/Extension="jpeg"/i.test(text)) {
          text = text.replace('<Default ', '<Default Extension="jpeg" ContentType="image/jpeg"/><Default ');
        }
        for (const r of renames) {
          const part = '/' + r.to;
          text = text.replace(new RegExp(`(<Override[^>]*PartName="${part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*ContentType=")image/png`), '$1image/jpeg');
        }
      }
      if (renames.length && isOdf && path === 'META-INF/manifest.xml') {
        for (const r of renames) {
          text = text.replace(new RegExp(`<manifest:file-entry[^>]*${r.to.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^>]*>`, 'g'), (tag) =>
            tag.replace('image/png', 'image/jpeg'),
          );
        }
      }
      out.file(path, text, { createFolders: false });
      continue;
    }
    out.file(path, await entry.async('uint8array'), { createFolders: false });
  }

  progress(0.9);
  return out.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
    mimeType: MIME[isOdf ? 'odt' : 'docx'],
  });
}

export async function compressOffice(file: File, opts: Options, progress: Progress): Promise<CompressResult> {
  progress(0.03, 'Opening document');
  const ext = extOf(file.name);
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(await file.arrayBuffer());
  } catch {
    throw new FriendlyError('This document couldn’t be opened. If it’s password-protected, remove the password in Word first.');
  }
  const T = opts.targetBytes;
  if (T && file.size <= T && !opts.grayscale) {
    return { blob: file, name: file.name, missedTarget: false, notes: [`Already under ${formatBytes(T)}, so it was left exactly as it was.`] };
  }

  const media: Media[] = [];
  const textFiles = new Map<string, string>();
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    if (MEDIA_RE.test(entry.name)) {
      media.push({ path: entry.name, bytes: await entry.async('uint8array'), isPng: /\.png$/i.test(entry.name) });
    } else if (/\.(xml|rels)$/i.test(entry.name)) {
      textFiles.set(entry.name, await entry.async('string'));
    }
  }

  const name = `${stemOf(file.name)}-compressed.${ext}`;
  const type = MIME[ext] ?? 'application/octet-stream';
  const typed = (b: Blob) => new Blob([b], { type });
  const noPictures = media.length === 0;

  if (!T) {
    const out = await build(zip, media, textFiles, LEVELS[1], opts.grayscale, (f) => progress(f, 'Shrinking pictures'));
    if (out.size >= file.size) {
      return {
        blob: file,
        name: file.name,
        missedTarget: false,
        notes: [noPictures ? 'This document has no pictures, and its text is already compressed.' : 'This document is already compact — it was left as it was.'],
      };
    }
    return { blob: typed(out), name, missedTarget: false, notes: ['Pictures inside were made smaller. Text and formatting are unchanged.'] };
  }

  const passes = ladderPasses(LEVELS.length);
  const r = await searchLadder(LEVELS.length, T, (i, pass) =>
    build(zip, media, textFiles, LEVELS[i], opts.grayscale, (f) => progress((pass + f) / passes, 'Shrinking pictures')),
  );
  if (r.fits) {
    return { blob: typed(r.result), name, missedTarget: false, notes: ['Pictures inside were made smaller. Text and formatting are unchanged.'] };
  }
  const smallest = r.result.size < file.size ? typed(r.result) : file;
  return {
    blob: smallest,
    name: smallest === file ? file.name : name,
    missedTarget: true,
    notes: [
      noPictures
        ? 'This document has no pictures to shrink, and its text is already compressed.'
        : `Couldn’t get it under ${formatBytes(T)}. This is the smallest it can go while keeping it editable.`,
      'Tip: save it as a PDF from Word, then compress the PDF here — PDFs can go much smaller.',
    ],
  };
}
