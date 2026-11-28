import { ArrowDown, ArrowUp, Download, Loader2, X } from 'lucide-react';
import { useCallback, useState } from 'react';
import { DONE_TITLES, pick, WORKING_LINES } from '../fun';
import type { PageSize } from '../lib/combine';
import { downloadBlob, formatBytes, kindOf } from '../lib/format';
import { defaultOptions, FriendlyError } from '../lib/types';
import { thumbFor } from './CompressTool';
import { Dropzone } from './Dropzone';
import { FileIcon } from './FileRow';
import { Setting } from './OptionsPanel';
import { Segmented, SizePicker, Switch } from './ui';

interface Entry {
  id: string;
  file: File;
  thumb?: string;
}

let nextId = 0;
const defaultPage: PageSize = /^en-(US|CA)|es-(MX|US)/.test(navigator.language) ? 'letter' : 'a4';

export function CombineTool() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [pageSize, setPageSize] = useState<PageSize>(defaultPage);
  const [target, setTarget] = useState<number | null>(null);
  const [grayscale, setGrayscale] = useState(false);
  const [name, setName] = useState('Combined');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ f: 0, label: '' });
  const [line, setLine] = useState(WORKING_LINES[0]);
  const [doneTitle, setDoneTitle] = useState(DONE_TITLES[0]);
  const [result, setResult] = useState<{ blob: Blob; notes: string[]; missed: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const addFiles = useCallback((files: File[]) => {
    const ok = files.filter((f) => ['image', 'pdf'].includes(kindOf(f)));
    setSkipped(files.filter((f) => !ok.includes(f)).map((f) => f.name));
    setEntries((prev) => [...prev, ...ok.map((file) => ({ id: String(nextId++), file, thumb: thumbFor(file) }))]);
    setResult(null);
  }, []);

  const move = (i: number, d: -1 | 1) => {
    setResult(null);
    setEntries((prev) => {
      const next = [...prev];
      [next[i], next[i + d]] = [next[i + d], next[i]];
      return next;
    });
  };

  async function run() {
    setBusy(true);
    setError(null);
    setResult(null);
    setLine(pick(WORKING_LINES));
    try {
      const { combineToPdf } = await import('../lib/combine');
      const r = await combineToPdf(
        entries.map((e) => e.file),
        pageSize,
        { ...defaultOptions, targetBytes: target, grayscale },
        (f, label) => setProgress({ f, label: label ?? '' }),
      );
      setResult({ blob: new Blob([r.bytes as BlobPart], { type: 'application/pdf' }), notes: r.notes, missed: r.missedTarget });
      setDoneTitle(pick(DONE_TITLES));
    } catch (e) {
      console.error(e);
      setError(e instanceof FriendlyError ? e.message : 'Couldn’t make the PDF. One of the files may be damaged.');
    }
    setBusy(false);
  }

  const fileName = `${(name.trim() || 'Combined').replace(/\.pdf$/i, '')}.pdf`;
  const hasImages = entries.some((e) => kindOf(e.file) === 'image');

  return (
    <div className="card">
      {result && (
        <div className="blast" role="status">
          <div className="grow">
            <div className="blast-title">{result.missed ? 'Almost.' : doneTitle}</div>
            <div className="blast-text">
              {entries.length} files, one PDF, {formatBytes(result.blob.size)}. {!result.missed && <span className="xo">xoxo</span>}
            </div>
            {result.notes.map((n, i) => (
              <div key={i} className={`note${result.missed && i === 0 ? ' warn' : ''}`}>
                {n}
              </div>
            ))}
          </div>
          <button type="button" className="btn btn-ink" onClick={() => downloadBlob(result.blob, fileName)}>
            <Download size={14} /> Download
          </button>
        </div>
      )}

      <div className="block">
        <div className="label">
          Files <span className="hint">Joined top to bottom</span>
        </div>
        {entries.length > 0 && (
          <ul className="files">
            {entries.map((e, i) => (
              <li className="file" key={e.id}>
                <div className="file-icon">
                  <FileIcon file={e.file} thumb={e.thumb} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div className="file-name">{e.file.name}</div>
                  <div className="file-meta">{formatBytes(e.file.size)}</div>
                </div>
                <div className="file-actions">
                  <button type="button" className="icon-btn" disabled={i === 0 || busy} onClick={() => move(i, -1)} aria-label="Move up" title="Move up">
                    <ArrowUp size={15} />
                  </button>
                  <button type="button" className="icon-btn" disabled={i === entries.length - 1 || busy} onClick={() => move(i, 1)} aria-label="Move down" title="Move down">
                    <ArrowDown size={15} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={busy}
                    onClick={() => {
                      if (e.thumb) URL.revokeObjectURL(e.thumb);
                      setResult(null);
                      setEntries((prev) => prev.filter((x) => x.id !== e.id));
                    }}
                    aria-label={`Remove ${e.file.name}`}
                    title="Remove"
                  >
                    <X size={15} />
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
          hint="Photos and PDFs. Many files, one direction."
        />
        {skipped.length > 0 && <div className="note warn">Skipped {skipped.join(', ')}. Only photos and PDFs can be combined.</div>}
      </div>

      <div className="block">
        <div className="label">Max size</div>
        <SizePicker value={target} onChange={setTarget} />
      </div>

      <div className="block">
        <Setting name="File name" inline>
          <input className="input" style={{ width: 240 }} value={name} onChange={(e) => setName(e.target.value)} aria-label="File name" />
          <span className="muted">.pdf</span>
        </Setting>
        {hasImages && (
          <Setting name="Page size" inline>
            <Segmented<PageSize>
              label="Page size"
              value={pageSize}
              onChange={setPageSize}
              options={[
                { value: 'a4', label: 'A4' },
                { value: 'letter', label: 'Letter' },
                { value: 'image', label: 'Same as photo' },
              ]}
            />
          </Setting>
        )}
        <Setting name="Black & white" inline>
          <Switch checked={grayscale} onChange={setGrayscale} label="Black and white" />
          <span className="muted">Looks like a photocopy. Smaller.</span>
        </Setting>
      </div>

      {(busy || error) && (
        <div className="block">
          {busy && (
            <>
              <div className="file-meta">
                <Loader2 size={12} className="spin" /> {progress.label || 'Working'}
              </div>
              <div className="progress">
                <div style={{ width: `${Math.round(progress.f * 100)}%` }} />
              </div>
            </>
          )}
          {error && <div className="note err">{error}</div>}
        </div>
      )}

      <div className="actionbar">
        <button type="button" className="btn btn-ink btn-lg" disabled={busy || entries.length === 0} onClick={run}>
          {busy && <Loader2 size={16} className="spin" />}
          {busy ? 'Combining' : 'Make PDF'}
        </button>
        {busy && <span className="status">{line}</span>}
      </div>
    </div>
  );
}
