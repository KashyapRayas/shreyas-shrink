import { useState } from 'react';
import { downloadBlob, kindOf, stemOf } from '../lib/format';
import { defaultStamp, numberLabel, stampPdf, type Corner, type StampOptions } from '../lib/stamp';
import { Dropzone } from './Dropzone';
import { FileRow } from './FileRow';
import { Setting } from './OptionsPanel';
import { Segmented, Switch } from './ui';
import { Blast, RunBar, useBatch } from './batch';

type NumStyle = 'plain' | 'of' | 'bates';
const TITLES = ['Stamped.', 'Marked and numbered.', 'Very official.', 'Case closed.'];
const MARKS = ['CONFIDENTIAL', 'DRAFT', 'PRIVILEGED & CONFIDENTIAL', 'COPY'];
const MARK_LABEL: Record<string, string> = { CONFIDENTIAL: 'Confidential', DRAFT: 'Draft', 'PRIVILEGED & CONFIDENTIAL': 'Privileged & Confidential', COPY: 'Copy' };
const CORNERS: { value: Corner; label: string }[] = [
  { value: 'br', label: 'Bottom right' },
  { value: 'bc', label: 'Bottom centre' },
  { value: 'bl', label: 'Bottom left' },
  { value: 'tr', label: 'Top right' },
  { value: 'tc', label: 'Top centre' },
  { value: 'tl', label: 'Top left' },
];

