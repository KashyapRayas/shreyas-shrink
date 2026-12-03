import { Archive, Loader2 } from 'lucide-react';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { pick, WORKING_LINES } from '../fun';
import { downloadBlob } from '../lib/format';
import { FriendlyError, type CompressResult, type Progress } from '../lib/types';
import { thumbFor } from './CompressTool';
import type { Item } from './FileRow';

let nextId = 0;

/**
 * Shared flow for tools that take a list of files, process each one and hand back a download:
 * add → (change settings) → run → download one or all. Results go stale when `key` changes.
 */
export function useBatch({
  accept,
  titles,
  key: keyProp,
  all,
  thumbs,
  failure,
}: {
  accept: (f: File) => boolean;
  titles: string[];
  /** Describes every setting that affects the output. When it changes, finished files need redoing. */
  key: string | ((items: Item[]) => string);
  /** Re-run every file each time (needed when files depend on each other, like continuous numbering). */
  all?: boolean;
  thumbs?: boolean;
  failure: string;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState(WORKING_LINES[0]);
  const [title, setTitle] = useState(titles[0]);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const key = typeof keyProp === 'function' ? keyProp(items) : keyProp;

  const isStale = (it: Item) => it.status === 'done' && it.resultKey !== key;
  const todo = items.filter((it) => it.status === 'ready' || (it.status === 'error' && it.errorKey !== key) || isStale(it));
  const done = items.filter((it) => it.status === 'done' && !isStale(it) && it.result);

  const update = useCallback((id: string, patch: Partial<Item>) => setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it))), []);

  const addFiles = useCallback(
    (files: File[]) => {
      const ok = files.filter(accept);
      setSkipped(files.filter((f) => !ok.includes(f)).map((f) => f.name));
      setItems((prev) => [
        ...prev,
        ...ok.map((file) => ({ id: String(nextId++), file, status: 'ready' as const, progress: 0, thumb: thumbs ? thumbFor(file) : undefined })),
      ]);
      return ok.map((f) => f);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const remove = (id: string) =>
    setItems((prev) => {
      const gone = prev.find((x) => x.id === id);
      if (gone?.thumb) URL.revokeObjectURL(gone.thumb);
      return prev.filter((x) => x.id !== id);
    });

  const move = (id: string, d: -1 | 1) =>
    setItems((prev) => {
      const i = prev.findIndex((x) => x.id === id);
      const j = i + d;
      if (i < 0 || j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  async function run(process: (it: Item, progress: Progress) => Promise<CompressResult>) {
    setBusy(true);
    setLine(pick(WORKING_LINES));
    const runKey = key;
    const queue = all ? itemsRef.current : todo;
    for (const queued of queue) {
      const it = itemsRef.current.find((x) => x.id === queued.id);
      if (!it) continue;
      update(it.id, { status: 'working', progress: 0, label: 'Starting', error: undefined });
      try {
        const result = await process(it, (progress, label) => update(it.id, { progress, ...(label ? { label } : {}) }));
        update(it.id, { status: 'done', progress: 1, result, resultKey: runKey });
      } catch (e) {
        console.error(e);
        update(it.id, { status: 'error', error: e instanceof FriendlyError ? e.message : failure, errorKey: runKey });
      }
      setLine(pick(WORKING_LINES));
    }
    setTitle(pick(titles));
    setBusy(false);
  }

  async function downloadAll(zipName: string) {
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    const used = new Set<string>();
    for (const it of done) {
      let name = it.result!.name;
      for (let n = 2; used.has(name.toLowerCase()); n++) name = it.result!.name.replace(/(\.[^.]+)?$/, ` (${n})$1`);
      used.add(name.toLowerCase());
      zip.file(name, it.result!.blob);
    }
    downloadBlob(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), zipName);
  }

  return {
    items,
    setItems,
    skipped,
    busy,
    line,
    title,
    todo,
    done,
    isStale,
    addFiles,
    update,
    remove,
    move,
    run,
    downloadAll,
    clear: () => setItems([]),
    showBlast: !busy && done.length > 0 && todo.length === 0,
  };
}

/** The gold "all done" banner at the top of a card. */
export function Blast({ title, children, onDownloadAll, count }: { title: string; children: ReactNode; onDownloadAll?: () => void; count?: number }) {
  return (
    <div className="blast" role="status">
      <div className="grow">
        <div className="blast-title">{title}</div>
        <div className="blast-text">{children}</div>
      </div>
      {onDownloadAll && (count ?? 0) > 1 && (
        <button type="button" className="btn btn-ink" onClick={onDownloadAll}>
          <Archive size={14} /> Download all
        </button>
      )}
    </div>
  );
}

/** Primary button + status line + Clear all, shared by the batch tools. */
export function RunBar({
  busy,
  disabled,
  label,
  busyLabel,
  line,
  onRun,
  onClear,
  showClear,
}: {
  busy: boolean;
  disabled: boolean;
  label: string;
  busyLabel: string;
  line: string;
  onRun: () => void;
  onClear: () => void;
  showClear: boolean;
}) {
  return (
    <div className="actionbar">
      <button type="button" className="btn btn-ink btn-lg" disabled={busy || disabled} onClick={onRun}>
        {busy && <Loader2 size={16} className="spin" />}
        {busy ? busyLabel : label}
      </button>
      {busy && <span className="status">{line}</span>}
      <span className="grow" />
      {showClear && !busy && (
        <button type="button" className="btn btn-quiet" onClick={onClear}>
          Clear all
        </button>
      )}
    </div>
  );
}
