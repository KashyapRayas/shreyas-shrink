export function formatBytes(bytes: number): string {
  // Decimal units (1 MB = 1,000,000 bytes): a file that fits "1 MB" here fits every upload form.
  if (bytes < 1000) return `${bytes} B`;
  const kb = bytes / 1000;
  if (kb < 1000) return `${kb < 10 ? +kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1000;
  return `${mb < 10 ? +mb.toFixed(2) : +mb.toFixed(1)} MB`;
}

export type FileKind = 'image' | 'pdf' | 'office' | 'legacyOffice' | 'unknown';

const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'heic', 'heif', 'avif', 'tif', 'tiff'];
const OFFICE_EXT = ['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp'];
const LEGACY_EXT = ['doc', 'xls', 'ppt'];

export function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i === -1 ? '' : name.slice(i + 1).toLowerCase();
}

export function stemOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i <= 0 ? name : name.slice(0, i);
}

export function kindOf(file: File): FileKind {
  const ext = extOf(file.name);
  if (file.type === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (file.type.startsWith('image/') || IMAGE_EXT.includes(ext)) return 'image';
  if (OFFICE_EXT.includes(ext)) return 'office';
  if (LEGACY_EXT.includes(ext)) return 'legacyOffice';
  return 'unknown';
}

export const ACCEPT =
  '.pdf,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.avif,.tif,.tiff,.docx,.xlsx,.pptx,.odt,.ods,.odp,.doc,.xls,.ppt,image/*,application/pdf';

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Let the browser repaint between heavy steps. Uses a MessageChannel rather than
 * setTimeout, which browsers slow to once a second when the tab is in the background.
 */
export const tick = () =>
  new Promise<void>((r) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => r();
    ch.port2.postMessage(null);
  });
