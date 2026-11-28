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
      throw new FriendlyError('Old .doc, .xls or .ppt format. In Word, use File › Save As › .docx or PDF, then add it again.');
    default:
      throw new FriendlyError('Can’t shrink this type of file. Try photos, PDFs, or Word, Excel and PowerPoint files.');
  }
}
