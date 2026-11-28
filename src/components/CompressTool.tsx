import { Archive, Loader2 } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { spill } from '../eggs';
import { DONE_TITLES, pick, WORKING_LINES } from '../fun';
import { compressFile } from '../lib/compress';
import { cropTarget, focusKey, type Focus } from '../lib/crop';
import { ACCEPT, downloadBlob, formatBytes, kindOf } from '../lib/format';
import { defaultOptions, FriendlyError, type Options } from '../lib/types';
import { CropDialog } from './CropDialog';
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
  const [cropId, setCropId] = useState<string | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const crop = cropTarget(opts.resize);
  const canCrop = (it: Item) => !!crop && kindOf(it.file) === 'image';
  // Each photo's crop position counts as one of its settings.
  const keyOf = (it: Item, o: Options = opts) => JSON.stringify(o) + (cropTarget(o.resize) && kindOf(it.file) === 'image' ? focusKey(it.focus) : '');
  const isStale = (it: Item) => it.status === 'done' && it.resultKey !== keyOf(it);
  const todo = items.filter((it) => it.status === 'ready' || (it.status === 'error' && it.errorKey !== keyOf(it)) || isStale(it));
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
    let scandal = false;
    for (const queued of todo) {
      const it = itemsRef.current.find((x) => x.id === queued.id);
      if (!it) continue;
      const runKey = keyOf(it, snapshot);
      update(it.id, { status: 'working', progress: 0, label: 'Starting', error: undefined });
      try {
        const result = await compressFile(it.file, { ...snapshot, focus: it.focus }, (progress, label) => update(it.id, { progress, ...(label ? { label } : {}) }));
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

  function saveCrop(id: string, focus: Focus, all: boolean) {
    setItems((prev) => prev.map((it) => (it.id === id || (all && canCrop(it)) ? { ...it, focus } : it)));
    setCropId(null);
  }

  const hasItems = items.length > 0;
  const cropping = crop && items.find((it) => it.id === cropId);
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
                onCrop={canCrop(it) && !busy ? () => setCropId(it.id) : undefined}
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

      <OptionsPanel
        value={opts}
        onChange={setOpts}
        photos={items.filter(canCrop).map((it) => ({ id: it.id, name: it.file.name, thumb: it.thumb, focus: it.focus }))}
        onCrop={busy ? undefined : setCropId}
      />

      {cropping && (
        <CropDialog
          key={cropping.id}
          file={cropping.file}
          thumb={cropping.thumb}
          size={crop}
          focus={cropping.focus}
          others={items.filter((it) => it.id !== cropping.id && canCrop(it)).length}
          onSave={(f, all) => saveCrop(cropping.id, f, all)}
          onClose={() => setCropId(null)}
        />
      )}

      <div className="actionbar">
        <button type="button" className="btn btn-ink btn-lg" disabled={busy || todo.length === 0} onClick={run}>
          {busy && <Loader2 size={16} className="spin" />}
          {busy ? 'Shrinking' : todo.length > 1 ? `Shrink ${todo.length} files` : todo.length === 0 && done.length > 0 ? 'Done' : 'Shrink'}
        </button>
        {busy && <span className="status">{line}</span>}
        {!busy && done.length > 0 && todo.length > 0 && <span className="status">Changes made. Shrink again to update.</span>}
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
