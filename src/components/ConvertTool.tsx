import { Archive, Loader2 } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { pick, WORKING_LINES } from '../fun';
import { downloadBlob, kindOf } from '../lib/format';
import { FriendlyError } from '../lib/types';
import { Dropzone } from './Dropzone';
import { FileRow, type Item } from './FileRow';

let nextId = 0;
const TITLES = ['Spotted.', 'A whole new look.', 'Reinvented. Very Serena.', 'Now that’s a story.'];

export function ConvertTool() {
  const [items, setItems] = useState<Item[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState(WORKING_LINES[0]);
  const [title, setTitle] = useState(TITLES[0]);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const todo = items.filter((it) => it.status === 'ready');
  const done = items.filter((it) => it.status === 'done' && it.result);

  const addFiles = useCallback((files: File[]) => {
    const pdfs = files.filter((f) => kindOf(f) === 'pdf');
    setSkipped(files.filter((f) => !pdfs.includes(f)).map((f) => f.name));
    setItems((prev) => [...prev, ...pdfs.map((file) => ({ id: String(nextId++), file, status: 'ready' as const, progress: 0 }))]);
  }, []);

  const update = (id: string, patch: Partial<Item>) => setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));

  async function run() {
    setBusy(true);
    setLine(pick(WORKING_LINES));
    const { pdfToWord } = await import('../lib/pdf2word');
    for (const it of todo) {
      if (!itemsRef.current.some((x) => x.id === it.id)) continue;
      update(it.id, { status: 'working', progress: 0, label: 'Starting' });
      try {
        const result = await pdfToWord(it.file, (progress, label) => update(it.id, { progress, ...(label ? { label } : {}) }));
        update(it.id, { status: 'done', progress: 1, result });
      } catch (e) {
        console.error(e);
        update(it.id, {
          status: 'error',
          error: e instanceof FriendlyError ? e.message : 'Couldn’t convert this PDF. It may be damaged.',
        });
      }
      setLine(pick(WORKING_LINES));
    }
    setTitle(pick(TITLES));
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
    downloadBlob(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), 'word-files.zip');
  }

  const hasItems = items.length > 0;
  const showBlast = !busy && done.length > 0 && todo.length === 0;

  return (
    <div className="card">
      {showBlast && (
        <div className="blast" role="status">
          <div className="grow">
            <div className="blast-title">{title}</div>
            <div className="blast-text">
              {done.length} PDF{done.length === 1 ? '' : 's'} turned into Word. <span className="xo">xoxo</span>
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
        <div className="label">
          PDFs <span className="hint">Each one becomes an editable Word file (.docx)</span>
        </div>
        {hasItems && (
          <ul className="files">
            {items.map((it) => (
              <FileRow
                key={it.id}
                item={it}
                stale={false}
                convert
                onRemove={() => setItems((prev) => prev.filter((x) => x.id !== it.id))}
                onDownload={() => downloadBlob(it.result!.blob, it.result!.name)}
              />
            ))}
          </ul>
        )}
        <Dropzone onFiles={addFiles} accept=".pdf,application/pdf" compact={hasItems} hint="PDF files only" />
        {skipped.length > 0 && <div className="note warn">Skipped {skipped.join(', ')}. Only PDFs can be converted.</div>}
      </div>

      <div className="block">
        <div className="label">Good to know</div>
        <ul className="convert-notes">
          <li>Text, headings, bold and italics come across, ready to edit.</li>
          <li>Logos and signature images are copied as pictures.</li>
          <li>Scanned PDFs come across as pictures, so their text can’t be edited.</li>
          <li>Tables and columns may need a little tidying in Word.</li>
        </ul>
      </div>

      <div className="actionbar">
        <button type="button" className="btn btn-ink btn-lg" disabled={busy || todo.length === 0} onClick={run}>
          {busy && <Loader2 size={16} className="spin" />}
          {busy ? 'Converting' : todo.length > 1 ? `Convert ${todo.length} PDFs` : todo.length === 0 && done.length > 0 ? 'Done' : 'Convert to Word'}
        </button>
        {busy && <span className="status">{line}</span>}
        <span className="grow" />
        {hasItems && !busy && (
          <button type="button" className="btn btn-quiet" onClick={() => setItems([])}>
            Clear all
          </button>
        )}
      </div>
    </div>
  );
}
