import { Archive, Loader2 } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { spill } from '../eggs';
import { DONE_TITLES, pick, WORKING_LINES } from '../fun';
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
  const [line, setLine] = useState(WORKING_LINES[0]);
  const [doneTitle, setDoneTitle] = useState(DONE_TITLES[0]);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const key = JSON.stringify(opts);
  const isStale = (it: Item) => it.status === 'done' && it.resultKey !== key;
  const todo = items.filter((it) => it.status === 'ready' || (it.status === 'error' && it.errorKey !== key) || isStale(it));
  const done = items.filter((it) => it.status === 'done' && !isStale(it) && it.result);
  const saved = done.reduce((s, it) => s + Math.max(0, it.file.size - it.result!.blob.size), 0);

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
    setLine(pick(WORKING_LINES));
    const snapshot = { ...opts, resize: { ...opts.resize } };
    const runKey = JSON.stringify(snapshot);
    let scandal = false;
    for (const it of todo) {
      if (!itemsRef.current.some((x) => x.id === it.id)) continue;
      update(it.id, { status: 'working', progress: 0, label: 'Starting', error: undefined });
      try {
        const result = await compressFile(it.file, snapshot, (progress, label) => update(it.id, { progress, ...(label ? { label } : {}) }));
        update(it.id, { status: 'done', progress: 1, result, resultKey: runKey });
        if (result.blob.size <= it.file.size * 0.1) scandal = true;
      } catch (e) {
        console.error(e);
        update(it.id, {
          status: 'error',
          errorKey: runKey,
          error: e instanceof FriendlyError ? e.message : 'Couldn’t shrink this file. It may be damaged or too big for this browser.',
        });
      }
      setLine(pick(WORKING_LINES));
    }
    setDoneTitle(scandal ? 'Scandalous.' : pick(DONE_TITLES));
    setBusy(false);
    if (scandal) setTimeout(() => spill('scandal'), 600);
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
    downloadBlob(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), 'shrunk-files.zip');
  }

  function clear() {
    items.forEach((it) => it.thumb && URL.revokeObjectURL(it.thumb));
    setItems([]);
  }

  const hasItems = items.length > 0;
  const showBlast = !busy && done.length > 0 && todo.length === 0;

  return (
    <div className="card">
      {showBlast && (
        <div className="blast" role="status">
          <div className="grow">
            <div className="blast-title">{doneTitle}</div>
            <div className="blast-text">
              {done.length} file{done.length === 1 ? '' : 's'}, {formatBytes(saved)} lighter. You know you love it. <span className="xo">xoxo</span>
            </div>
          </div>
          {done.length > 1 && (
            <button type="button" className="btn btn-ink" onClick={downloadAll}>
              <Archive size={14} /> Download all
            </button>
          )}
        </div>
      )}

      <div className="block">
        <div className="label">Files</div>
        {hasItems && (
          <ul className="files">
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
        <Dropzone onFiles={addFiles} accept={ACCEPT} compact={hasItems} hint="Photos, PDFs, Word, Excel, PowerPoint" />
      </div>

      <div className="block">
        <div className="label">
          Max size per file <span className="hint">Use the limit from your upload form</span>
        </div>
        <SizePicker value={opts.targetBytes} onChange={(targetBytes) => setOpts({ ...opts, targetBytes })} />
      </div>

      <OptionsPanel value={opts} onChange={setOpts} />

      <div className="actionbar">
        <button type="button" className="btn btn-ink btn-lg" disabled={busy || todo.length === 0} onClick={run}>
          {busy && <Loader2 size={16} className="spin" />}
          {busy ? 'Shrinking' : todo.length > 1 ? `Shrink ${todo.length} files` : todo.length === 0 && done.length > 0 ? 'Done' : 'Shrink'}
        </button>
        {busy && <span className="status">{line}</span>}
        {!busy && done.length > 0 && todo.length > 0 && <span className="status">Settings changed. Shrink again to update.</span>}
        <span className="grow" />
        {hasItems && !busy && (
          <button type="button" className="btn btn-quiet" onClick={clear}>
            Clear all
          </button>
        )}
      </div>
    </div>
  );
}
