import { ArrowLeft, ArrowRight, Download, Loader2, RotateCw, Trash2, Undo2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DONE_TITLES, pick, WORKING_LINES } from '../fun';
import { downloadBlob, formatBytes, kindOf, stemOf } from '../lib/format';
import { buildPdf, formatRanges, pageCount, parseRanges, renderThumbs } from '../lib/pages';
import { FriendlyError } from '../lib/types';
import { Dropzone } from './Dropzone';
import { Setting } from './OptionsPanel';
import { Segmented } from './ui';
import { FileIcon } from './FileRow';

interface Page {
  /** unique key for React and reordering */
  uid: number;
  /** 0-based page in the source PDF */
  index: number;
  rotate: number;
  removed: boolean;
}

interface Thumb {
  url: string;
  /** width ÷ height of the page as stored */
  ratio: number;
}

type Output = 'one' | 'each';

const BOX_W = 3;
const BOX_H = 4;

/** Size of the (unrotated) picture inside a 3:4 box so the rotated page still fits, in % of the box. */
function thumbStyle(ratio: number, rotate: number) {
  const odd = rotate % 180 !== 0;
  const vw = odd ? 1 : ratio;
  const vh = odd ? ratio : 1;
  const s = Math.min(BOX_W / vw, BOX_H / vh);
  return {
    width: `${((ratio * s) / BOX_W) * 100}%`,
    height: `${(s / BOX_H) * 100}%`,
    transform: `translate(-50%, -50%) rotate(${rotate}deg)`,
  };
}

