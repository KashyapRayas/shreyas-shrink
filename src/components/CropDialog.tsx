import { X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { CENTER, type Focus } from '../lib/crop';
import { Segmented } from './ui';

/** Image URL for the editor: the list thumbnail when there is one, otherwise decode (iPhone HEIC etc.). */
function usePreview(file: File, thumb?: string) {
  const [url, setUrl] = useState<string | undefined>(thumb);
  useEffect(() => {
    if (thumb) return setUrl(thumb);
    let made: string | undefined;
    let cancelled = false;
    (async () => {
      const { decodeImageFile, drawScaled, encodeCanvas, release } = await import('../lib/canvas');
      const dec = await decodeImageFile(file);
      const s = Math.min(1, 1600 / Math.max(dec.width, dec.height));
      const c = drawScaled(dec.source, dec.width, dec.height, Math.round(dec.width * s), Math.round(dec.height * s));
      release(dec.source);
      const blob = await encodeCanvas(c, 'image/jpeg', 0.85);
      release(c);
      if (cancelled) return;
      made = URL.createObjectURL(blob);
      setUrl(made);
    })().catch(() => setUrl(undefined));
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [file, thumb]);
  return url;
}

const STOPS = [0, 0.5, 1];

export function CropDialog({
  file,
  thumb,
  size,
  focus,
  others,
  onSave,
  onClose,
}: {
  file: File;
  thumb?: string;
  /** output width × height */
  size: [number, number];
  focus?: Focus;
  /** how many other photos the position could also apply to */
  others: number;
  onSave: (f: Focus, all: boolean) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const url = usePreview(file, thumb);
  const [nat, setNat] = useState<[number, number] | null>(null);
  const [f, setF] = useState<Focus>(focus ?? CENTER);
  const latest = useRef(f); // what Save hands back, even if clicked before a re-render
  latest.current = f;
  const drag = useRef<{ x: number; y: number; f: Focus } | null>(null);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const [w, h] = size;
  const target = w / h;
  const img = nat ? nat[0] / nat[1] : target;
  // Frame size as a share of the picture. One side always fills, so the picture only slides one way.
  const fw = target >= img ? 1 : target / img;
  const fh = target >= img ? img / target : 1;
  const axis: 'x' | 'y' | null = fw < 0.995 ? 'x' : fh < 0.995 ? 'y' : null;

  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const move = (patch: Partial<Focus>) => {
    const next = { x: clamp(patch.x ?? latest.current.x), y: clamp(patch.y ?? latest.current.y) };
    latest.current = next;
    setF(next);
  };

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!axis) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, f };
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const box = wrapRef.current?.getBoundingClientRect();
    if (!d || !box) return;
    if (axis === 'x') move({ x: d.f.x + (e.clientX - d.x) / (box.width * (1 - fw)) });
    if (axis === 'y') move({ y: d.f.y + (e.clientY - d.y) / (box.height * (1 - fh)) });
  };
  const onUp = () => {
    drag.current = null;
  };
  const onKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    const k = e.key;
    if (axis === 'x' && (k === 'ArrowLeft' || k === 'ArrowRight')) move({ x: f.x + (k === 'ArrowLeft' ? -step : step) });
    else if (axis === 'y' && (k === 'ArrowUp' || k === 'ArrowDown')) move({ y: f.y + (k === 'ArrowUp' ? -step : step) });
    else return;
    e.preventDefault();
  };

  const value = axis ? f[axis] : 0.5;
  const nearest = STOPS.find((s) => Math.abs(s - value) < 0.01);
  const labels = axis === 'y' ? ['Top', 'Middle', 'Bottom'] : ['Left', 'Center', 'Right'];

  return (
    <dialog
      ref={ref}
      className="help crop"
      aria-labelledby="crop-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) ref.current?.close();
      }}
    >
      <div className="help-inner">
        <button type="button" className="icon-btn help-close" aria-label="Close" onClick={() => ref.current?.close()}>
          <X size={16} />
        </button>
        <p className="kicker crop-kicker" title={file.name}>
          {file.name}
        </p>
        <h2 id="crop-title" className="help-title">
          Pick what stays.
        </h2>
        <p className="help-text">
          {axis
            ? `The photo will be ${w} × ${h} px, so some of it gets cut off. Drag it to choose the part you keep.`
            : `This photo already has the right shape for ${w} × ${h} px. Nothing gets cut off.`}
        </p>

        <div className="crop-stage">
          {url ? (
            <div
              ref={wrapRef}
              className={`crop-wrap${axis ? ` can-${axis}` : ''}`}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
            >
              <img src={url} alt="" draggable={false} onLoad={(e) => setNat([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])} />
              <div
                className="crop-frame"
                tabIndex={axis ? 0 : -1}
                role={axis ? 'slider' : undefined}
                aria-label={axis ? 'Crop position. Use the arrow keys to move it.' : undefined}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(value * 100)}
                aria-orientation={axis === 'y' ? 'vertical' : 'horizontal'}
                onKeyDown={onKey}
                style={{
                  width: `${fw * 100}%`,
                  height: `${fh * 100}%`,
                  left: `${(1 - fw) * f.x * 100}%`,
                  top: `${(1 - fh) * f.y * 100}%`,
                }}
              >
                <span className="crop-thirds" />
                <span className="crop-size">
                  {w} × {h}
                </span>
              </div>
            </div>
          ) : (
            <div className="muted">Loading the photo…</div>
          )}
        </div>

        {axis && (
          <div className="crop-snap">
            <Segmented
              label="Crop position"
              value={nearest === undefined ? 'custom' : String(nearest)}
              onChange={(v) => move({ [axis]: +v })}
              options={STOPS.map((s, i) => ({ value: String(s), label: labels[i] }))}
            />
          </div>
        )}

        <div className="help-foot">
          {axis && others > 0 ? (
            <button type="button" className="btn btn-quiet crop-all" onClick={() => onSave(latest.current, true)}>
              {others === 1 ? 'Use for both photos' : `Use for all ${others + 1} photos`}
            </button>
          ) : (
            <span />
          )}
          <div className="help-nav">
            <button type="button" className="btn btn-quiet" onClick={() => ref.current?.close()}>
              Cancel
            </button>
            <button type="button" className="btn btn-ink" onClick={() => (axis ? onSave(latest.current, false) : ref.current?.close())} autoFocus>
              {axis ? 'Save' : 'Got it'}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
