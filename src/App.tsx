import { FileStack, FileText, Lock, Minimize2, Music2, Ruler, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CombineTool } from './components/CombineTool';
import { CompressTool } from './components/CompressTool';
import { greeting, pick, SONGS } from './fun';

type Tab = 'compress' | 'combine';

export default function App() {
  const [tab, setTab] = useState<Tab>('compress');
  const song = useMemo(() => pick(SONGS), []);

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-mark">
              <Minimize2 size={15} strokeWidth={2.4} />
            </span>
            Shreya’s Shrink
          </div>
          <span className="privacy-pill" title="Files are processed on this computer and never uploaded">
            <Lock size={13} /> <span>Your secrets stay secret</span>
          </span>
        </div>
      </header>

      <main>
        <section className="hero">
          <p style={{ color: 'var(--accent-text)', fontWeight: 500, fontSize: 14, marginBottom: 6 }}>{greeting()} 👋</p>
          <h1>Make any file small enough to upload.</h1>
          <p>Photos, PDFs and Word files — shrunk to the exact size you need. Everything happens on this computer; nothing is uploaded.</p>
        </section>

        <div className="tabs" role="tablist" aria-label="Tools">
          <button type="button" role="tab" className="tab" aria-selected={tab === 'compress'} onClick={() => setTab('compress')}>
            <Minimize2 size={15} /> Compress files
          </button>
          <button type="button" role="tab" className="tab" aria-selected={tab === 'combine'} onClick={() => setTab('combine')}>
            <FileStack size={15} /> Combine into one PDF
          </button>
        </div>

        <div role="tabpanel">{tab === 'compress' ? <CompressTool /> : <CombineTool />}</div>

        <section className="faq" aria-label="Good to know">
          <div className="faq-item">
            <Lock size={18} />
            <h3>Private by design</h3>
            <p>Files never leave this computer — no uploads, no accounts. Safe for confidential client documents.</p>
          </div>
          <div className="faq-item">
            <FileText size={18} />
            <h3>PDFs stay readable</h3>
            <p>We shrink the pictures inside first, so text stays searchable. Pages only become images if that’s the only way to fit.</p>
          </div>
          <div className="faq-item">
            <Ruler size={18} />
            <h3>Hitting a size limit</h3>
            <p>Pick the limit your form asks for (say 2 MB). We find the best quality that still fits under it.</p>
          </div>
          <div className="faq-item">
            <Sparkles size={18} />
            <h3>Upper East Size savings</h3>
            <p>Scanned pages in black &amp; white are often several times smaller. Switch it on under “More options”.</p>
          </div>
        </section>
      </main>

      <footer>
        <div>
          Made with love for Shreya · <Music2 size={12} style={{ verticalAlign: '-1px' }} /> Now playing: {song}
        </div>
        <div style={{ marginTop: 6 }}>
          You know you love it. <span className="xo">xoxo</span>
        </div>
      </footer>
    </div>
  );
}
