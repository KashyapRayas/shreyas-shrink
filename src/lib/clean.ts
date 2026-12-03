import JSZip from 'jszip';
import { PDFDocument, PDFName } from 'pdf-lib';
import { decodeImageFile, drawScaled, encodeCanvas, release } from './canvas';
import { extOf, stemOf } from './format';
import { FriendlyError, type CompressResult } from './types';

/**
 * "Clean files": remove the hidden details that travel with a document: who wrote it,
 * which software, when, where a photo was taken. Nothing visible changes.
 */

export interface Finding {
  label: string;
  value: string;
}

const OFFICE = ['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp'];

const xmlTag = (xml: string, tag: string) => {
  const m = new RegExp(`<${tag}[^>]*>([^<]+)</${tag}>`, 'i').exec(xml);
  return m ? m[1].trim() : '';
};

function dateOnly(v: string): string {
  const d = new Date(v);
  return Number.isNaN(+d) ? v : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

// ---------------------------------------------------------------- JPEG (lossless)

/** Drop EXIF / XMP / comments etc. without touching the picture data. Keeps JFIF and colour profile. */
function stripJpeg(buf: Uint8Array): { out: Uint8Array; hadExif: boolean; hadGps: boolean } {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) throw new FriendlyError('This doesn’t look like a JPG.');
  const keep: Uint8Array[] = [buf.subarray(0, 2)];
  let i = 2;
  let hadExif = false;
  let hadGps = false;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) break;
    const marker = buf[i + 1];
    if (marker === 0xda) break; // start of scan: the rest is picture data
    const len = (buf[i + 2] << 8) | buf[i + 3];
    const seg = buf.subarray(i, i + 2 + len);
    const head = String.fromCharCode(...buf.subarray(i + 4, i + 4 + 6));
    const isExif = marker === 0xe1 && head.startsWith('Exif');
    const isXmp = marker === 0xe1 && !isExif;
    const isIcc = marker === 0xe2 && String.fromCharCode(...buf.subarray(i + 4, i + 4 + 11)) === 'ICC_PROFILE';
    const isJfif = marker === 0xe0 && head.startsWith('JFIF');
    const drop = isExif || isXmp || marker === 0xfe || (marker >= 0xe1 && marker <= 0xef && !isIcc) || (marker === 0xe0 && !isJfif);
    if (isExif) {
      hadExif = true;
      hadGps = hasGps(seg.subarray(10));
    }
    if (!drop) keep.push(seg);
    i += 2 + len;
  }
  keep.push(buf.subarray(i));
  const out = new Uint8Array(keep.reduce((s, k) => s + k.length, 0));
  let p = 0;
  for (const k of keep) {
    out.set(k, p);
    p += k.length;
  }
  return { out, hadExif, hadGps };
}

/** Look for the GPS pointer (tag 0x8825) in the first IFD of an EXIF block (TIFF header onwards). */
function hasGps(tiff: Uint8Array): boolean {
  if (tiff.length < 12) return false;
  const le = tiff[0] === 0x49;
  const u16 = (o: number) => (le ? tiff[o] | (tiff[o + 1] << 8) : (tiff[o] << 8) | tiff[o + 1]);
  const u32 = (o: number) => (le ? (tiff[o] | (tiff[o + 1] << 8) | (tiff[o + 2] << 16) | (tiff[o + 3] << 24)) >>> 0 : ((tiff[o] << 24) | (tiff[o + 1] << 16) | (tiff[o + 2] << 8) | tiff[o + 3]) >>> 0);
  try {
    const ifd = u32(4);
    const n = u16(ifd);
    for (let k = 0; k < n; k++) if (u16(ifd + 2 + k * 12) === 0x8825) return true;
  } catch {
    /* ignore */
  }
  return false;
}

// ---------------------------------------------------------------- PNG (lossless)

const PNG_DROP = new Set(['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME']);

