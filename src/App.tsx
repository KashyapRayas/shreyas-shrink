import { EyeOff, Layers, LayoutGrid, Minimize2, PenLine, Repeat2, ScanText, ShieldCheck, Stamp, type LucideIcon } from 'lucide-react';
import { lazy, Suspense, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { CombineTool } from './components/CombineTool';
import { CompressTool } from './components/CompressTool';
import { ConvertTool } from './components/ConvertTool';
import { HelpButton } from './components/HelpDialog';
import { ThemeToggle } from './components/ThemeToggle';
import { Blasts, kissBurst, spill, useEggListeners } from './eggs';
import { pick, SONGS } from './fun';

const PagesTool = lazy(() => import('./components/PagesTool').then((m) => ({ default: m.PagesTool })));
const StampTool = lazy(() => import('./components/StampTool').then((m) => ({ default: m.StampTool })));
const CleanTool = lazy(() => import('./components/CleanTool').then((m) => ({ default: m.CleanTool })));
const RedactTool = lazy(() => import('./components/RedactTool').then((m) => ({ default: m.RedactTool })));
const SignTool = lazy(() => import('./components/SignTool').then((m) => ({ default: m.SignTool })));
const ScansTool = lazy(() => import('./components/ScansTool').then((m) => ({ default: m.ScansTool })));

type Tab = 'compress' | 'combine' | 'pages' | 'convert' | 'scans' | 'sign' | 'stamp' | 'redact' | 'clean';

const TOOLS: { id: Tab; name: string; desc: string; Icon: LucideIcon }[] = [
  { id: 'compress', name: 'Shrink', desc: 'Fit under an upload limit', Icon: Minimize2 },
  { id: 'combine', name: 'Combine', desc: 'Photos and PDFs into one PDF', Icon: Layers },
  { id: 'pages', name: 'Pages', desc: 'Rotate, remove, reorder, split', Icon: LayoutGrid },
  { id: 'convert', name: 'Convert', desc: 'PDF to Word or pictures', Icon: Repeat2 },
  { id: 'scans', name: 'Scans', desc: 'Make scans searchable', Icon: ScanText },
  { id: 'sign', name: 'Sign', desc: 'Sign and date a PDF', Icon: PenLine },
  { id: 'stamp', name: 'Stamp', desc: 'Watermark, Bates numbers', Icon: Stamp },
  { id: 'redact', name: 'Redact', desc: 'Black out private text', Icon: EyeOff },
  { id: 'clean', name: 'Clean', desc: 'Strip hidden author details', Icon: ShieldCheck },
];

function kicker(): string {
  const h = new Date().getHours();
  if (h >= 23 || h < 5) return 'Up late, Shreya? The Upper East Side never sleeps';
  if (h < 12) return 'Good morning, Upper East Siders';
  if (h < 17) return 'Good afternoon, Upper East Siders';
  return 'Good evening, Upper East Siders';
}

export default function App() {
  const [tab, setTab] = useState<Tab>('compress');
  const song = useMemo(() => pick(SONGS), []);
  const clicks = useRef({ n: 0, t: 0 });
  useEggListeners();
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Arrow keys move between tools, like any tab list
  const onTabKey = (e: KeyboardEvent) => {
    const i = TOOLS.findIndex((t) => t.id === tab);
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? TOOLS.length - 1 : step ? (i + step + TOOLS.length) % TOOLS.length : -1;
    if (next < 0) return;
    e.preventDefault();
    setTab(TOOLS[next].id);
    tabRefs.current[TOOLS[next].id]?.focus();
  };

  // Easter egg: click the name five times in a row
  const onNameClick = () => {
    const c = clicks.current;
    c.n = Date.now() - c.t < 1500 ? c.n + 1 : 1;
    c.t = Date.now();
    if (c.n === 5) {
      c.n = 0;
      spill('name');
    }
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="wordmark" onClick={onNameClick}>
            Shreya’s <em>Shrink</em>
          </div>
          <div className="top-actions">
            <HelpButton />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main>
        <section className="hero">
          <p className="kicker">{kicker()}</p>
          <h1>
            Hey Shreya. <em>Big files?</em>
          </h1>
          <p>Shrink, combine, convert and tidy documents and photos. Nothing gets uploaded.</p>
        </section>

        <div className="tools" role="tablist" aria-label="Tools" onKeyDown={onTabKey}>
          {TOOLS.map(({ id, name, desc, Icon }) => (
            <button
              key={id}
              ref={(el) => {
                tabRefs.current[id] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-controls="tool-panel"
              className="tool"
              aria-selected={tab === id}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
            >
              <Icon size={18} strokeWidth={1.75} className="tool-icon" aria-hidden />
              <span className="tool-name">{name}</span>
              <span className="tool-desc">{desc}</span>
            </button>
          ))}
        </div>

        <p className="tool-now" aria-live="polite">
          {TOOLS.find((t) => t.id === tab)!.desc}
        </p>

        <div role="tabpanel" id="tool-panel" aria-labelledby={`tab-${tab}`}>
          <Suspense fallback={<div className="card block muted" role="status">Loading</div>}>
          {tab === 'compress' && <CompressTool />}
          {tab === 'combine' && <CombineTool />}
          {tab === 'pages' && <PagesTool />}
          {tab === 'convert' && <ConvertTool />}
          {tab === 'scans' && <ScansTool />}
          {tab === 'sign' && <SignTool />}
          {tab === 'stamp' && <StampTool />}
          {tab === 'redact' && <RedactTool />}
          {tab === 'clean' && <CleanTool />}
          </Suspense>
        </div>
      </main>

      <footer>
        <span className="sign">
          You know you love me.{' '}
          <button
            type="button"
            className="xo xo-btn"
            aria-label="xoxo"
            onClick={(e) => {
              kissBurst(e.clientX, e.clientY);
              spill('kiss');
            }}
          >
            xoxo
          </button>
        </span>
        <span className="grow" />
        <span>Now playing: {song}</span>
      </footer>
      <Blasts />
    </div>
  );
}
