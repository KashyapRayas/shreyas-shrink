import { useState } from 'react';
import { downloadBlob, kindOf } from '../lib/format';
import type { ImageOut } from '../lib/pdfimages';
import { Dropzone } from './Dropzone';
import { FileRow } from './FileRow';
import { Setting } from './OptionsPanel';
import { Segmented } from './ui';
import { Blast, RunBar, useBatch } from './batch';

type Target = 'word' | 'images';
const TITLES = ['Spotted.', 'A whole new look.', 'Reinvented. Very Serena.', 'Now that’s a story.'];
const QUALITY = [
  { value: '150', label: 'Standard' },
  { value: '220', label: 'High' },
  { value: '300', label: 'Print' },
];

export function ConvertTool() {
  const [target, setTarget] = useState<Target>('word');
  const [format, setFormat] = useState<ImageOut>('jpeg');
  const [dpi, setDpi] = useState('220');

  const key = target === 'word' ? 'word' : `images-${format}-${dpi}`;
  const b = useBatch({
    accept: (f) => kindOf(f) === 'pdf',
    titles: TITLES,
    key,
    failure: 'Couldn’t convert this PDF. It may be damaged.',
  });

  const hasItems = b.items.length > 0;
  const word = target === 'word';

  async function run() {
    const snapshot = { target, format, dpi: +dpi };
    await b.run(async (it, progress) => {
      if (snapshot.target === 'word') {
        const { pdfToWord } = await import('../lib/pdf2word');
        return pdfToWord(it.file, progress);
      }
      const { pdfToImages } = await import('../lib/pdfimages');
      const r = await pdfToImages(it.file, snapshot.format, snapshot.dpi, progress);
      return { blob: r.blob, name: r.name, missedTarget: false, notes: r.pages > 1 ? [`${r.pages} pages, one picture each, in a zip.`] : [] };
    });
  }

  return (
    <div className="card">
      {b.showBlast && (
        <Blast title={b.title} count={b.done.length} onDownloadAll={() => b.downloadAll(word ? 'word-files.zip' : 'pictures.zip')}>
          {b.done.length} PDF{b.done.length === 1 ? '' : 's'} turned into {word ? 'Word' : 'pictures'}. <span className="xo">xoxo</span>
        </Blast>
      )}

      <div className="block">
        <Setting name="Convert to" inline>
          <Segmented<Target>
            label="Convert to"
            value={target}
            onChange={setTarget}
            options={[
              { value: 'word', label: 'Word' },
              { value: 'images', label: 'Pictures' },
            ]}
          />
        </Setting>
        {!word && (
          <>
            <Setting name="Picture type" inline>
              <Segmented<ImageOut>
                label="Picture type"
                value={format}
                onChange={setFormat}
                options={[
                  { value: 'jpeg', label: 'JPG' },
                  { value: 'png', label: 'PNG' },
                ]}
              />
              <span className="muted">{format === 'jpeg' ? 'Smaller files' : 'Sharpest text'}</span>
            </Setting>
            <Setting name="Sharpness" inline>
              <Segmented<string> label="Sharpness" value={dpi} onChange={setDpi} options={QUALITY} />
              <span className="muted">{dpi} DPI</span>
            </Setting>
          </>
        )}
      </div>

      <div className="block">
        <div className="label">
          PDFs <span className="hint">{word ? 'Each one becomes an editable Word file (.docx)' : 'Each page becomes a picture. Several pages come as a zip.'}</span>
        </div>
        {hasItems && (
          <ul className="files">
            {b.items.map((it) => (
              <FileRow
                key={it.id}
                item={it}
                stale={b.isStale(it)}
                convert
                outLabel={word ? 'Word file' : it.result?.name.endsWith('.zip') ? 'Zip of pictures' : 'Picture'}
                onRemove={() => b.remove(it.id)}
                onDownload={() => downloadBlob(it.result!.blob, it.result!.name)}
              />
            ))}
          </ul>
        )}
        <Dropzone onFiles={b.addFiles} accept=".pdf,application/pdf" compact={hasItems} hint="PDF files only" />
        {b.skipped.length > 0 && <div className="note warn">Skipped {b.skipped.join(', ')}. Only PDFs can be converted.</div>}
      </div>

      {word && (
        <div className="block">
          <div className="label">Good to know</div>
          <ul className="convert-notes">
            <li>Text, headings, bold and italics come across, ready to edit.</li>
            <li>Logos and signature images are copied as pictures.</li>
            <li>Scanned PDFs come across as pictures, so their text can’t be edited.</li>
            <li>Tables and columns may need a little tidying in Word.</li>
          </ul>
        </div>
      )}

      <RunBar
        busy={b.busy}
        disabled={b.todo.length === 0}
        label={b.todo.length > 1 ? `Convert ${b.todo.length} PDFs` : b.todo.length === 0 && b.done.length > 0 ? 'Done' : word ? 'Convert to Word' : 'Convert to pictures'}
        busyLabel="Converting"
        line={b.line}
        onRun={run}
        onClear={b.clear}
        showClear={hasItems}
      />
    </div>
  );
}
