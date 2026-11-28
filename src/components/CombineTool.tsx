import { ArrowDown, ArrowRight, ArrowUp, Download, FileStack, Loader2, X } from 'lucide-react';
import { useCallback, useState } from 'react';
import { pick, WORKING_QUIPS } from '../fun';
import type { PageSize } from '../lib/combine';
import { downloadBlob, formatBytes, kindOf } from '../lib/format';
import { defaultOptions, FriendlyError } from '../lib/types';
import { Dropzone } from './Dropzone';
import { FileIcon } from './FileRow';
import { thumbFor } from './CompressTool';
import { Segmented, SizePicker } from './ui';

interface Entry {
  id: string;
  file: File;
  thumb?: string;
}

let nextId = 0;
const defaultPage: PageSize = /^en-(US|CA)|es-(MX|US)/.test(navigator.language) ? 'letter' : 'a4';

export function CombineTool() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [rejected, setRejected] = useState<string[]>([]);
  const [pageSize, setPageSize] = useState<PageSize>(defaultPage);
  const [target, setTarget] = useState<number | null>(null);
  const [grayscale, setGrayscale] = useState(false);
  const [name, setName] = useState('Combined');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ f: 0, label: '' });
  const [quip, setQuip] = useState(WORKING_QUIPS[0]);
  const [result, setResult] = useState<{ blob: Blob; notes: string[]; missed: boolean; before: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const addFiles = useCallback((files: File[]) => {
    const ok = files.filter((f) => ['image', 'pdf'].includes(kindOf(f)));
    setRejected(files.filter((f) => !ok.includes(f)).map((f) => f.name));
    setEntries((prev) => [...prev, ...ok.map((file) => ({ id: String(nextId++), file, thumb: thumbFor(file) }))]);
    setResult(null);
  }, []);

  const move = (i: number, d: -1 | 1) =>
    setEntries((prev) => {
      const next = [...prev];
      [next[i], next[i + d]] = [next[i + d], next[i]];
      return next;
    });

  async function run() {
    setBusy(true);
    setError(null);
    setResult(null);
    setQuip(pick(WORKING_QUIPS));
    try {
      const { combineToPdf } = await import('../lib/combine');
      const files = entries.map((e) => e.file);
      const r = await combineToPdf(files, pageSize, { ...defaultOptions, targetBytes: target, grayscale }, (f, label) =>
        setProgress({ f, label: label ?? '' }),
      );
      setResult({
        blob: new Blob([r.bytes as BlobPart], { type: 'application/pdf' }),
        notes: r.notes,
        missed: r.missedTarget,
        before: files.reduce((s, f) => s + f.size, 0),
      });
    } catch (e) {
      console.error(e);
      setError(e instanceof FriendlyError ? e.message : 'Something went wrong while creating the PDF.');
    }
    setBusy(false);
  }

  const fileName = `${(name.trim() || 'Combined').replace(/\.pdf$/i, '')}.pdf`;
  const hasImages = entries.some((e) => kindOf(e.file) === 'image');

  return (
    <div className="card">
      <div className="section">
        <h2 className="step-title">
          <span className="step-num">1</span> Add pictures and PDFs
        </h2>
        <p className="step-sub">They’ll be joined in this order — use the arrows to rearrange. Many files, one direction.</p>
        <div className="step-body">
          {entries.length > 0 && (
            <ul className="files" style={{ marginBottom: 12 }}>
              {entries.map((e, i) => (
                <li className="file" key={e.id}>
                  <div className="file-icon">
                    <FileIcon file={e.file} thumb={e.thumb} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div className="file-name">{e.file.name}</div>
                    <div className="file-meta">
                      {i + 1}. {kindOf(e.file) === 'pdf' ? 'PDF' : 'Picture'} · {formatBytes(e.file.size)}
                    </div>
                  </div>
                  <div className="file-actions">
                    <button type="button" className="icon-btn" disabled={i === 0 || busy} onClick={() => move(i, -1)} aria-label="Move up" title="Move up">
                      <ArrowUp size={16} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      disabled={i === entries.length - 1 || busy}
                      onClick={() => move(i, 1)}
                      aria-label="Move down"
                      title="Move down"
                    >
                      <ArrowDown size={16} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      disabled={busy}
                      onClick={() => {
                        if (e.thumb) URL.revokeObjectURL(e.thumb);
                        setEntries((prev) => prev.filter((x) => x.id !== e.id));
                      }}
                      aria-label={`Remove ${e.file.name}`}
                      title="Remove"
                    >
                      <X size={16} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Dropzone
            onFiles={addFiles}
            accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.avif,image/*,application/pdf"
            compact={entries.length > 0}
            title="Drop pictures or PDFs here"
            hint="Phone photos of documents, scans, signed pages…"
          />
          {rejected.length > 0 && (
            <div className="note warn" style={{ marginTop: 8 }}>
              Skipped {rejected.join(', ')} — only pictures and PDFs can be combined. (Word files: save as PDF first.)
            </div>
          )}
        </div>
      </div>

      <div className="section">
        <h2 className="step-title">
          <span className="step-num">2</span> Settings
        </h2>
        <div className="step-body" style={{ display: 'grid', gap: 18, marginTop: 12 }}>
          <div>
            <div className="opt-label">File name</div>
            <div className="row">
              <input className="input" style={{ width: 280 }} value={name} onChange={(e) => setName(e.target.value)} aria-label="File name" />
              <span className="unit">.pdf</span>
            </div>
          </div>
          {hasImages && (
            <div>
              <div className="opt-label">Page size for pictures</div>
              <Segmented<PageSize>
                label="Page size"
                value={pageSize}
                onChange={setPageSize}
                options={[
                  { value: 'a4', label: 'A4' },
                  { value: 'letter', label: 'US Letter' },
                  { value: 'image', label: 'Same as picture' },
                ]}
              />
            </div>
          )}
          <div>
            <div className="opt-label">Maximum size of the PDF</div>
            <SizePicker value={target} onChange={setTarget} />
          </div>
          <label className="check">
            <input type="checkbox" checked={grayscale} onChange={(e) => setGrayscale(e.target.checked)} />
            Black &amp; white <span className="unit">— smaller, and looks like a photocopy</span>
          </label>
        </div>
      </div>

      {(result || error || busy) && (
        <div className="section">
          {busy && (
            <div>
              <div className="file-meta">
                <Loader2 size={13} className="spin" /> {progress.label || 'Working'}…
              </div>
              <div className="progress">
                <div style={{ width: `${Math.round(progress.f * 100)}%` }} />
              </div>
            </div>
          )}
          {error && <div className="note err">{error}</div>}
          {result && (
            <ul className="files">
              <li className="file">
                <div className="file-icon">
                  <FileStack size={18} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div className="file-name">{fileName}</div>
                  <div className="file-meta">
                    {entries.length} files <ArrowRight size={13} className="arrow" /> <strong style={{ color: 'var(--text)' }}>{formatBytes(result.blob.size)}</strong>
                    {result.missed ? <span className="badge warn">Still over limit</span> : <span className="badge good">Ready</span>}
                  </div>
                  {!result.missed && (
                    <div className="note">
                      <span className="spotted">Spotted:</span> {entries.length} files, one PDF. <span className="xo">xoxo</span>
                    </div>
                  )}
                  {result.notes.map((n, i) => (
                    <div key={i} className={`note${result.missed && i === 0 ? ' warn' : ''}`}>
                      {n}
                    </div>
                  ))}
                </div>
                <div className="file-actions">
                  <button type="button" className="btn" onClick={() => downloadBlob(result.blob, fileName)}>
                    <Download size={15} /> Download
                  </button>
                </div>
              </li>
            </ul>
          )}
        </div>
      )}

      <div className="actionbar">
        <button type="button" className="btn btn-primary btn-lg" disabled={busy || entries.length === 0} onClick={run}>
          {busy ? <Loader2 size={17} className="spin" /> : <FileStack size={17} />}
          {busy ? 'Creating PDF…' : result ? 'Create PDF again' : 'Create PDF'}
        </button>
        {busy && <span className="total">{quip}</span>}
      </div>
    </div>
  );
}
