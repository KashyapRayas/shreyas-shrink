import { CalendarDays, Copy, Download, Loader2, PenLine, Trash2, Type, Upload, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DONE_TITLES, pick, WORKING_LINES } from '../fun';
import { decodeImageFile, makeCanvas, release } from '../lib/canvas';
import { downloadBlob, formatBytes, kindOf, stemOf } from '../lib/format';
import { itemHeight, signatureFromCanvas, signPdf, textSize, type Placed, type Signature } from '../lib/sign';
import { FriendlyError } from '../lib/types';
import { Dropzone } from './Dropzone';
import { FileIcon } from './FileRow';
import { PageViewer } from './PageViewer';
import { Segmented } from './ui';

type Mode = 'draw' | 'type' | 'image';
const FONTS = [
  { label: 'Classic', css: '"Snell Roundhand", "Apple Chancery", "Segoe Script", cursive' },
  { label: 'Brush', css: '"Brush Script MT", "Bradley Hand", "Segoe Script", cursive' },
  { label: 'Plain', css: '"Bodoni Moda Variable", "Bodoni 72", Didot, Georgia, serif' },
];
const INK = '#14213d';
const PAD_W = 520;
const PAD_H = 170;
let nextId = 1;

const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));

/* -------------------------------------------------------------- signature maker */

function SignatureMaker({ onDone, onCancel }: { onDone: (s: Signature) => void; onCancel: () => void }) {
  const [mode, setMode] = useState<Mode>('draw');
  const [name, setName] = useState('');
  const [font, setFont] = useState(0);
  const [drawn, setDrawn] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [img, setImg] = useState<HTMLCanvasElement | null>(null);
  const pad = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);

  const ctx = () => {
    const c = pad.current!;
    const g = c.getContext('2d')!;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = INK;
    g.lineWidth = 3.2 * (c.width / PAD_W);
    return g;
  };
  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * e.currentTarget.width, y: ((e.clientY - r.top) / r.height) * e.currentTarget.height };
  };

  // Typed signature is drawn on the same pad
  useEffect(() => {
    if (mode !== 'type' || !pad.current) return;
    const c = pad.current;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    if (!name.trim()) return;
    g.fillStyle = INK;
    g.textBaseline = 'middle';
    let size = c.height * 0.55;
    g.font = `${size}px ${FONTS[font].css}`;
    const w = g.measureText(name).width;
    if (w > c.width * 0.92) size *= (c.width * 0.92) / w;
    g.font = `${size}px ${FONTS[font].css}`;
    g.fillText(name, (c.width - g.measureText(name).width) / 2, c.height / 2);
  }, [mode, name, font]);

  useEffect(() => {
    if (pad.current) pad.current.getContext('2d')!.clearRect(0, 0, pad.current.width, pad.current.height);
    setDrawn(false);
    setErr(null);
  }, [mode]);

  async function pickImage(file: File | undefined) {
    if (!file) return;
    setErr(null);
    try {
      const dec = await decodeImageFile(file);
      const s = Math.min(1, 1000 / Math.max(dec.width, dec.height));
      const c = makeCanvas(dec.width * s, dec.height * s);
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(dec.source, 0, 0, c.width, c.height);
      release(dec.source);
      // make the paper see-through, keep the ink
      const data = g.getImageData(0, 0, c.width, c.height);
      const d = data.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
        d[i + 3] = Math.max(0, Math.min(255, (235 - lum) * 5)) * (d[i + 3] / 255);
        d[i] = d[i + 1] = d[i + 2] = Math.min(d[i], 60);
      }
      g.putImageData(data, 0, 0);
      setImg(c);
    } catch (e) {
      setErr(e instanceof FriendlyError ? e.message : 'Can’t open this picture.');
    }
  }

  async function use() {
    const src = mode === 'image' ? img : pad.current;
    const sig = src ? await signatureFromCanvas(src) : null;
    if (!sig) return setErr(mode === 'draw' ? 'Draw your signature first.' : mode === 'type' ? 'Type your name first.' : 'Choose a picture first.');
    onDone(sig);
  }

  return (
    <div className="sig-maker">
      <Segmented<Mode>
        label="How to make your signature"
        value={mode}
        onChange={setMode}
        options={[
          { value: 'draw', label: <><PenLine size={13} /> Draw</> },
          { value: 'type', label: <><Type size={13} /> Type</> },
          { value: 'image', label: <><Upload size={13} /> Picture</> },
        ]}
      />
      {mode === 'type' && (
        <div className="row" style={{ marginTop: 14 }}>
          <input className="input" style={{ width: 240, maxWidth: '100%' }} placeholder="Your name" aria-label="Your name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          <Segmented<string> label="Style" value={String(font)} onChange={(v) => setFont(+v)} options={FONTS.map((f, i) => ({ value: String(i), label: f.label }))} />
        </div>
      )}
      {mode === 'image' && (
        <div style={{ marginTop: 14 }}>
          <input type="file" accept="image/*" aria-label="Picture of your signature" onChange={(e) => pickImage(e.target.files?.[0])} />
          <div className="muted" style={{ marginTop: 6 }}>A photo of your signature on white paper works best.</div>
        </div>
      )}
      <div className={`sig-pad${mode === 'image' ? ' hidden' : ''}`}>
        <canvas
          ref={pad}
          width={PAD_W * 2}
          height={PAD_H * 2}
          aria-label={mode === 'draw' ? 'Draw your signature here with your finger, mouse or pen' : 'Signature preview'}
          style={{ touchAction: 'none', cursor: mode === 'draw' ? 'crosshair' : 'default' }}
          onPointerDown={(e) => {
            if (mode !== 'draw') return;
            e.currentTarget.setPointerCapture(e.pointerId);
            last.current = pos(e);
            const g = ctx();
            g.beginPath();
            g.arc(last.current.x, last.current.y, g.lineWidth / 2, 0, 7);
            g.fillStyle = INK;
            g.fill();
            setDrawn(true);
          }}
          onPointerMove={(e) => {
            if (!last.current) return;
            const p = pos(e);
            const g = ctx();
            g.beginPath();
            g.moveTo(last.current.x, last.current.y);
            g.lineTo(p.x, p.y);
            g.stroke();
            last.current = p;
          }}
          onPointerUp={() => (last.current = null)}
          onPointerCancel={() => (last.current = null)}
        />
        {mode === 'draw' && !drawn && <span className="sig-hint">Sign here</span>}
      </div>
      {mode === 'image' && img && <canvas ref={(el) => {
          if (!el) return;
          el.width = img.width;
          el.height = img.height;
          el.getContext('2d')!.drawImage(img, 0, 0);
        }} className="sig-preview" aria-label="Signature preview" />}
      {err && (
        <div className="note err" role="alert">
          {err}
        </div>
      )}
      <div className="row" style={{ marginTop: 14 }}>
        <button type="button" className="btn btn-ink" onClick={use}>
          Use this signature
        </button>
        {mode === 'draw' && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              pad.current?.getContext('2d')!.clearRect(0, 0, pad.current.width, pad.current.height);
              setDrawn(false);
            }}
          >
            Clear
          </button>
        )}
        <button type="button" className="btn btn-quiet" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- tool */

