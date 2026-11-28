import { useMemo, useRef, useState } from 'react';
import { CombineTool } from './components/CombineTool';
import { CompressTool } from './components/CompressTool';
import { ConvertTool } from './components/ConvertTool';
import { HelpButton } from './components/HelpDialog';
import { ThemeToggle } from './components/ThemeToggle';
import { Blasts, kissBurst, spill, useEggListeners } from './eggs';
import { pick, SONGS } from './fun';

type Tab = 'compress' | 'combine' | 'convert';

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
          <p>Shrink photos, PDFs and Word files to any size, or turn a PDF into Word. Nothing gets uploaded.</p>
        </section>

        <div className="tabs" role="tablist" aria-label="Tools">
          <button type="button" role="tab" className="tab" aria-selected={tab === 'compress'} onClick={() => setTab('compress')}>
            Shrink files
          </button>
          <button type="button" role="tab" className="tab" aria-selected={tab === 'combine'} onClick={() => setTab('combine')}>
            <span className="tab-long">Combine into one PDF</span>
            <span className="tab-short">Combine PDFs</span>
          </button>
          <button type="button" role="tab" className="tab" aria-selected={tab === 'convert'} onClick={() => setTab('convert')}>
            PDF to Word
          </button>
        </div>

        <div role="tabpanel">
          {tab === 'compress' && <CompressTool />}
          {tab === 'combine' && <CombineTool />}
          {tab === 'convert' && <ConvertTool />}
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
