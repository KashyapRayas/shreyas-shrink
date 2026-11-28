import { ChevronRight, Crop, Image as ImageIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { defaultOptions, type Options, type ResizeMode } from '../lib/types';
import { Segmented, Switch } from './ui';

function summary(o: Options): string {
  const parts: string[] = [];
  if (o.resize.mode === 'percent') parts.push(`${o.resize.percent}%`);
  if (o.resize.mode === 'fit') parts.push(`max ${o.resize.width ?? '–'}×${o.resize.height ?? '–'}`);
  if (o.resize.mode === 'exact') parts.push(`${o.resize.width ?? 'auto'}×${o.resize.height ?? 'auto'}`);
  if (o.resize.mode === 'crop') parts.push(`crop ${o.resize.width ?? '–'}×${o.resize.height ?? '–'}`);
  if (o.imageFormat !== 'auto') parts.push(o.imageFormat.toUpperCase());
  if (o.pdfMethod === 'keepText') parts.push('keep PDF text');
  if (o.pdfMethod === 'flatten') parts.push('smallest PDF');
  if (o.grayscale) parts.push('black & white');
  if (o.dpi) parts.push(`${o.dpi} DPI`);
  return parts.join(' · ') || 'Default';
}

export function Setting({ name, children, inline }: { name: string; children: ReactNode; inline?: boolean }) {
  return (
    <div className={`setting${inline ? ' inline' : ''}`}>
      <div className="setting-name">{name}</div>
      <div className={`setting-control${inline ? ' inline' : ''}`}>{children}</div>
    </div>
  );
}

export interface CropPhoto {
  id: string;
  name: string;
  thumb?: string;
  focus?: { x: number; y: number };
}

/** Each photo shown at the crop shape, so she can see what will stay and tap to change it. */
function CropPhotos({ photos, size, onCrop }: { photos: CropPhoto[]; size: [number, number]; onCrop: (id: string) => void }) {
  if (photos.length === 0) return <span className="muted">Add photos above, then pick what stays in each one here.</span>;
  const ratio = size[0] / size[1];
  const h = 72;
  const w = Math.round(Math.min(132, Math.max(48, h * ratio)));
  return (
    <div className="crop-photos">
      <div className="crop-photos-title">Pick what stays</div>
      <ul>
        {photos.map((p) => (
          <li key={p.id}>
            <button type="button" className="crop-photo" onClick={() => onCrop(p.id)} title={`Adjust crop for ${p.name}`}>
              <span className="crop-photo-img" style={{ width: w, height: Math.round(w / ratio) }}>
                {p.thumb ? (
                  <img
                    src={p.thumb}
                    alt=""
                    style={{ objectPosition: `${(p.focus?.x ?? 0.5) * 100}% ${(p.focus?.y ?? 0.5) * 100}%` }}
                  />
                ) : (
                  <ImageIcon size={18} />
                )}
              </span>
              <span className="crop-photo-name">{p.name}</span>
              <span className="crop-photo-action">
                <Crop size={12} /> Adjust
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function OptionsPanel({
  value,
  onChange,
  photos = [],
  onCrop,
}: {
  value: Options;
  onChange: (o: Options) => void;
  /** photos in the list, for the crop picker */
  photos?: CropPhoto[];
  onCrop?: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const set = (patch: Partial<Options>) => onChange({ ...value, ...patch });
  const setResize = (patch: Partial<Options['resize']>) => set({ resize: { ...value.resize, ...patch } });
  const r = value.resize;
  const isDefault = summary(value) === 'Default';

  const num = (v: number | null, key: 'width' | 'height') => (
    <input
      className="input num"
      type="number"
      min={1}
      value={v ?? ''}
      placeholder="auto"
      aria-label={key}
      onChange={(e) => setResize({ [key]: e.target.value ? Math.max(1, +e.target.value) : null })}
    />
  );

  return (
    <div className="block" style={{ padding: 0 }}>
      <button type="button" className="disclosure" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight size={15} className="chev" />
        Settings
        <span className="summary">{summary(value)}</span>
      </button>
      {open && (
        <div className="settings">
          <Setting name="Photo size">
            <Segmented<ResizeMode>
              label="Photo size"
              value={r.mode}
              onChange={(mode) => setResize({ mode })}
              options={[
                { value: 'none', label: 'Auto' },
                { value: 'percent', label: 'Percent' },
                { value: 'fit', label: 'Max width/height' },
                { value: 'exact', label: 'Exact' },
                { value: 'crop', label: 'Crop' },
              ]}
            />
            {r.mode === 'none' && <span className="muted">Made smaller only if needed to fit.</span>}
            {r.mode === 'percent' && (
              <div className="row">
                <input
                  className="slider"
                  type="range"
                  min={5}
                  max={100}
                  step={5}
                  value={r.percent}
                  onChange={(e) => setResize({ percent: +e.target.value })}
                  aria-label="Percent of original"
                />
                <strong>{r.percent}%</strong>
              </div>
            )}
            {r.mode === 'crop' && <span className="muted">Cuts every photo to this exact size, like a square profile photo.</span>}
            {(r.mode === 'fit' || r.mode === 'exact' || r.mode === 'crop') && (
              <div className="row">
                {num(r.width, 'width')}
                <span className="muted">×</span>
                {num(r.height, 'height')}
                <span className="muted">px</span>
                {r.mode === 'exact' && (
                  <label className="check">
                    <input type="checkbox" checked={r.keepRatio} onChange={(e) => setResize({ keepRatio: e.target.checked })} />
                    Keep proportions
                  </label>
                )}
              </div>
            )}
            {r.mode === 'exact' && !r.keepRatio && r.width && r.height && (
              <span className="muted">Photos get stretched to fit. To trim them instead, choose Crop.</span>
            )}
            {r.mode === 'crop' && (!r.width || !r.height) && <span className="muted">Enter both a width and a height.</span>}
            {r.mode === 'crop' && r.width && r.height && onCrop && (
              <CropPhotos photos={photos} size={[r.width, r.height]} onCrop={onCrop} />
            )}
          </Setting>

          <Setting name="Photo format">
            <Segmented
              label="Photo format"
              value={value.imageFormat}
              onChange={(imageFormat) => set({ imageFormat })}
              options={[
                { value: 'auto', label: 'JPG' },
                { value: 'png', label: 'PNG' },
                { value: 'webp', label: 'WebP' },
              ]}
            />
          </Setting>

          <Setting name="PDFs">
            <Segmented
              label="PDFs"
              value={value.pdfMethod}
              onChange={(pdfMethod) => set({ pdfMethod })}
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'keepText', label: 'Keep text' },
                { value: 'flatten', label: 'Smallest' },
              ]}
            />
            <span className="muted">
              {value.pdfMethod === 'auto' && 'Keeps text searchable when it can.'}
              {value.pdfMethod === 'keepText' && 'Text stays searchable. May not reach small sizes.'}
              {value.pdfMethod === 'flatten' && 'Pages become images. Text won’t be searchable.'}
            </span>
          </Setting>

          <Setting name="Black & white" inline>
            <Switch checked={value.grayscale} onChange={(grayscale) => set({ grayscale })} label="Black and white" />
            <span className="muted">Good for scans. Smaller files.</span>
          </Setting>

          <Setting name="DPI" inline>
            <Segmented
              label="DPI"
              value={String(value.dpi ?? 'none')}
              onChange={(v) => set({ dpi: v === 'none' ? null : +v })}
              options={[
                { value: 'none', label: 'Off' },
                { value: '150', label: '150' },
                { value: '200', label: '200' },
                { value: '300', label: '300' },
              ]}
            />
            <span className="muted">JPG only</span>
          </Setting>

          {!isDefault && (
            <div style={{ padding: '4px 0 10px' }}>
              <button type="button" className="btn btn-quiet" style={{ paddingLeft: 0 }} onClick={() => onChange({ ...defaultOptions, targetBytes: value.targetBytes })}>
                Reset settings
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