function stripPng(buf: Uint8Array): { out: Uint8Array; found: string[] } {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!sig.every((b, i) => buf[i] === b)) throw new FriendlyError('This doesn’t look like a PNG.');
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const keep: Uint8Array[] = [buf.subarray(0, 8)];
  const found: string[] = [];
  let i = 8;
  while (i + 12 <= buf.length) {
    const len = dv.getUint32(i);
    const type = String.fromCharCode(...buf.subarray(i + 4, i + 8));
    const end = i + 12 + len;
    if (PNG_DROP.has(type)) found.push(type);
    else keep.push(buf.subarray(i, end));
    i = end;
  }
  const out = new Uint8Array(keep.reduce((s, k) => s + k.length, 0));
  let p = 0;
  for (const k of keep) {
    out.set(k, p);
    p += k.length;
  }
  return { out, found };
}

// ---------------------------------------------------------------- PDF

async function readPdfFindings(file: File): Promise<Finding[]> {
  const doc = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false });
  const f: Finding[] = [];
  const add = (label: string, v: string | undefined) => v && f.push({ label, value: v });
  add('Author', doc.getAuthor());
  add('Title', doc.getTitle());
  add('Subject', doc.getSubject());
  add('Keywords', doc.getKeywords());
  add('Created with', doc.getCreator());
  add('Converted by', doc.getProducer());
  const c = doc.getCreationDate();
  const m = doc.getModificationDate();
  if (c) f.push({ label: 'Created', value: dateOnly(c.toISOString()) });
  if (m) f.push({ label: 'Last saved', value: dateOnly(m.toISOString()) });
  if (doc.catalog.has(PDFName.of('Metadata'))) f.push({ label: 'Embedded details', value: 'XMP data' });
  return f;
}

async function cleanPdf(file: File): Promise<Blob> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false });
  } catch {
    throw new FriendlyError('Can’t open this PDF. It may have a password or be damaged.');
  }
  doc.setTitle('');
  doc.setAuthor('');
  doc.setSubject('');
  doc.setKeywords([]);
  doc.setCreator('');
  doc.setProducer('');
  doc.catalog.delete(PDFName.of('Metadata'));
  doc.catalog.delete(PDFName.of('PieceInfo'));
  const info = doc.context.trailerInfo.Info;
  if (info) doc.context.trailerInfo.Info = undefined;
  const bytes = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}

// ---------------------------------------------------------------- Office

async function readOfficeFindings(file: File): Promise<Finding[]> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const f: Finding[] = [];
  const add = (label: string, v: string) => v && f.push({ label, value: v });
  const core = await zip.file('docProps/core.xml')?.async('string');
  const app = await zip.file('docProps/app.xml')?.async('string');
  if (core) {
    add('Author', xmlTag(core, 'dc:creator'));
    add('Last saved by', xmlTag(core, 'cp:lastModifiedBy'));
    add('Title', xmlTag(core, 'dc:title'));
    add('Subject', xmlTag(core, 'dc:subject'));
    add('Keywords', xmlTag(core, 'cp:keywords'));
  }
  if (app) {
    add('Company', xmlTag(app, 'Company'));
    add('Manager', xmlTag(app, 'Manager'));
  }
  const meta = await zip.file('meta.xml')?.async('string'); // OpenDocument
  if (meta) {
    add('Author', xmlTag(meta, 'dc:creator') || xmlTag(meta, 'meta:initial-creator'));
    add('Title', xmlTag(meta, 'dc:title'));
  }
  const comments = Object.keys(zip.files).filter((n) => /^word\/comments.*\.xml$/.test(n));
  if (comments.length) {
    const xml = await zip.file(comments[0])!.async('string');
    const n = (xml.match(/<w:comment[ >]/g) ?? []).length;
    if (n) f.push({ label: 'Comments', value: `${n} still in the file` });
  }
  const doc = await zip.file('word/document.xml')?.async('string');
  if (doc) {
    const ins = (doc.match(/<w:ins[ >]/g) ?? []).length;
    const del = (doc.match(/<w:del[ >]/g) ?? []).length;
    if (ins + del) f.push({ label: 'Tracked changes', value: `${ins + del} still in the file` });
  }
  return f;
}

const blankTag = (xml: string, tag: string) =>
  xml.replace(new RegExp(`(<${tag}[^>]*>)[^<]*(</${tag}>)`, 'gi'), '$1$2');