export function SignTool() {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [extra, setExtra] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [sig, setSig] = useState<Signature | null>(null);
  const [making, setMaking] = useState(false);
  const [items, setItems] = useState<Placed[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState(WORKING_LINES[0]);
  const [doneTitle, setDoneTitle] = useState(DONE_TITLES[0]);
  const [pages, setPages] = useState(0);
  const [result, setResult] = useState<{ blob: Blob; name: string } | null>(null);
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null);
  const size = useRef({ w: 612, h: 792 });

  const addFiles = useCallback(async (files: File[]) => {
    const chosen = files.find((f) => kindOf(f) === 'pdf');
    setExtra(files.filter((f) => f !== chosen).map((f) => f.name));
    if (!chosen) return;
    setError(null);
    setResult(null);
    setItems([]);
    setSel(null);
    setPage(0);
    setFile(chosen);
    setBytes(new Uint8Array(await chosen.arrayBuffer()));
  }, []);

  const edit = (fn: (l: Placed[]) => Placed[]) => {
    setResult(null);
    setItems(fn);
  };
  const patch = (id: number, p: Partial<Placed>) => edit((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)));

  function drop(kind: 'signature' | 'text', t?: string) {
    const id = nextId++;
    const mine = items.filter((i) => i.page === page).length;
    const it: Placed =
      kind === 'signature' && sig
        ? { id, page, kind, x: 0.55, y: clamp(0.78 - mine * 0.05, 0.05, 0.85), w: 0.28, ratio: sig.ratio }
        : { id, page, kind: 'text', x: 0.08, y: clamp(0.88 - mine * 0.04, 0.05, 0.92), w: 0.12, ratio: 1, text: t };
    edit((l) => [...l, it]);
    setSel(id);
  }

  const today = () => new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

  function move(it: Placed, dx: number, dy: number) {
    const h = itemHeight(it, size.current.w, size.current.h);
    patch(it.id, { x: clamp(it.x + dx, 0, 1 - it.w), y: clamp(it.y + dy, 0, 1 - h) });
  }

  async function run() {
    if (!bytes || !file || items.length === 0) return;
    setBusy(true);
    setError(null);
    setResult(null);
    setLine(pick(WORKING_LINES));
    try {
      const out = await signPdf(bytes, items, sig);
      setResult({ blob: new Blob([out as BlobPart], { type: 'application/pdf' }), name: `${stemOf(file.name)}-signed.pdf` });
      setDoneTitle(pick(DONE_TITLES));
    } catch (e) {
      console.error(e);
      setError(e instanceof FriendlyError ? e.message : 'Couldn’t save the PDF. It may be damaged.');
    }
    setBusy(false);
  }

  const selected = items.find((i) => i.id === sel) ?? null;
  const needsSig = items.some((i) => i.kind === 'signature') && !sig;

  return (
    <div className="card">
      {result && (
        <div className="blast" role="status">
          <div className="grow">
            <div className="blast-title">{doneTitle}</div>
            <div className="blast-text">
              {items.length} item{items.length === 1 ? '' : 's'} added, {formatBytes(result.blob.size)}. This is a picture of your signature, not a certified digital signature. <span className="xo">xoxo</span>
            </div>
          </div>
          <button type="button" className="btn btn-ink" onClick={() => downloadBlob(result.blob, result.name)}>
            <Download size={14} /> Download
          </button>
        </div>
      )}

      <div className="block">
        <div className="label">
          PDF <span className="hint">Add your signature, initials or a date. Text and pages stay as they are.</span>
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
                {formatBytes(file.size)}
                {pages ? ` · ${pages} page${pages === 1 ? '' : 's'}` : ''}
              </div>
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                setFile(null);
                setBytes(null);
                setItems([]);
                setResult(null);
                setPages(0);
              }}
              disabled={busy}
              aria-label={`Remove ${file.name}`}
              title="Remove"
            >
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

      {file && bytes && (
        <>
          <div className="block">
            <div className="label">
              Your signature <span className="hint">Made here, used here. It isn’t saved anywhere.</span>
            </div>
            {making ? (
              <SignatureMaker
                onCancel={() => setMaking(false)}
                onDone={(s) => {
                  setSig(s);
                  setMaking(false);
                  setResult(null);
                }}
              />
            ) : sig ? (
              <div className="sig-have">
                <img src={sig.url} alt="Your signature" />
                <button type="button" className="btn" onClick={() => setMaking(true)}>
                  Change
                </button>
              </div>
            ) : (
              <button type="button" className="btn" onClick={() => setMaking(true)}>
                <PenLine size={14} /> Make my signature
              </button>
            )}
          </div>

          <div className="block">
            <div className="label">
              Place on page <span className="hint">Add it, then drag it into position. Arrow keys nudge it.</span>
            </div>
            <div className="row" style={{ marginBottom: 16 }}>
              <button type="button" className="btn btn-ink" onClick={() => (sig ? drop('signature') : setMaking(true))}>
                <PenLine size={14} /> Add signature
              </button>
              <button type="button" className="btn" onClick={() => drop('text', today())}>
                <CalendarDays size={14} /> Add today’s date
              </button>
              <input
                className="input"
                style={{ width: 160 }}
                placeholder="Or type text"
                aria-label="Text to add"
                value={text}
                maxLength={80}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && text.trim()) {
                    drop('text', text.trim());
                    setText('');
                  }
                }}
              />
              <button
                type="button"
                className="btn"
                disabled={!text.trim()}
                onClick={() => {
                  drop('text', text.trim());
                  setText('');
                }}
              >
                Add text
              </button>
            </div>

            <PageViewer bytes={bytes} page={page} onPage={setPage} onLoaded={setPages}>
              {(sz) => {
                size.current = sz;
                return (
                  <div
                    className="sign-layer"
                    onPointerDown={(e) => e.target === e.currentTarget && setSel(null)}
                    onPointerMove={(e) => {
                      const d = drag.current;
                      if (!d) return;
                      const r = e.currentTarget.getBoundingClientRect();
                      const it = items.find((i) => i.id === d.id);
                      if (!it) return;
                      const h = itemHeight(it, sz.w, sz.h);
                      patch(d.id, {
                        x: clamp((e.clientX - r.left) / r.width - d.dx, 0, 1 - it.w),
                        y: clamp((e.clientY - r.top) / r.height - d.dy, 0, 1 - h),
                      });
                    }}
                    onPointerUp={() => (drag.current = null)}
                    onPointerCancel={() => (drag.current = null)}
                  >
                    {items
                      .filter((i) => i.page === page)
                      .map((it) => (
                        <div
                          key={it.id}
                          role="button"
                          tabIndex={0}
                          aria-label={it.kind === 'signature' ? 'Signature' : `Text: ${it.text}`}
                          aria-pressed={sel === it.id}
                          className={`sign-item${sel === it.id ? ' on' : ''}`}
                          style={{
                            left: `${it.x * 100}%`,
                            top: `${it.y * 100}%`,
                            width: `${it.w * 100}%`,
                            ...(it.kind === 'text' ? { fontSize: `${(textSize(it.w, sz.w) / sz.w) * 100}cqw`, width: 'auto' } : { aspectRatio: String(it.ratio) }),
                          }}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setSel(it.id);
                            const r = e.currentTarget.parentElement!.getBoundingClientRect();
                            drag.current = { id: it.id, dx: (e.clientX - r.left) / r.width - it.x, dy: (e.clientY - r.top) / r.height - it.y };
                            e.currentTarget.parentElement!.setPointerCapture(e.pointerId);
                          }}
                          onKeyDown={(e) => {
                            const s = e.shiftKey ? 0.05 : 0.01;
                            const k = e.key;
                            if (k === 'ArrowLeft') move(it, -s, 0);
                            else if (k === 'ArrowRight') move(it, s, 0);
                            else if (k === 'ArrowUp') move(it, 0, -s);
                            else if (k === 'ArrowDown') move(it, 0, s);
                            else if (k === 'Delete' || k === 'Backspace') {
                              edit((l) => l.filter((x) => x.id !== it.id));
                              setSel(null);
                            } else return;
                            e.preventDefault();
                          }}
                        >
                          {it.kind === 'signature' && sig ? <img src={sig.url} alt="" draggable={false} /> : it.text}
                        </div>
                      ))}
                  </div>
                );
              }}
            </PageViewer>

            {selected && (
              <div className="sign-tools">
                <label className="field">
                  <span>Size</span>
                  <input
                    type="range"
                    className="slider"
                    min={selected.kind === 'signature' ? 0.08 : 0.06}
                    max={selected.kind === 'signature' ? 0.6 : 0.25}
                    step={0.005}
                    value={selected.w}
                    onChange={(e) => {
                      const w = +e.target.value;
                      const h = itemHeight({ ...selected, w }, size.current.w, size.current.h);
                      patch(selected.id, { w, x: clamp(selected.x, 0, 1 - w), y: clamp(selected.y, 0, 1 - h) });
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="btn"
                  disabled={pages < 2}
                  onClick={() => edit((l) => [...l.filter((x) => !(x.id !== selected.id && x.kind === selected.kind && x.x === selected.x && x.y === selected.y)), ...Array.from({ length: pages }, (_, p) => p).filter((p) => p !== selected.page).map((p) => ({ ...selected, id: nextId++, page: p }))])}
                >
                  <Copy size={14} /> Put on every page
                </button>
                <button
                  type="button"
                  className="btn btn-quiet"
                  onClick={() => {
                    edit((l) => l.filter((x) => x.id !== selected.id));
                    setSel(null);
                  }}
                >
                  <Trash2 size={14} /> Remove
                </button>
              </div>
            )}
            <div className="muted" style={{ marginTop: 12 }}>
              {items.length === 0 ? 'Nothing added yet.' : `${items.length} item${items.length === 1 ? '' : 's'} on ${new Set(items.map((i) => i.page)).size} page${new Set(items.map((i) => i.page)).size === 1 ? '' : 's'}.`}
            </div>
          </div>
        </>
      )}

      {needsSig && (
        <div className="block">
          <div className="note warn" role="alert">
            Make your signature first.
          </div>
        </div>
      )}

      <div className="actionbar">
        <button type="button" className="btn btn-ink btn-lg" disabled={busy || items.length === 0 || needsSig} onClick={run}>
          {busy && <Loader2 size={16} className="spin" />}
          {busy ? 'Saving' : 'Save signed PDF'}
        </button>
        {busy && <span className="status">{line}</span>}
      </div>
    </div>
  );
}
