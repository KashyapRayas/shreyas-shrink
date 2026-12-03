import { Archive, ArrowLeft, ArrowRight, FileStack, FileText, HelpCircle, Lock, Plus, Stamp, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { CompressResult } from '../lib/types';
import { FileRow, type Item } from './FileRow';
import { SizePicker } from './ui';

const SEEN = 'help-seen';
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------------ demo data
   Stand-in file + result objects so the real FileRow can render without real files. */
const demoFile = { name: 'Signed contract.pdf', size: 4_200_000, type: 'application/pdf' } as File;
const demoResult: CompressResult = {
  blob: { size: 968_000 } as Blob,
  name: 'Signed contract-compressed.pdf',
  missedTarget: false,
  notes: ['Text still searchable.'],
};
const item = (patch: Partial<Item>): Item => ({ id: 'demo', file: demoFile, status: 'ready', progress: 0, ...patch });
const noop = () => {};

/** Runs a looping timeline: returns the current phase index. */
function usePhases(durations: number[], active: boolean) {
  const [phase, setPhase] = useState(reducedMotion() ? durations.length - 1 : 0);
  useEffect(() => {
    if (!active || reducedMotion()) return;
    setPhase(0);
    let i = 0;
    let t: number;
    const next = () => {
      t = window.setTimeout(() => {
        i = (i + 1) % durations.length;
        setPhase(i);
        next();
      }, durations[i]);
    };
    next();
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
  return phase;
}

/* ------------------------------------------------------------------ demos */

function DemoAdd() {
  // 0: empty · 1: file flies in · 2: hovering (drag state) · 3: added to the list
  const phase = usePhases([700, 900, 500, 2600], true);
  if (phase === 3) {
    return (
      <div className="demo-fade">
        <ul className="files">
          <FileRow item={item({})} stale={false} onRemove={noop} onDownload={noop} />
        </ul>
        <span className="add-more">
          <Plus size={15} /> Add more
        </span>
      </div>
    );
  }
  return (
    <div className="demo-drop-wrap">
      <div className={`dropzone demo-dropzone${phase === 2 ? ' drag' : ''}`}>
        <div className="dz-title">Drop files here</div>
        <div className="dz-hint">Photos, PDFs, Word, Excel, PowerPoint</div>
      </div>
      {phase >= 1 && (
        <div className={`demo-flying${phase === 2 ? ' landed' : ''}`}>
          <span className="file-icon">
            <FileStack size={15} />
          </span>
          Signed contract.pdf
        </div>
      )}
    </div>
  );
}

function DemoSize() {
  const sizes = [200_000, 1_000_000, 2_000_000];
  const phase = usePhases([1300, 1300, 1300], true);
  return (
    <div>
      <div className="label">
        Max size per file <span className="hint">Use the limit from your upload form</span>
      </div>
      <SizePicker value={sizes[phase]} onChange={noop} />
    </div>
  );
}

function DemoShrink() {
  // 0: idle · 1: button pressed · 2: working · 3: done
  const phase = usePhases([900, 250, 1900, 2400], true);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    if (phase !== 2) return setProgress(phase === 3 ? 1 : 0);
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 1700);
      setProgress(1 - Math.pow(1 - t, 2)); // ease-out
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  const it =
    phase < 2
      ? item({})
      : phase === 2
        ? item({ status: 'working', progress, label: 'Shrinking pictures' })
        : item({ status: 'done', progress: 1, result: demoResult });

  return (
    <div>
      <ul className="files">
        <FileRow item={it} stale={false} onRemove={noop} onDownload={noop} />
      </ul>
      <div className="demo-actions">
        <span className={`btn btn-ink btn-lg${phase === 1 ? ' demo-pressed' : ''}${phase >= 2 ? ' demo-dim' : ''}`}>
          {phase === 3 ? 'Done' : phase === 2 ? 'Shrinking' : 'Shrink'}
        </span>
      </div>
    </div>
  );
}

function DemoDownload() {
  return (
    <div className="demo-card">
      <div className="blast">
        <div className="grow">
          <div className="blast-title">Spotted.</div>
          <div className="blast-text">
            3 files, 9.4 MB lighter. <span className="xo">xoxo</span>
          </div>
        </div>
        <span className="btn btn-ink demo-pulse">
          <Archive size={14} /> Download all
        </span>
      </div>
      <ul className="files demo-card-files">
        <FileRow item={item({ status: 'done', progress: 1, result: demoResult })} stale={false} onRemove={noop} onDownload={noop} />
      </ul>
    </div>
  );
}

function Tips() {
  const tips: [ReactNode, string, string][] = [
    [<FileStack size={16} />, 'Several photos, one PDF', 'Use Combine at the top.'],
    [<FileText size={16} />, 'Need to edit a PDF?', 'Convert makes a Word file. Pages rearranges.'],
    [<Stamp size={16} />, 'Sending legal documents?', 'Stamp adds Bates numbers. Clean hides who wrote it.'],
    [<Lock size={16} />, 'Totally private', 'Nothing is uploaded. Files stay on this device.'],
  ];
  return (
    <ul className="help-tips">
      {tips.map(([icon, title, text]) => (
        <li key={title}>
          <span className="help-tip-icon">{icon}</span>
          <div>
            <div className="help-tip-title">{title}</div>
            <div className="help-tip-text">{text}</div>
          </div>
        </li>
      ))}
    </ul>
  );
}

const SLIDES = [
  { title: <>Add your files.</>, text: 'Drop them in or tap Choose files. Photos, PDFs and Office files all work.', demo: DemoAdd },
  { title: <>Pick a max size.</>, text: 'Use the limit from your upload form, like 2 MB. Not sure? Pick No limit.', demo: DemoSize },
  { title: <>Tap Shrink.</>, text: 'You get the best quality that still fits under your limit.', demo: DemoShrink },
  { title: <>Download. <em>Done.</em></>, text: 'Save each file, or grab them all at once.', demo: DemoDownload },
  { title: <>Good to know.</>, text: 'Psst. There are secrets hidden around here too. xoxo', demo: Tips },
];

/* ------------------------------------------------------------------ dialog */

export function HelpButton() {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [slide, setSlide] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);

  useEffect(() => {
    let seen = true;
    try {
      seen = !!localStorage.getItem(SEEN);
    } catch {
      /* ignore */
    }
    if (!seen) setOpen(true);
  }, []);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const close = () => {
    setOpen(false);
    try {
      localStorage.setItem(SEEN, '1');
    } catch {
      /* ignore */
    }
  };
  const go = (to: number) => {
    if (to < 0 || to >= SLIDES.length) return;
    setDir(to > slide ? 1 : -1);
    setSlide(to);
  };
  const last = slide === SLIDES.length - 1;
  const { title, text, demo: Demo } = SLIDES[slide];

  return (
    <>
      <button
        type="button"
        className="theme-btn help-btn"
        onClick={() => {
          setSlide(0);
          setOpen(true);
        }}
        aria-label="How to use"
        title="How to use"
      >
        <HelpCircle size={15} />
        <span className="theme-label">Help</span>
      </button>

      <dialog
        ref={ref}
        className="help"
        aria-labelledby="help-title"
        onClose={close}
        onClick={(e) => {
          if (e.target === ref.current) close();
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') go(slide + 1);
          if (e.key === 'ArrowLeft') go(slide - 1);
        }}
      >
        <div className="help-inner">
          <button type="button" className="icon-btn help-close" aria-label="Close" onClick={close}>
            <X size={16} />
          </button>
          <p className="kicker">
            How it works · {slide + 1} of {SLIDES.length}
          </p>

          <div className="help-slide" key={slide} style={{ ['--dir' as string]: dir }}>
            <h2 id="help-title" className="help-title">
              {title}
            </h2>
            <p className="help-text">{text}</p>
            <div className="help-stage" aria-hidden="true" inert>
              {open && <Demo />}
            </div>
          </div>

          <div className="help-foot">
            <div className="help-dots" role="tablist" aria-label="Steps">
              {SLIDES.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  role="tab"
                  aria-selected={i === slide}
                  aria-label={`Step ${i + 1}`}
                  className="help-dot"
                  onClick={() => go(i)}
                />
              ))}
            </div>
            <div className="help-nav">
              {slide > 0 && (
                <button type="button" className="btn btn-quiet" onClick={() => go(slide - 1)}>
                  <ArrowLeft size={15} /> Back
                </button>
              )}
              <button type="button" className="btn btn-ink" onClick={() => (last ? close() : go(slide + 1))} autoFocus>
                {last ? 'Got it' : 'Next'} {!last && <ArrowRight size={15} />}
              </button>
            </div>
          </div>
        </div>
      </dialog>
    </>
  );
}
