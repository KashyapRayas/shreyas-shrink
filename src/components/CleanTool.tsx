import { useEffect, useRef } from 'react';
import { cleanKind, cleanFile, scanFile } from '../lib/clean';
import { ACCEPT, downloadBlob } from '../lib/format';
import { Dropzone } from './Dropzone';
import { FileRow } from './FileRow';
import { Blast, RunBar, useBatch } from './batch';

const TITLES = ['Nothing to see here.', 'Spotless.', 'No trace left.', 'Discreet. Very Blair.'];

export function CleanTool() {
  const b = useBatch({
    accept: (f) => cleanKind(f) !== 'unsupported',
    titles: TITLES,
    key: 'clean',
    thumbs: true,
    failure: 'Couldn’t clean this file. It may be damaged.',
  });

  // Show what's hiding in each file as soon as it's added, so she can see why it matters.
  const scanned = useRef(new Set<string>());
  useEffect(() => {
    for (const it of b.items) {
      if (scanned.current.has(it.id)) continue;
      scanned.current.add(it.id);
      scanFile(it.file)
        .then((findings) => b.update(it.id, { findings }))
        .catch(() => b.update(it.id, { findings: [] }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [b.items.length]);

  const hasItems = b.items.length > 0;

  async function run() {
    await b.run((it) => cleanFile(it.file));
  }

  return (
    <div className="card">
      {b.showBlast && (
        <Blast title={b.title} count={b.done.length} onDownloadAll={() => b.downloadAll('clean-files.zip')}>
          {b.done.length} file{b.done.length === 1 ? '' : 's'} cleaned. Safe to send. <span className="xo">xoxo</span>
        </Blast>
      )}

      <div className="block">
        <div className="label">
          Files <span className="hint">Removes author, company, software and photo locations. What you see on the page stays the same.</span>
        </div>
        {hasItems && (
          <ul className="files">
            {b.items.map((it) => (
              <FileRow
                key={it.id}
                item={it}
                stale={false}
                convert
                outLabel="Cleaned"
                onRemove={() => b.remove(it.id)}
                onDownload={() => downloadBlob(it.result!.blob, it.result!.name)}
              />
            ))}
          </ul>
        )}
        <Dropzone onFiles={b.addFiles} accept={ACCEPT} compact={hasItems} hint="PDF, Word, Excel, PowerPoint and photos" />
        {b.skipped.length > 0 && <div className="note warn">Skipped {b.skipped.join(', ')}. Can’t clean this type of file.</div>}
      </div>

      <div className="block">
        <div className="label">Good to know</div>
        <ul className="convert-notes">
          <li>Your original files aren’t changed. You get new copies ending in “-clean”.</li>
          <li>Word comments and tracked changes stay. Resolve them in Word before sending.</li>
          <li>Text a person can see on the page, like a name in a letterhead, is not removed.</li>
        </ul>
      </div>

      <RunBar
        busy={b.busy}
        disabled={b.todo.length === 0}
        label={b.todo.length > 1 ? `Clean ${b.todo.length} files` : b.todo.length === 0 && b.done.length > 0 ? 'Done' : 'Clean file'}
        busyLabel="Cleaning"
        line={b.line}
        onRun={run}
        onClear={b.clear}
        showClear={hasItems}
      />
    </div>
  );
}
