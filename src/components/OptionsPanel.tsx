import { ChevronRight, FileText, Image as ImageIcon, Palette, Printer } from 'lucide-react';
import { useState } from 'react';
import type { Options, ResizeMode } from '../lib/types';
import { Segmented } from './ui';

function summary(o: Options): string {
  const parts: string[] = [];
  if (o.resize.mode === 'percent') parts.push(`${o.resize.percent}% size`);
  if (o.resize.mode === 'fit') parts.push(`fit ${o.resize.width ?? '–'}×${o.resize.height ?? '–'}`);
  if (o.resize.mode === 'exact') parts.push(`${o.resize.width ?? 'auto'}×${o.resize.height ?? 'auto'}px`);
  if (o.imageFormat !== 'auto') parts.push(o.imageFormat.toUpperCase());
  if (o.grayscale) parts.push('black & white');
  if (o.dpi) parts.push(`${o.dpi} DPI`);
  if (o.pdfMethod === 'keepText') parts.push('keep PDF text');
  if (o.pdfMethod === 'flatten') parts.push('smallest PDF');
  return parts.length ? parts.join(' · ') : 'Recommended settings';
}

export function OptionsPanel({ value, onChange }: { value: Options; onChange: (o: Options) => void }) {
  const [open, setOpen] = useState(false);
  const set = (patch: Partial<Options>) => onChange({ ...value, ...patch });
  const setResize = (patch: Partial<Options['resize']>) => set({ resize: { ...value.resize, ...patch } });
  const r = value.resize;

  return (
    <div className="section" style={{ padding: 0 }}>
      <button type="button" className="disclosure" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight size={16} className="chev" />
        More options
        <span className="summary">{summary(value)}</span>
      </button>
      {open && (
        <div className="options">
          {/* ---------- dimensions */}
          <div>
            <div className="opt-label">
              <ImageIcon size={15} /> Picture dimensions <span className="unit">(photos only)</span>
            </div>
            <p className="opt-help">Smaller width and height means a smaller file. Leave it on “Keep” and we’ll shrink only if needed to hit your size.</p>
            <Segmented<ResizeMode>
              label="Picture dimensions"
              value={r.mode}
              onChange={(mode) => setResize({ mode })}
              options={[
                { value: 'none', label: 'Keep' },
                { value: 'percent', label: 'By percentage' },
                { value: 'fit', label: 'Fit within' },
                { value: 'exact', label: 'Exact size' },
              ]}
            />
            {r.mode === 'percent' && (
              <div className="row" style={{ marginTop: 12 }}>
                <input
                  className="slider"
                  type="range"
                  min={5}
                  max={100}
                  step={5}
                  value={r.percent}
                  onChange={(e) => setResize({ percent: +e.target.value })}
                  aria-label="Percentage of original size"
                />
                <strong>{r.percent}%</strong>
                <span className="unit">of the original width and height</span>
              </div>
            )}
            {(r.mode === 'fit' || r.mode === 'exact') && (
              <div className="row" style={{ marginTop: 12 }}>
                <label className="row" style={{ gap: 6 }}>
                  <span className="unit">Width</span>
                  <input
                    className="input num"
                    type="number"
                    min={1}
                    value={r.width ?? ''}
                    placeholder="auto"
                    onChange={(e) => setResize({ width: e.target.value ? Math.max(1, +e.target.value) : null })}
                  />
                </label>
                <span className="unit">×</span>
                <label className="row" style={{ gap: 6 }}>
                  <span className="unit">Height</span>
                  <input
                    className="input num"
                    type="number"
                    min={1}
                    value={r.height ?? ''}
                    placeholder="auto"
                    onChange={(e) => setResize({ height: e.target.value ? Math.max(1, +e.target.value) : null })}
                  />
                </label>
                <span className="unit">pixels</span>
                {r.mode === 'exact' && (
                  <label className="check" style={{ marginLeft: 6 }}>
                    <input type="checkbox" checked={r.keepRatio} onChange={(e) => setResize({ keepRatio: e.target.checked })} />
                    Keep proportions
                  </label>
                )}
              </div>
            )}
            {r.mode === 'fit' && (
              <div className="chips" style={{ marginTop: 10 }}>
                {[2000, 1600, 1280, 1024, 800, 600].map((px) => (
                  <button
                    key={px}
                    type="button"
                    className="chip"
                    style={{ height: 30, fontSize: 13 }}
                    aria-pressed={r.width === px && r.height === px}
                    onClick={() => setResize({ width: px, height: px })}
                  >
                    {px}px
                  </button>
                ))}
              </div>
            )}
            {r.mode === 'exact' && r.keepRatio && (
              <p className="opt-help" style={{ marginTop: 8 }}>
                With “Keep proportions” on, the width is used and the height follows (enter only a height to do it the other way round).
              </p>
            )}
          </div>

          {/* ---------- format */}
          <div>
            <div className="opt-label">
              <ImageIcon size={15} /> Save photos as
            </div>
            <p className="opt-help">JPG works everywhere and is smallest for photos and scans. PNG keeps transparency but can’t go as small.</p>
            <Segmented
              label="Photo format"
              value={value.imageFormat}
              onChange={(imageFormat) => set({ imageFormat })}
              options={[
                { value: 'auto', label: 'JPG (recommended)' },
                { value: 'png', label: 'PNG' },
                { value: 'webp', label: 'WebP' },
              ]}
            />
          </div>

          {/* ---------- pdf */}
          <div>
            <div className="opt-label">
              <FileText size={15} /> PDF compression
            </div>
            <p className="opt-help">
              “Auto” keeps text selectable when it can, and only turns pages into images if that’s the only way to reach your size.
            </p>
            <Segmented
              label="PDF method"
              value={value.pdfMethod}
              onChange={(pdfMethod) => set({ pdfMethod })}
              options={[
                { value: 'auto', label: 'Auto (recommended)' },
                { value: 'keepText', label: 'Always keep text' },
                { value: 'flatten', label: 'Smallest' },
              ]}
            />
          </div>

          {/* ---------- colour */}
          <div>
            <div className="opt-label">
              <Palette size={15} /> Colour
            </div>
            <label className="check">
              <input type="checkbox" checked={value.grayscale} onChange={(e) => set({ grayscale: e.target.checked })} />
              Convert to black &amp; white <span className="unit">— great for scanned documents, makes files smaller</span>
            </label>
          </div>

          {/* ---------- dpi */}
          <div>
            <div className="opt-label">
              <Printer size={15} /> Print resolution (DPI) <span className="unit">(JPG only)</span>
            </div>
            <p className="opt-help">Some forms ask for a specific DPI. This only changes the label inside the file, not its size.</p>
            <Segmented
              label="DPI"
              value={String(value.dpi ?? 'none')}
              onChange={(v) => set({ dpi: v === 'none' ? null : +v })}
              options={[
                { value: 'none', label: 'Don’t change' },
                { value: '72', label: '72' },
                { value: '150', label: '150' },
                { value: '200', label: '200' },
                { value: '300', label: '300' },
              ]}
            />
          </div>
        </div>
      )}
    </div>
  );
}
