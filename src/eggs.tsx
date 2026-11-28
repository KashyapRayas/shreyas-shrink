/*
  Hidden Gossip Girl surprises for Shreya.
  Found secrets are remembered on this device, and each one shows a little "blast".
*/
import { X } from 'lucide-react';
import { useEffect, useState } from 'react';

export const SECRETS = {
  name: { title: 'Spotted:', text: 'S, clicking her own name five times. Confidence looks good on you.' },
  xoxo: { title: 'You typed the magic word.', text: 'And you know you love me.' },
  blair: { title: 'B approves.', text: 'Never settle for an average file size. Or an average anything.' },
  serena: { title: 'S is back.', text: 'And the files are lighter already.' },
  chuck: { title: 'Rumour has it:', text: 'Chuck would never shrink a file. He’d just buy more storage.' },
  dan: { title: 'Lonely Boy alert.', text: 'He wrote 400 pages about this file. We cut it down.' },
  nate: { title: 'Nate liked this.', text: 'Probably. He wasn’t really listening.' },
  dark: { title: 'Going dark.', text: 'Very Upper East Side after midnight.' },
  back: { title: 'Spotted:', text: 'You, sneaking back in. We saw that.' },
  scandal: { title: 'Scandalous.', text: 'Over 90% gone and nobody noticed a thing.' },
  kiss: { title: 'Sealed with a kiss.', text: 'xoxo, right back at you.' },
} as const;

export type SecretId = keyof typeof SECRETS;
const TOTAL = Object.keys(SECRETS).length;
const KEY = 'secrets-found';

function found(): SecretId[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
}

/** Reveal a secret. `once` secrets only pop up the first time they're found. */
export function spill(id: SecretId, once = false) {
  const list = found();
  if (once && list.includes(id)) return;
  if (!list.includes(id)) {
    list.push(id);
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
    } catch {
      /* ignore */
    }
  }
  window.dispatchEvent(new CustomEvent('blast', { detail: { id, count: list.length } }));
}

/** Little burst of gold x's and o's from a point on screen. */
export function kissBurst(x: number, y: number) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (let i = 0; i < 14; i++) {
    const el = document.createElement('span');
    el.className = 'kiss';
    el.textContent = i % 2 ? 'x' : 'o';
    const angle = (Math.PI * 2 * i) / 14 + Math.random() * 0.4;
    const dist = 50 + Math.random() * 60;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
    el.style.setProperty('--dy', `${Math.sin(angle) * dist - 30}px`);
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1000);
  }
}

const WORDS: [string, SecretId][] = [
  ['xoxo', 'xoxo'],
  ['blair', 'blair'],
  ['waldorf', 'blair'],
  ['serena', 'serena'],
  ['chuck', 'chuck'],
  ['bass', 'chuck'],
  ['lonelyboy', 'dan'],
  ['humphrey', 'dan'],
  ['nate', 'nate'],
  ['archibald', 'nate'],
];

/** Global listeners: typed words, leaving the tab, a note for curious people in dev tools. */
export function useEggListeners() {
  useEffect(() => {
    let typed = '';
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (t instanceof Element && t.closest('input, textarea, select, [contenteditable]')) return;
      if (e.key.length !== 1 || e.metaKey || e.ctrlKey) return;
      typed = (typed + e.key.toLowerCase()).replace(/[^a-z]/g, '').slice(-12);
      for (const [word, id] of WORDS) {
        if (typed.endsWith(word)) {
          typed = '';
          spill(id);
          break;
        }
      }
    };

    const title = document.title;
    let leftAt = 0;
    const onVisibility = () => {
      if (document.hidden) {
        leftAt = Date.now();
        document.title = 'Come back, S. xoxo';
      } else {
        document.title = title;
        if (leftAt && Date.now() - leftAt > 3000) spill('back', true);
      }
    };

    window.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onVisibility);
    console.log('%cSpotted: someone poking around the dev tools. Your secret’s safe with us. xoxo', 'font: italic 15px Georgia, serif; color: #9c7a34');
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
}

/** The "blast" notification that pops up when a secret is found. */
export function Blasts() {
  const [blast, setBlast] = useState<{ id: SecretId; count: number; key: number } | null>(null);

  useEffect(() => {
    let timer = 0;
    const on = (e: Event) => {
      const { id, count } = (e as CustomEvent).detail;
      setBlast({ id, count, key: Date.now() });
      clearTimeout(timer);
      timer = window.setTimeout(() => setBlast(null), 5000);
    };
    window.addEventListener('blast', on);
    return () => {
      window.removeEventListener('blast', on);
      clearTimeout(timer);
    };
  }, []);

  if (!blast) return null;
  const s = SECRETS[blast.id];
  return (
    <div className="gg-blast" key={blast.key} role="status" aria-live="polite">
      <div className="gg-blast-from">New blast · xoxo</div>
      <div className="gg-blast-title">{s.title}</div>
      <div className="gg-blast-text">{s.text}</div>
      <div className="gg-blast-count">
        Secrets found: {blast.count} of {TOTAL}
      </div>
      <button type="button" className="icon-btn gg-blast-close" aria-label="Close" onClick={() => setBlast(null)}>
        <X size={14} />
      </button>
    </div>
  );
}
