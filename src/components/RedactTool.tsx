import { Download, Loader2, Search, Undo2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DONE_TITLES, pick, WORKING_LINES } from '../fun';
import { downloadBlob, formatBytes, kindOf, stemOf } from '../lib/format';
import { findText, redactPdf, type Box, type PageBoxes } from '../lib/redact';
import { FriendlyError } from '../lib/types';
import { Dropzone } from './Dropzone';
import { FileIcon } from './FileRow';
import { PageViewer } from './PageViewer';
import { Setting } from './OptionsPanel';

const MIN = 0.006;
const clamp = (n: number) => Math.min(1, Math.max(0, n));

export function RedactTool() {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [extra, setExtra] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [boxes, setBoxes] = useState<PageBoxes>({});
  const [history, setHistory] = useState<{ page: number }[]>([]);
  const [terms, setTerms] = useState('');
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ f: 0, label: '' });
  const [line, setLine] = useState(WORKING_LINES[0]);
  const [doneTitle, setDoneTitle] = useState(DONE_TITLES[0]);
  const [result, setResult] = useState<{ blob: Blob; name: string; pages: number } | null>(null);
  const [draft, setDraft] = useState<Box | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);

  const total = Object.values(boxes).reduce((s, l) => s + l.length, 0);
  const pagesHit = Object.keys(boxes).filter((k) => boxes[+k].length).length;

  const addFiles = useCallback(async (files: File[]) => {
    const chosen = files.find((f) => kindOf(f) === 'pdf');
    setExtra(files.filter((f) => f !== chosen).map((f) => f.name));
    if (!chosen) return;
    setError(null);
    setResult(null);
    setBoxes({});
    setHistory([]);
    setFound(null);
    setPage(0);
    setFile(chosen);
    setBytes(new Uint8Array(await chosen.arrayBuffer()));
  }, []);

  function reset() {
    setFile(null);
    setBytes(null);
    setBoxes({});
    setHistory([]);
    setResult(null);
    setFound(null);
    setError(null);
  }

  const change = (fn: (b: PageBoxes) => PageBoxes) => {
    setResult(null);
    setBoxes(fn);
  };

  function add(p: number, b: Box) {
    change((all) => ({ ...all, [p]: [...(all[p] ?? []), b] }));
    setHistory((h) => [...h, { page: p }]);
  }
  function removeAt(p: number, i: number) {
    change((all) => ({ ...all, [p]: (all[p] ?? []).filter((_, k) => k !== i) }));
  }
  function undo() {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    setPage(last.page);
    change((all) => ({ ...all, [last.page]: (all[last.page] ?? []).slice(0, -1) }));
  }

  // Ctrl/Cmd + Z takes back the last box (but leaves text fields alone)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const point = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
  };
  const rectOf = (a: { x: number; y: number }, b: { x: number; y: number }): Box => ({
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  });

  async function search() {
    if (!bytes) return;
    const list = terms.split(/[,\n;]+/).map((t) => t.trim()).filter(Boolean);
    if (!list.length) return;
    setSearching(true);
    setFound(null);
    try {
      const r = await findText(bytes, list);
      if (r.matches === 0) {
        setFound(
          r.pagesWithText === 0
            ? 'No text to search in this PDF. It looks scanned. Draw boxes by hand, or run it through Scans first.'
            : `No matches for ${list.map((t) => `“${t}”`).join(', ')}. Check the spelling, or draw a box by hand.`,
        );
      } else {
        setResult(null);
        setBoxes((all) => {
          const next = { ...all };
          for (const [k, v] of Object.entries(r.boxes)) next[+k] = [...(next[+k] ?? []), ...v];
          return next;
        });
        setHistory([]);
        const first = Math.min(...Object.keys(r.boxes).map(Number));
        setPage(first);
        setFound(`Marked ${r.matches} place${r.matches === 1 ? '' : 's'} on ${Object.keys(r.boxes).length} page${Object.keys(r.boxes).length === 1 ? '' : 's'}. Look through them before saving.`);
      }
    } catch (e) {
      setFound(e instanceof FriendlyError ? e.message : 'Couldn’t search this PDF.');
    }
    setSearching(false);
  }

  async function run() {
    if (!bytes || !file || total === 0) return;
    setBusy(true);
    setError(null);
    setResult(null);
    setLine(pick(WORKING_LINES));
    try {
      const out = await redactPdf(bytes, boxes, (f, label) => setProgress({ f, label: label ?? '' }));
      setResult({ blob: new Blob([out as BlobPart], { type: 'application/pdf' }), name: `${stemOf(file.name)}-redacted.pdf`, pages: pagesHit });
      setDoneTitle(pick(DONE_TITLES));
    } catch (e) {
      console.error(e);
      setError(e instanceof FriendlyError ? e.message : 'Couldn’t redact this PDF. It may be damaged.');
    }
    setBusy(false);
  }

  const here = boxes[page] ?? [];

  return (
    <div className="card">
      {result && (
        <div className="blast" role="status">
          <div className="grow">
            <div className="blast-title">{doneTitle}</div>
            <div className="blast-text">
              {total} area{total === 1 ? '' : 's'} blacked out on {result.pages} page{result.pages === 1 ? '' : 's'}, {formatBytes(result.blob.size)}. The covered text is gone from the file. <span className="xo">xoxo</span>
            </div>
          </div>
          <button type="button" className="btn btn-ink" onClick={() => downloadBlob(result.blob, result.name)}>
            <Download size={14} /> Download
          </button>
        </div>
      )}

      <div className="block">
        <div className="label">
          PDF <span className="hint">Black out names, numbers or anything private. The original isn’t changed.</span>
        </div>
        {file ? (
          <div className="file pages-file">
            <div className="file-icon">
              <FileIcon file={file} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="file-name" title={file.name}>
                {file.name}
              </div>
              <div className="file-meta">{formatBytes(file.size)}</div>
            </div>
            <button type="button" className="icon-btn" onClick={reset} disabled={busy} aria-label={`Remove ${file.name}`} title="Remove">
              <X size={15} />
            </button>
          </div>
        ) : (
          <Dropzone onFiles={addFiles} accept=".pdf,application/pdf" hint="One PDF at a time" />
        )}
        {extra.length > 0 && <div className="note warn">Skipped {extra.join(', ')}. This tool works on one PDF at a time.</div>}
        {error && (
          <div className="note err" role="alert">
            {error}
          </div>
        )}
      </div>

      {file && bytes && (
        <>
          <div className="block">
            <div className="label">
              Find and black out <span className="hint">Type names or numbers, separated by commas. Every match is marked.</span>
            </div>
            <div className="row">
              <input
                className="input"
                style={{ width: 280, maxWidth: '100%' }}
                value={terms}
                placeholder="Jane Smith, 555-0142"
                aria-label="Words to black out"
                onChange={(e) => setTerms(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && search()}
              />
              <button type="button" className="btn" onClick={search} disabled={!terms.trim() || searching}>
                {searching ? <Loader2 size={14} className="spin" /> : <Search size={14} />} Mark all
              </button>
            </div>
            {found && (
              <div className="note" role="status" style={{ marginTop: 10 }}>
                {found}
              </div>
            )}
          </div>

          <div className="block">
            <div className="label">
              Pages <span className="hint">Drag on the page to draw a box. Tap a box’s × to remove it.</span>
            </div>
            <PageViewer bytes={bytes} page={page} onPage={setPage}>
              {() => (
                <div
                  className="redact-layer"
                  onPointerDown={(e) => {
                    if ((e.target as HTMLElement).closest('.redact-box')) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    start.current = point(e);
                    setDraft({ ...start.current, w: 0, h: 0 });
                  }}
                  onPointerMove={(e) => start.current && setDraft(rectOf(start.current, point(e)))}
                  onPointerUp={(e) => {
                    if (!start.current) return;
                    const r = rectOf(start.current, point(e));
                    start.current = null;
                    setDraft(null);
                    if (r.w > MIN && r.h > MIN) add(page, r);
                  }}
                  onPointerCancel={() => {
                    start.current = null;
                    setDraft(null);
                  }}
                >
                  {here.map((b, i) => (
                    <div key={i} className="redact-box" style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}>
                      <button type="button" className="redact-x" onClick={() => removeAt(page, i)} aria-label={`Remove box ${i + 1} on page ${page + 1}`} title="Remove box">
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                  {draft && <div className="redact-box draft" style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%`, width: `${draft.w * 100}%`, height: `${draft.h * 100}%` }} />}
                </div>
              )}
            </PageViewer>
            <div className="row" style={{ marginTop: 14 }}>
              <button type="button" className="btn" onClick={undo} disabled={history.length === 0}>
                <Undo2 size={14} /> Undo last box
              </button>
              {total > 0 && (
                <button
                  type="button"
                  className="btn btn-quiet"
                  onClick={() => {
                    change(() => ({}));
                    setHistory([]);
                    setFound(null);
                  }}
                >
                  Clear all boxes
                </button>
              )}
            </div>
          </div>

          <div className="block">
            <Setting name="To be blacked out" inline>
              <span className="redact-count">{total === 0 ? 'Nothing yet' : `${total} area${total === 1 ? '' : 's'} on ${pagesHit} page${pagesHit === 1 ? '' : 's'}`}</span>
            </Setting>
            <div className="note" style={{ marginTop: 0 }}>
              Pages with black boxes are saved as pictures, so the covered text is truly removed and can’t be copied out. Those pages can’t be searched afterwards. Bookmarks and attachments are left out of the new file.
            </div>
          </div>
        </>
      )}

      {busy && (
        <div className="block">
          <div className="file-meta">
            <Loader2 size={12} className="spin" /> {progress.label || 'Working'}
          </div>
          <div className="progress">
            <div style={{ width: `${Math.round(progress.f * 100)}%` }} />
          </div>
        </div>
      )}

      <div className="actionbar">
        <button type="button" className="btn btn-ink btn-lg" disabled={busy || total === 0} onClick={run}>
          {busy && <Loader2 size={16} className="spin" />}
          {busy ? 'Redacting' : 'Black out and save'}
        </button>
        {busy && <span className="status">{line}</span>}
      </div>
    </div>
  );
}