export function PagesTool() {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [thumbs, setThumbs] = useState<Record<number, Thumb>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [extra, setExtra] = useState<string[]>([]);
  const [keep, setKeep] = useState('');
  const [keepError, setKeepError] = useState(false);
  const [output, setOutput] = useState<Output>('one');
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState(WORKING_LINES[0]);
  const [doneTitle, setDoneTitle] = useState(DONE_TITLES[0]);
  const [result, setResult] = useState<{ blob: Blob; name: string; count: number } | null>(null);
  const uid = useRef(0);
  const urls = useRef<string[]>([]);
  const token = useRef(0);

  const clearThumbs = () => {
    urls.current.forEach((u) => URL.revokeObjectURL(u));
    urls.current = [];
    setThumbs({});
  };
  useEffect(
    () => () => {
      token.current++;
      urls.current.forEach((u) => URL.revokeObjectURL(u));
    },
    [],
  );

  const addFiles = useCallback(async (files: File[]) => {
    const pdfs = files.filter((f) => kindOf(f) === 'pdf');
    const chosen = pdfs[0];
    setExtra(files.filter((f) => f !== chosen).map((f) => f.name));
    if (!chosen) return;
    const mine = ++token.current;
    setError(null);
    setResult(null);
    setKeep('');
    setLoading(true);
    clearThumbs();
    setFile(chosen);
    setPages([]);
    try {
      const data = new Uint8Array(await chosen.arrayBuffer());
      const n = await pageCount(data);
      if (mine !== token.current) return;
      setBytes(data);
      setPages(Array.from({ length: n }, (_, i) => ({ uid: uid.current++, index: i, rotate: 0, removed: false })));
      await renderThumbs(
        data,
        (i, url, w, h) => {
          if (mine !== token.current) return URL.revokeObjectURL(url);
          urls.current.push(url);
          setThumbs((t) => ({ ...t, [i]: { url, ratio: w / h } }));
        },
        () => mine !== token.current,
      );
    } catch (e) {
      if (mine !== token.current) return;
      console.error(e);
      setFile(null);
      setBytes(null);
      setError(e instanceof FriendlyError ? e.message : 'Couldn’t open this PDF. It may be damaged.');
    }
    if (mine === token.current) setLoading(false);
  }, []);

  function reset() {
    token.current++;
    clearThumbs();
    setFile(null);
    setBytes(null);
    setPages([]);
    setResult(null);
    setError(null);
    setLoading(false);
  }

  const edit = (fn: (p: Page[]) => Page[]) => {
    setResult(null);
    setPages(fn);
  };
  const patch = (u: number, p: Partial<Page>) => edit((all) => all.map((x) => (x.uid === u ? { ...x, ...p } : x)));
  const move = (u: number, d: -1 | 1) =>
    edit((all) => {
      // move among the pages still in; removed ones stay where they are
      const i = all.findIndex((x) => x.uid === u);
      let j = i + d;
      while (j >= 0 && j < all.length && all[j].removed) j += d;
      if (j < 0 || j >= all.length) return all;
      const next = [...all];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const kept = pages.filter((p) => !p.removed);
  const changed = pages.some((p) => p.removed || p.rotate) || pages.some((p, i) => p.index !== i);

  function keepOnly() {
    const idx = parseRanges(keep, pages.length);
    if (!idx) return setKeepError(true);
    setKeepError(false);
    const set = new Set(idx);
    edit((all) => all.map((p) => ({ ...p, removed: !set.has(p.index) })));
  }

  async function run() {
    if (!bytes || !file || kept.length === 0) return;
    setBusy(true);
    setError(null);
    setResult(null);
    setLine(pick(WORKING_LINES));
    try {
      const stem = stemOf(file.name);
      const specs = kept.map((p) => ({ index: p.index, rotate: p.rotate }));
      if (output === 'one' || specs.length === 1) {
        const out = await buildPdf(bytes, specs);
        setResult({ blob: new Blob([out as BlobPart], { type: 'application/pdf' }), name: `${stem}-edited.pdf`, count: 1 });
      } else {
        const { default: JSZip } = await import('jszip');
        const zip = new JSZip();
        for (let i = 0; i < specs.length; i++) {
          const out = await buildPdf(bytes, [specs[i]]);
          zip.file(`${stem}-page-${String(specs[i].index + 1).padStart(String(pages.length).length, '0')}.pdf`, out, { compression: 'STORE' });
        }
        setResult({ blob: await zip.generateAsync({ type: 'blob', compression: 'STORE' }), name: `${stem}-pages.zip`, count: specs.length });
      }
      setDoneTitle(pick(DONE_TITLES));
    } catch (e) {
      console.error(e);
      setError(e instanceof FriendlyError ? e.message : 'Couldn’t save the PDF. It may be damaged.');
    }
    setBusy(false);
  }

  return (
    <div className="card">
      {result && (
        <div className="blast" role="status">
          <div className="grow">
            <div className="blast-title">{doneTitle}</div>
            <div className="blast-text">
              {result.count > 1 ? `${result.count} single-page PDFs in a zip` : `${kept.length} page${kept.length === 1 ? '' : 's'}`}, {formatBytes(result.blob.size)}.{' '}
              <span className="xo">xoxo</span>
            </div>
          </div>
          <button type="button" className="btn btn-ink" onClick={() => downloadBlob(result.blob, result.name)}>
            <Download size={14} /> Download
          </button>
        </div>
      )}

      <div className="block">
        <div className="label">
          PDF <span className="hint">Rotate, remove, reorder or pull out pages. The original isn’t changed.</span>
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
              <div className="file-meta">
                {loading && pages.length === 0 ? (
                  <>
                    <Loader2 size={12} className="spin" /> Opening
                  </>
                ) : (
                  <>
                    {formatBytes(file.size)} · {pages.length} page{pages.length === 1 ? '' : 's'}
                  </>
                )}
              </div>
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

      {pages.length > 0 && (
        <>
          <div className="block">
            <div className="label">
              Pages{' '}
              <span className="hint">
                {kept.length} of {pages.length} in the new PDF
                {changed ? '' : '. Nothing changed yet.'}
              </span>
            </div>
            <ul className="page-grid">
              {pages.map((p) => {
                const t = thumbs[p.index];
                const live = pages.filter((x) => !x.removed);
                const livePos = live.findIndex((x) => x.uid === p.uid);
                return (
                  <li key={p.uid} className={`page-card${p.removed ? ' removed' : ''}`}>
                    <div className="page-thumb">
                      {t ? (
                        <img src={t.url} alt={`Page ${p.index + 1}`} style={thumbStyle(t.ratio, p.rotate)} />
                      ) : (
                        <Loader2 size={16} className="spin page-loading" aria-label="Loading preview" />
                      )}
                      {p.removed && <span className="page-removed-tag">Removed</span>}
                    </div>
                    <div className="page-num">
                      Page {p.index + 1}
                      {p.rotate ? <span className="muted"> · {p.rotate}°</span> : null}
                    </div>
                    <div className="page-actions">
                      {p.removed ? (
                        <button type="button" className="icon-btn" onClick={() => patch(p.uid, { removed: false })} aria-label={`Put page ${p.index + 1} back`} title="Put back">
                          <Undo2 size={15} />
                        </button>
                      ) : (
                        <>
                          <button type="button" className="icon-btn" onClick={() => move(p.uid, -1)} disabled={livePos <= 0} aria-label={`Move page ${p.index + 1} earlier`} title="Move earlier">
                            <ArrowLeft size={15} />
                          </button>
                          <button type="button" className="icon-btn" onClick={() => move(p.uid, 1)} disabled={livePos === live.length - 1} aria-label={`Move page ${p.index + 1} later`} title="Move later">
                            <ArrowRight size={15} />
                          </button>
                          <button type="button" className="icon-btn" onClick={() => patch(p.uid, { rotate: (p.rotate + 90) % 360 })} aria-label={`Rotate page ${p.index + 1}`} title="Rotate">
                            <RotateCw size={15} />
                          </button>
                          <button type="button" className="icon-btn" onClick={() => patch(p.uid, { removed: true })} aria-label={`Remove page ${p.index + 1}`} title="Remove" disabled={kept.length === 1}>
                            <Trash2 size={15} />
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="block">
            <Setting name="Keep only">
              <div className="row">
                <input
                  className="input"
                  style={{ width: 180 }}
                  value={keep}
                  placeholder="1-3, 7, 10-12"
                  aria-label="Pages to keep"
                  aria-invalid={keepError}
                  aria-describedby="keep-help"
                  onChange={(e) => {
                    setKeep(e.target.value);
                    setKeepError(false);
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && keepOnly()}
                />
                <button type="button" className="btn" onClick={keepOnly} disabled={!keep.trim()}>
                  Keep these
                </button>
                {kept.length !== pages.length && (
                  <button type="button" className="btn btn-quiet" onClick={() => edit((all) => all.map((p) => ({ ...p, removed: false })))}>
                    Put all back
                  </button>
                )}
              </div>
              <span id="keep-help" className={`muted${keepError ? ' err-text' : ''}`} role={keepError ? 'alert' : undefined}>
                {keepError ? `Use page numbers between 1 and ${pages.length}, like 1-3, 7.` : kept.length !== pages.length ? `Keeping ${formatRanges(kept.map((p) => p.index))}` : 'Type the pages you want. Everything else is removed.'}
              </span>
            </Setting>
            <Setting name="Save as" inline>
              <Segmented<Output>
                label="Save as"
                value={output}
                onChange={(v) => {
                  setOutput(v);
                  setResult(null);
                }}
                options={[
                  { value: 'one', label: 'One PDF' },
                  { value: 'each', label: 'One file per page' },
                ]}
              />
            </Setting>
          </div>
        </>
      )}

      {busy && (
        <div className="block">
          <div className="file-meta">
            <Loader2 size={12} className="spin" /> Saving
          </div>
        </div>
      )}

      <div className="actionbar">
        <button type="button" className="btn btn-ink btn-lg" disabled={busy || kept.length === 0 || !file || pages.length === 0} onClick={run}>
          {busy && <Loader2 size={16} className="spin" />}
          {busy ? 'Saving' : output === 'each' && kept.length > 1 ? `Save ${kept.length} files` : 'Save PDF'}
        </button>
        {busy && <span className="status">{line}</span>}
      </div>
    </div>
  );
}
