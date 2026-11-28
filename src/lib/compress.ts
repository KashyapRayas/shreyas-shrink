import { kindOf } from './format';
import { FriendlyError, type CompressResult, type Options, type Progress } from './types';

export async function compressFile(file: File, opts: Options, progress: Progress): Promise<CompressResult> {
  switch (kindOf(file)) {
    case 'image':
      return (await import('./image')).compressImage(file, opts, progress);
    case 'pdf':
      return (await import('./pdf')).compressPdf(file, opts, progress);
    case 'office':
      return (await import('./office')).compressOffice(file, opts, progress);
    case 'legacyOffice':
      throw new FriendlyError('Older .doc / .xls / .ppt files can’t be compressed here. Open it in Word, choose File → Save As → .docx (or PDF), then add that file.');
    default:
      throw new FriendlyError('This kind of file isn’t supported. You can add photos, PDFs, and Word, Excel or PowerPoint files.');
  }
}