export function StampTool() {
  const [markChoice, setMarkChoice] = useState<string>('none'); // none | one of MARKS | other
  const [customMark, setCustomMark] = useState('');
  const [numbering, setNumbering] = useState(false);
  const [style, setStyle] = useState<NumStyle>('plain');
  const [prefix, setPrefix] = useState('');
  const [start, setStart] = useState(1);
  const [digits, setDigits] = useState(4);
  const [corner, setCorner] = useState<Corner>('br');
  const [carryOn, setCarryOn] = useState(true);

  const watermark = markChoice === 'none' ? '' : markChoice === 'other' ? customMark.trim() : markChoice;
  const opts: StampOptions = {
    ...defaultStamp,
    watermark,
    numbering,
    corner,
    start,
    prefix: style === 'bates' ? prefix : '',
    digits: style === 'bates' ? digits : 1,
    pageOfTotal: style === 'of',
  };

  // The order matters for continuous numbering, so it is part of what makes a result current.
  const b = useBatch({
    accept: (f) => kindOf(f) === 'pdf',
    titles: TITLES,
    key: (items) => JSON.stringify({ opts, carryOn, order: items.map((i) => i.id) }),
    all: true,
    failure: 'Couldn’t stamp this PDF. It may be damaged.',
  });

  const hasItems = b.items.length > 0;
  const nothingChosen = !watermark && !numbering;
  const example = numberLabel(opts, start, 1, 12);

  async function run() {
    const snapshot = { ...opts };
    const carry = carryOn;
    let next = snapshot.start;
    await b.run(async (it, progress) => {
      const r = await stampPdf(new Uint8Array(await it.file.arrayBuffer()), snapshot, carry ? next : snapshot.start, progress);
      next = r.next;
      const range = snapshot.numbering && snapshot.prefix ? ` ${numberLabel(snapshot, r.first, 1, 1)} to ${numberLabel(snapshot, r.last, 1, 1)}` : '';
      return {
        blob: new Blob([r.bytes as BlobPart], { type: 'application/pdf' }),
        name: `${stemOf(it.file.name)}-stamped.pdf`,
        missedTarget: false,
        notes: range ? [`Numbered${range}.`] : [],
      };
    });
  }

  return (
    <div className="card">
      {b.showBlast && (
        <Blast title={b.title} count={b.done.length} onDownloadAll={() => b.downloadAll('stamped-pdfs.zip')}>
          {b.done.length} PDF{b.done.length === 1 ? '' : 's'} stamped. <span className="xo">xoxo</span>
        </Blast>
      )}

      <div className="block">
        <div className="label">
          PDFs <span className="hint">{numbering && b.items.length > 1 && carryOn ? 'Numbered in this order' : 'Add one or many'}</span>
        </div>
        {hasItems && (
          <ul className="files">
            {b.items.map((it, i) => (
              <FileRow
                key={it.id}
                item={it}
                stale={b.isStale(it)}
                convert
                outLabel="Stamped PDF"
                onMove={b.items.length > 1 ? { up: i > 0 ? () => b.move(it.id, -1) : null, down: i < b.items.length - 1 ? () => b.move(it.id, 1) : null } : undefined}
                onRemove={() => b.remove(it.id)}
                onDownload={() => downloadBlob(it.result!.blob, it.result!.name)}
              />
            ))}
          </ul>
        )}
        <Dropzone onFiles={b.addFiles} accept=".pdf,application/pdf" compact={hasItems} hint="PDF files only" />
        {b.skipped.length > 0 && <div className="note warn">Skipped {b.skipped.join(', ')}. Only PDFs can be stamped.</div>}
      </div>

      <div className="block">
        <div className="label">
          Watermark <span className="hint">Faint text across every page</span>
        </div>
        <div className="chips wrap">
          <button type="button" className="chip" aria-pressed={markChoice === 'none'} onClick={() => setMarkChoice('none')}>
            None
          </button>
          {MARKS.map((m) => (
            <button key={m} type="button" className="chip" aria-pressed={markChoice === m} onClick={() => setMarkChoice(m)}>
              {MARK_LABEL[m]}
            </button>
          ))}
          <button type="button" className="chip" aria-pressed={markChoice === 'other'} onClick={() => setMarkChoice('other')}>
            Other
          </button>
        </div>
        {markChoice === 'other' && (
          <div className="custom-size">
            <input
              className="input"
              style={{ width: 280 }}
              maxLength={40}
              placeholder="e.g. FOR REVIEW"
              aria-label="Watermark text"
              autoFocus
              value={customMark}
              onChange={(e) => setCustomMark(e.target.value)}
            />
          </div>
        )}
      </div>

      <div className="block">
        <Setting name="Page numbers" inline>
          <Switch checked={numbering} onChange={setNumbering} label="Number the pages" />
          <span className="muted">{numbering ? `Example: ${example}` : 'Off'}</span>
        </Setting>
        {numbering && (
          <>
            <Setting name="Style" inline>
              <Segmented<NumStyle>
                label="Number style"
                value={style}
                onChange={setStyle}
                options={[
                  { value: 'plain', label: '1, 2, 3' },
                  { value: 'of', label: 'Page 1 of 10' },
                  { value: 'bates', label: 'Bates' },
                ]}
              />
            </Setting>
            {style === 'bates' && (
              <Setting name="Bates number">
                <div className="row">
                  <label className="field">
                    <span>Prefix</span>
                    <input className="input" style={{ width: 120 }} maxLength={20} placeholder="ABC-" value={prefix} onChange={(e) => setPrefix(e.target.value)} />
                  </label>
                  <label className="field">
                    <span>Digits</span>
                    <select className="select" value={digits} onChange={(e) => setDigits(+e.target.value)}>
                      {[3, 4, 5, 6, 7, 8].map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </Setting>
            )}
            {style !== 'of' && (
              <Setting name="Start at" inline>
                <input
                  className="input num"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  aria-label="First number"
                  value={start}
                  onChange={(e) => setStart(Math.max(0, Math.floor(+e.target.value || 0)))}
                />
              </Setting>
            )}
            <Setting name="Position" inline>
              <select className="select" aria-label="Position" value={corner} onChange={(e) => setCorner(e.target.value as Corner)}>
                {CORNERS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </Setting>
            {b.items.length > 1 && style !== 'of' && (
              <Setting name="Several files" inline>
                <Switch checked={carryOn} onChange={setCarryOn} label="Keep numbering across files" />
                <span className="muted">{carryOn ? 'Numbers carry on from one file to the next' : 'Each file starts again'}</span>
              </Setting>
            )}
          </>
        )}
      </div>

      {nothingChosen && hasItems && (
        <div className="block">
          <div className="note" role="status">
            Pick a watermark or turn on page numbers to continue.
          </div>
        </div>
      )}

      <RunBar
        busy={b.busy}
        disabled={b.todo.length === 0 || nothingChosen}
        label={b.todo.length === 0 && b.done.length > 0 ? 'Done' : b.items.length > 1 ? `Stamp ${b.items.length} PDFs` : 'Stamp PDF'}
        busyLabel="Stamping"
        line={b.line}
        onRun={run}
        onClear={b.clear}
        showClear={hasItems}
      />
    </div>
  );
}
