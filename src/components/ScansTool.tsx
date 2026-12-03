import { useState } from 'react';
import { downloadBlob, kindOf } from '../lib/format';
import { closeOcr, ocrPdf } from '../lib/ocr';
import { Dropzone } from './Dropzone';
import { FileRow } from './FileRow';
import { Setting } from './OptionsPanel';
import { Segmented } from './ui';
import { Blast, RunBar, useBatch } from './batch';

type Out = 'pdf' | 'text';
const TITLES = ['Read between the lines.', 'Every word, found.', 'Nothing gets past you.', 'Spotted.'];

export function ScansTool() {
  const [out, setOut] = useState<Out>('pdf');
  const b = useBatch({
    accept: (f) => kindOf(f) === 'pdf',
    titles: TITLES,
    key: out,
    failure: 'Couldn’t read this PDF. It may be damaged.',
  });
  const hasItems = b.items.length > 0;
  const pdf = out === 'pdf';

  async function run() {
    const mode = out;
    try {
      await b.run((it, progress) => ocrPdf(it.file, mode, progress));
    } finally {
      await closeOcr();
    }
  }

  return (
    <div className="card">
      {b.showBlast && (
        <Blast title={b.title} count={b.done.length} onDownloadAll={() => b.downloadAll(pdf ? 'searchable-pdfs.zip' : 'text-files.zip')}>
          {b.done.length} scan{b.done.length === 1 ? '' : 's'} read. <span className="xo">xoxo</span>
        </Blast>
      )}

      <div className="block">
        <Setting name="Get" inline>
          <Segmented<Out>
            label="Get"
            value={out}
            onChange={setOut}
            options={[
              { value: 'pdf', label: 'Searchable PDF' },
              { value: 'text', label: 'Text file' },
            ]}
          />
        </Setting>
      </div>

      <div className="block">
        <div className="label">
          Scanned PDFs{' '}
          <span className="hint">
            {pdf ? 'Looks the same, but you can search it and copy text from it.' : 'Pulls out the words as a plain .txt file.'}
          </span>
        </div>
        {hasItems && (
          <ul className="files">
            {b.items.map((it) => (
              <FileRow
                key={it.id}
                item={it}
                stale={b.isStale(it)}
                convert
                outLabel={pdf ? 'Searchable PDF' : 'Text file'}
                onRemove={() => b.remove(it.id)}
                onDownload={() => downloadBlob(it.result!.blob, it.result!.name)}
              />
            ))}
          </ul>
        )}
        <Dropzone onFiles={b.addFiles} accept=".pdf,application/pdf" compact={hasItems} hint="PDF files only" />
        {b.skipped.length > 0 && <div className="note warn">Skipped {b.skipped.join(', ')}. Only PDFs can be read.</div>}
      </div>

      <div className="block">
        <div className="label">Good to know</div>
        <ul className="convert-notes">
          <li>English only for now. Reading takes a few seconds a page.</li>
          <li>Pages that already have text are left alone.</li>
          <li>Check names, dates and numbers. Scans can be misread, especially faint or crooked ones.</li>
          <li>Searchable scans can then be searched by name in Redact.</li>
        </ul>
      </div>

      <RunBar
        busy={b.busy}
        disabled={b.todo.length === 0}
        label={b.todo.length > 1 ? `Read ${b.todo.length} PDFs` : b.todo.length === 0 && b.done.length > 0 ? 'Done' : 'Read scan'}
        busyLabel="Reading"
        line={b.line}
        onRun={run}
        onClear={b.clear}
        showClear={hasItems}
      />
    </div>
  );
}
