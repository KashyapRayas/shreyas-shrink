import { ArrowDown, ArrowRight, ArrowUp, Crop, Download, FileSpreadsheet, FileText, Image as ImageIcon, Loader2, Presentation, X } from 'lucide-react';
import { extOf, formatBytes, kindOf } from '../lib/format';
import type { Finding } from '../lib/clean';
import type { CompressResult } from '../lib/types';

export type Status = 'ready' | 'working' | 'done' | 'error';

export interface Item {
  id: string;
  file: File;
  status: Status;
  progress: number;
  label?: string;
  result?: CompressResult;
  /** settings used for `result`, so we know when it needs redoing */
  resultKey?: string;
  error?: string;
  /** settings used when the error happened */
  errorKey?: string;
  thumb?: string;
  /** where this photo is cropped, when an exact size changes its shape */
  focus?: { x: number; y: number };
  /** hidden details found in this file (Clean tool) */
  findings?: Finding[];
}

export function FileIcon({ file, thumb }: { file: File; thumb?: string }) {
  if (thumb) return <img src={thumb} alt="" />;
  const ext = extOf(file.name);
  if (kindOf(file) === 'image') return <ImageIcon size={17} />;
  if (['xlsx', 'xls', 'ods'].includes(ext)) return <FileSpreadsheet size={17} />;
  if (['pptx', 'ppt', 'odp'].includes(ext)) return <Presentation size={17} />;
  return <FileText size={17} />;
}

function Badge({ before, result, unchanged }: { before: number; result: CompressResult; unchanged: boolean }) {
  if (unchanged) return <span className="badge neutral">Already fine</span>;
  if (result.missedTarget) return <span className="badge warn">Over limit</span>;
  const pct = Math.round((1 - result.blob.size / before) * 100);
  return pct > 0 ? <span className="badge good">−{pct}%</span> : <span className="badge neutral">Same size</span>;
}

export function FileRow({
  item,
  stale,
  onRemove,
  onDownload,
  convert,
  outLabel = 'Word file',
  onCrop,
  onMove,
}: {
  item: Item;
  stale: boolean;
  onRemove: () => void;
  onDownload: () => void;
  /** conversion rows show the new file type instead of a size saving */
  convert?: boolean;
  /** what the result is called in conversion rows */
  outLabel?: string;
  /** shown for photos that will be cropped */
  onCrop?: () => void;
  /** when set, the row can be moved up or down (`first` / `last` disable the matching arrow) */
  onMove?: { up: (() => void) | null; down: (() => void) | null };
}) {
  const { file, status, result } = item;
  const unchanged = !!result && result.blob === file;
  const done = status === 'done' && !!result && !stale;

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
          {done && convert ? (
            <>
              <span>{outLabel} ·</span>
              <strong>{formatBytes(result.blob.size)}</strong>
              <span className="badge good">Ready</span>
            </>
          ) : done ? (
            <>
              {!unchanged && (
                <>
                  <span>{formatBytes(file.size)}</span>
                  <ArrowRight size={12} />
                </>
              )}
              <strong>{formatBytes(result.blob.size)}</strong>
              <Badge before={file.size} result={result} unchanged={unchanged} />
            </>
          ) : status === 'working' ? (
            <>
              <Loader2 size={12} className="spin" /> {item.label ?? 'Working'}
            </>
          ) : status === 'error' ? (
            <span className="badge bad">Scandal</span>
          ) : (
            <span>{formatBytes(file.size)}</span>
          )}
        </div>
        {onCrop && status !== 'working' && (
          <button type="button" className="link-btn crop-btn" onClick={onCrop}>
            <Crop size={13} /> {item.focus ? 'Change crop' : 'Adjust crop'}
          </button>
        )}
        {item.findings && status !== 'done' && (
          <div className="found">
            {item.findings.length === 0 ? (
              <span className="found-none">No hidden details found</span>
            ) : (
              item.findings.map((f) => (
                <div key={f.label} className="found-row">
                  <span>{f.label}</span>
                  <span title={f.value}>{f.value}</span>
                </div>
              ))
            )}
          </div>
        )}
        {status === 'working' && (
          <div className="progress" aria-hidden>
            <div style={{ width: `${Math.round(item.progress * 100)}%` }} />
          </div>
        )}
        {status === 'error' && <div className="note err">{item.error}</div>}
        {done &&
          result.notes.map((n, i) => (
            <div key={i} className={`note${result.missedTarget && i === 0 ? ' warn' : ''}`}>
              {n}
            </div>
          ))}
      </div>
      <div className="file-actions split">
        {done && (
          <button type="button" className="btn dl" onClick={onDownload}>
            <Download size={14} /> Download
          </button>
        )}
        {onMove && (
          <span className="mv">
            <button type="button" className="icon-btn" disabled={!onMove.up || status === 'working'} onClick={onMove.up ?? undefined} aria-label={`Move ${file.name} up`} title="Move up">
              <ArrowUp size={15} />
            </button>
            <button type="button" className="icon-btn" disabled={!onMove.down || status === 'working'} onClick={onMove.down ?? undefined} aria-label={`Move ${file.name} down`} title="Move down">
              <ArrowDown size={15} />
            </button>
          </span>
        )}
        <button type="button" className="icon-btn rm" onClick={onRemove} disabled={status === 'working'} aria-label={`Remove ${file.name}`} title="Remove">
          <X size={15} />
        </button>
      </div>
    </li>
  );
}
