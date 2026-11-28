import { AlertCircle, Download, FileSpreadsheet, FileText, Image as ImageIcon, Loader2, Presentation, X, ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { extOf, formatBytes, kindOf } from '../lib/format';
import type { CompressResult } from '../lib/types';

export type Status = 'ready' | 'working' | 'done' | 'error';

export interface Item {
  id: string;
  file: File;
  status: Status;
  progress: number;
  label?: string;
  result?: CompressResult;
  /** settings used for `result` – lets us tell when it needs redoing */
  resultKey?: string;
  error?: string;
  /** settings used when the error happened */
  errorKey?: string;
  thumb?: string;
}

export function FileIcon({ file, thumb }: { file: File; thumb?: string }) {
  if (thumb) return <img src={thumb} alt="" />;
  const kind = kindOf(file);
  const ext = extOf(file.name);
  if (kind === 'image') return <ImageIcon size={18} />;
  if (ext === 'xlsx' || ext === 'xls' || ext === 'ods') return <FileSpreadsheet size={18} />;
  if (ext === 'pptx' || ext === 'ppt' || ext === 'odp') return <Presentation size={18} />;
  return <FileText size={18} />;
}

export function savingBadge(before: number, after: number, missed: boolean, unchanged: boolean) {
  if (unchanged) return <span className="badge neutral">Unchanged</span>;
  const pct = Math.round((1 - after / before) * 100);
  if (missed) return <span className="badge warn">Still over limit</span>;
  if (pct <= 0) return <span className="badge neutral">Same size</span>;
  return <span className="badge good">−{pct}%</span>;
}

export function FileRow({
  item,
  stale,
  onRemove,
  onDownload,
  extraActions,
}: {
  item: Item;
  stale: boolean;
  onRemove: () => void;
  onDownload: () => void;
  extraActions?: ReactNode;
}) {
  const { file, status, result } = item;
  const unchanged = !!result && result.blob === file;
  const showResult = status === 'done' && result && !stale;

  return (
    <li className="file">
      <div className="file-icon">
        <FileIcon file={file} thumb={item.thumb} />
      </div>
      <div style={{ minWidth: 0 }}>
        <div className="file-name" title={file.name}>
          {file.name}
        </div>
        <div className="file-meta">
          {showResult ? (
            <>
              <span>{formatBytes(file.size)}</span>
              <ArrowRight size={13} className="arrow" />
              <strong style={{ color: 'var(--text)' }}>{formatBytes(result.blob.size)}</strong>
              {savingBadge(file.size, result.blob.size, result.missedTarget, unchanged)}
              {result.width && result.height ? <span className="unit">· {result.width}×{result.height}px</span> : null}
            </>
          ) : status === 'working' ? (
            <>
              <Loader2 size={13} className="spin" />
              <span>{item.label ?? 'Working'}…</span>
            </>
          ) : status === 'error' ? (
            <span style={{ color: 'var(--red)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <AlertCircle size={13} /> Couldn’t compress
            </span>
          ) : (
            <span>{formatBytes(file.size)}{stale && status === 'done' ? ' · settings changed — compress again' : ''}</span>
          )}
        </div>
        {status === 'working' && (
          <div className="progress" aria-hidden>
            <div style={{ width: `${Math.round(item.progress * 100)}%` }} />
          </div>
        )}
        {status === 'error' && <div className="note err">{item.error}</div>}
        {showResult && !result.missedTarget && !unchanged && result.blob.size < file.size && (
          <div className="note">
            <span className="spotted">Spotted:</span> {formatBytes(file.size - result.blob.size)} lighter.
          </div>
        )}
        {showResult &&
          result.notes.map((n, i) => (
            <div key={i} className={`note${result.missedTarget && i === 0 ? ' warn' : ''}`}>
              {n}
            </div>
          ))}
      </div>
      <div className="file-actions">
        {extraActions}
        {showResult && (
          <button type="button" className="btn" onClick={onDownload}>
            <Download size={15} /> Download
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          onClick={onRemove}
          disabled={status === 'working'}
          aria-label={`Remove ${file.name}`}
          title="Remove"
        >
          <X size={16} />
        </button>
      </div>
    </li>
  );
}
