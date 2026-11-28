import { Lock } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CombineTool } from './components/CombineTool';
import { CompressTool } from './components/CompressTool';
import { pick, SONGS } from './fun';

type Tab = 'compress' | 'combine';

function kicker(): string {
  const h = new Date().getHours();
  if (h < 5) return 'Up late, Shreya';
  if (h < 12) return 'Good morning, Upper East Siders';
  if (h < 17) return 'Good afternoon, Upper East Siders';
  return 'Good evening, Upper East Siders';
}

export default function App() {
  const [tab, setTab] = useState<Tab>('compress');
  const song = useMemo(() => pick(SONGS), []);

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="wordmark">
            Shreya’s <em>Shrink</em>
          </div>
          <span className="private" title="Files are processed on this computer. Nothing is uploaded.">
            <Lock size={13} /> <span>Files never leave this computer</span>
          </span>
        </div>
      </header>

      <main>
        <section className="hero">
          <p className="kicker">{kicker()}</p>
          <h1>
            Hey Shreya. <em>Big files?</em>
          </h1>
          <p>Shrink photos, PDFs and Word files to any size.</p>
        </section>

        <div className="tabs" role="tablist" aria-label="Tools">
          <button type="button" role="tab" className="tab" aria-selected={tab === 'compress'} onClick={() => setTab('compress')}>
            Shrink files
          </button>
          <button type="button" role="tab" className="tab" aria-selected={tab === 'combine'} onClick={() => setTab('combine')}>
            Combine into one PDF
          </button>
        </div>

        <div role="tabpanel">{tab === 'compress' ? <CompressTool /> : <CombineTool />}</div>
      </main>

      <footer>
        <span className="sign">
          You know you love me. <span className="xo">xoxo</span>
        </span>
        <span className="grow" />
        <span>Now playing: {song}</span>
      </footer>
    </div>
  );
}
