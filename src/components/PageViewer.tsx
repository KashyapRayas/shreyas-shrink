import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { makeCanvas } from '../lib/canvas';
import { openWithPdfJs } from '../lib/pdf';

type Doc = Awaited<ReturnType<typeof openWithPdfJs>>;

/**
 * Shows one page of a PDF at reading size, with page arrows. Anything passed as children is laid
 * over the page (use position: absolute with percentages so it follows the page size).
 */
export function PageViewer({
  bytes,
  page,
  onPage,
  onLoaded,
  children,
}: {
  bytes: Uint8Array;
  page: number;
  onPage: (p: number) => void;
  /** called once with the page count */
  onLoaded?: (count: number) => void;
  /** page size in PDF points, as the reader sees it, for the current page */
  children?: (size: { w: number; h: number }) => ReactNode;
}) {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [count, setCount] = useState(0);
  const [size, setSize] = useState({ w: 612, h: 792 });
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const holder = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    setDoc(null);
    openWithPdfJs(bytes)
      .then((d) => {
        if (!alive) return;
        setDoc(d);
        setCount(d.numPages);
        onLoaded?.(d.numPages);
      })
      .catch((e) => alive && setError(e?.message ?? 'Can’t show this PDF.'));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bytes]);

  useEffect(() => {
    if (!doc) return;
    let alive = true;
    setBusy(true);
    (async () => {
      const pg = await doc.getPage(page + 1);
      const base = pg.getViewport({ scale: 1 });
      const vp = pg.getViewport({ scale: Math.min(2, 1200 / base.width) });
      const canvas = makeCanvas(vp.width, vp.height);
      await pg.render({ canvas, viewport: vp, background: 'white' }).promise;
      pg.cleanup();
      if (!alive) return;
      canvas.className = 'viewer-canvas';
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', `Page ${page + 1}`);
      holder.current?.replaceChildren(canvas);
      setSize({ w: base.width, h: base.height });
      setBusy(false);
    })().catch(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
  }, [doc, page]);

  if (error)
    return (
      <div className="note err" role="alert">
        {error}
      </div>
    );

  return (
    <div className="viewer">
      <div className="viewer-bar">
        <button type="button" className="icon-btn" disabled={page <= 0} onClick={() => onPage(page - 1)} aria-label="Previous page" title="Previous page">
          <ChevronLeft size={17} />
        </button>
        <span className="viewer-count" aria-live="polite">
          Page {page + 1} of {count || '…'}
        </span>
        <button type="button" className="icon-btn" disabled={page >= count - 1} onClick={() => onPage(page + 1)} aria-label="Next page" title="Next page">
          <ChevronRight size={17} />
        </button>
      </div>
      <div className="viewer-frame">
        <div className="viewer-stage" style={{ aspectRatio: `${size.w} / ${size.h}` }}>
          <div ref={holder} className="viewer-holder" />
          {busy && <Loader2 size={20} className="spin viewer-spin" aria-label="Loading page" />}
          {!busy && children?.(size)}
        </div>
      </div>
    </div>
  );
}
