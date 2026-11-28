import { Archive, Loader2, RotateCcw, Sparkles } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { pick, WORKING_QUIPS } from '../fun';
import { compressFile } from '../lib/compress';
import { ACCEPT, downloadBlob, formatBytes, kindOf } from '../lib/format';
import { defaultOptions, FriendlyError, type Options } from '../lib/types';
import { Dropzone } from './Dropzone';
import { FileRow, type Item } from './FileRow';
import { OptionsPanel } from './OptionsPanel';
import { SizePicker } from './ui';

let nextId = 0;

export function thumbFor(file: File): string | undefined {
  return kindOf(file) === 'image' && /^image\/(jpeg|png|webp|gif|avif|bmp)$/.test(file.type) ? URL.createObjectURL(file) : undefined;
}

export function CompressTool() {
  const [items, setItems] = useState<Item[]>([]);
  const [opts, setOpts] = useState<Options>(defaultOptions);
  const [busy, setBusy] = useState(false);
  const [quip, setQuip] = useState(WORKING_QUIPS[0]);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const key = JSON.stringify(opts);
  const isStale = (it: Item) => it.status === 'done' && it.resultKey !== key;
  const todo = items.filter((it) => it.status === 'ready' || (it.status === 'error' && it.errorKey !== key) || isStale(it));
  const done = items.filter((it) => it.status === 'done' && !isStale(it) && it.result);

  const addFiles = useCallback((files: File[]) => {
    setItems((prev) => [
      ...prev,
      ...files.map((file) => ({ id: String(nextId++), file, status: 'ready' as const, progress: 0, thumb: thumbFor(file) })),
    ]);
  }, []);

  const update = (id: string, patch: Partial<Item>) =>
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));

  async function run() {
    setBusy(true);
    setQuip(pick(WORKING_QUIPS));
    const snapshot = { ...opts, resize: { ...opts.resize } };
    const runKey = JSON.stringify(snapshot);
    for (const it of todo) {
      if (!itemsRef.current.some((x) => x.id === it.id)) continue; // removed meanwhile
      update(it.id, { status: 'working', progress: 0, label: 'Starting', error: undefined });
      try {
        const result = await compressFile(it.file, snapshot, (progress, label) => update(it.id, { progress, ...(label ? { label } : {}) }));
        update(it.id, { status: 'done', progress: 1, result, resultKey: runKey });
      } catch (e) {
        console.error(e);
        update(it.id, {
          status: 'error',
          errorKey: runKey,
          error: e instanceof FriendlyError ? e.message : 'Something went wrong with this file. It may be damaged or too large for this browser.',
        });
      }
      setQuip(pick(WORKING_QUIPS));
    }
    setBusy(false);
  }

  async function downloadAll() {
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    const used = new Set<string>();
    for (const it of done) {
      let name = it.result!.name;
      for (let n = 2; used.has(name.toLowerCase()); n++) name = it.result!.name.replace(/(\.[^.]+)?$/, ` (${n})$1`);
      used.add(name.toLowerCase());
      zip.file(name, it.result!.blob);
    }
    downloadBlob(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), 'Shreyas-Shrink-files.zip');
  }

  function clear() {
    items.forEach((it) => it.thumb && URL.revokeObjectURL(it.thumb));
    setItems([]);
  }

  const totals = useMemo(() => {
    const before = done.reduce((s, it) => s + it.file.size, 0);
    const after = done.reduce((s, it) => s + it.result!.blob.size, 0);
    return { before, after };
  }, [done]);

  const hasItems = items.length > 0;

  return (
    <div className="card">
      <div className="section">
        <h2 className="step-title">
          <span className="step-num">1</span> Add your files
        </h2>
        <p className="step-sub">Photos, scans, PDFs, and Word, Excel or PowerPoint files. Add as many as you like.</p>
        <div className="step-body">
          {hasItems && (
            <ul className="files" style={{ marginBottom: 12 }}>
              {items.map((it) => (
                <FileRow
                  key={it.id}
                  item={it}
                  stale={isStale(it)}
                  onRemove={() => {
                    if (it.thumb) URL.revokeObjectURL(it.thumb);
                    setItems((prev) => prev.filter((x) => x.id !== it.id));
                  }}
                  onDownload={() => downloadBlob(it.result!.blob, it.result!.name)}
                />
              ))}
            </ul>
          )}
          <Dropzone
            onFiles={addFiles}
            accept={ACCEPT}
            compact={hasItems}
            title="Drop your files here"
            hint="or paste them with Ctrl/⌘ + V · they won’t drag you down"
          />
        </div>
      </div>

      <div className="section">
        <h2 className="step-title">
          <span className="step-num">2</span> How small should each file be?
        </h2>
        <p className="step-sub">Pick the limit from your upload form. We’ll keep the best quality that fits.</p>
        <div className="step-body">
          <SizePicker value={opts.targetBytes} onChange={(targetBytes) => setOpts({ ...opts, targetBytes })} />
        </div>
      </div>

      <OptionsPanel value={opts} onChange={setOpts} />

      <div className="actionbar">
        <button
          type="button"
          className="btn btn-primary btn-lg"
          disabled={busy || todo.length === 0}
          onClick={run}
        >
          {busy ? <Loader2 size={17} className="spin" /> : <Sparkles size={17} />}
          {busy
            ? 'Compressing…'
            : todo.length === 0
              ? hasItems
                ? 'All done'
                : 'Compress'
              : `Compress ${todo.length} file${todo.length === 1 ? '' : 's'}`}
        </button>
        {busy ? (
          <span className="total">{quip}</span>
        ) : done.length > 0 ? (
          <span className="total">
            <span className="spotted">Spotted:</span> {done.length} file{done.length === 1 ? '' : 's'},{' '}
            <strong>{formatBytes(Math.max(0, totals.before - totals.after))}</strong> lighter. <span className="xo">xoxo</span>
          </span>
        ) : null}
        <span className="grow" />
        {done.length > 1 && !busy && (
          <button type="button" className="btn" onClick={downloadAll}>
            <Archive size={15} /> Download all (.zip)
          </button>
        )}
        {hasItems && !busy && (
          <button type="button" className="btn btn-ghost" onClick={clear}>
            <RotateCcw size={15} /> Start over
          </button>
        )}
      </div>
    </div>
  );
}