async function cleanOffice(file: File): Promise<Blob> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(await file.arrayBuffer());
  } catch {
    throw new FriendlyError('Can’t open this file. If it has a password, remove it in Word first.');
  }
  const core = zip.file('docProps/core.xml');
  if (core) {
    let x = await core.async('string');
    for (const t of ['dc:creator', 'cp:lastModifiedBy', 'dc:title', 'dc:subject', 'cp:keywords', 'dc:description', 'cp:category']) x = blankTag(x, t);
    zip.file('docProps/core.xml', x);
  }
  const app = zip.file('docProps/app.xml');
  if (app) {
    let x = await app.async('string');
    for (const t of ['Company', 'Manager', 'Application', 'AppVersion', 'HyperlinkBase']) x = blankTag(x, t);
    zip.file('docProps/app.xml', x);
  }
  const meta = zip.file('meta.xml');
  if (meta) {
    let x = await meta.async('string');
    for (const t of ['dc:creator', 'meta:initial-creator', 'dc:title', 'dc:subject', 'dc:description', 'meta:generator']) x = blankTag(x, t);
    zip.file('meta.xml', x);
  }
  const ext = extOf(file.name);
  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    mimeType: file.type || (ext === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/octet-stream'),
  });
}

// ---------------------------------------------------------------- public

export type CleanKind = 'pdf' | 'office' | 'jpeg' | 'png' | 'other-image' | 'unsupported';

export function cleanKind(file: File): CleanKind {
  const ext = extOf(file.name);
  if (file.type === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (OFFICE.includes(ext)) return 'office';
  if (file.type === 'image/jpeg' || ext === 'jpg' || ext === 'jpeg') return 'jpeg';
  if (file.type === 'image/png' || ext === 'png') return 'png';
  if (file.type.startsWith('image/') || ['webp', 'heic', 'heif', 'gif', 'bmp', 'avif'].includes(ext)) return 'other-image';
  return 'unsupported';
}

/** What's hiding in this file. Empty list = nothing found. */
export async function scanFile(file: File): Promise<Finding[]> {
  switch (cleanKind(file)) {
    case 'pdf':
      return readPdfFindings(file);
    case 'office':
      return readOfficeFindings(file);
    case 'jpeg': {
      const { hadExif, hadGps } = stripJpeg(new Uint8Array(await file.arrayBuffer()));
      const f: Finding[] = [];
      if (hadGps) f.push({ label: 'Location', value: 'Where the photo was taken' });
      if (hadExif) f.push({ label: 'Camera details', value: 'Device, date and settings' });
      return f;
    }
    case 'png': {
      const { found } = stripPng(new Uint8Array(await file.arrayBuffer()));
      return found.length ? [{ label: 'Embedded details', value: 'Text notes or timestamps' }] : [];
    }
    default:
      return [];
  }
}

export async function cleanFile(file: File): Promise<CompressResult> {
  const kind = cleanKind(file);
  const name = `${stemOf(file.name)}-clean.${extOf(file.name) || 'bin'}`;
  const ok = (blob: Blob, notes: string[] = []): CompressResult => ({ blob, name, missedTarget: false, notes });
  switch (kind) {
    case 'pdf':
      return ok(await cleanPdf(file));
    case 'office':
      return ok(await cleanOffice(file), ['Author and company removed. Comments and tracked changes are not touched.']);
    case 'jpeg': {
      const { out } = stripJpeg(new Uint8Array(await file.arrayBuffer()));
      return ok(new Blob([out as BlobPart], { type: 'image/jpeg' }));
    }
    case 'png': {
      const { out } = stripPng(new Uint8Array(await file.arrayBuffer()));
      return ok(new Blob([out as BlobPart], { type: 'image/png' }));
    }
    case 'other-image': {
      // Saving through the browser drops all hidden data. Lossless PNG keeps the picture as is.
      const dec = await decodeImageFile(file);
      const c = drawScaled(dec.source, dec.width, dec.height, dec.width, dec.height);
      release(dec.source);
      const blob = await encodeCanvas(c, 'image/png');
      release(c);
      return { blob, name: `${stemOf(file.name)}-clean.png`, missedTarget: false, notes: ['Saved as PNG so nothing is lost.'] };
    }
    default:
      throw new FriendlyError('Can’t clean this type of file yet.');
  }
}
