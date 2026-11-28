import { useState, type ReactNode } from 'react';

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode }[];
  label: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const PRESETS = [
  { label: '100 KB', bytes: 100_000 },
  { label: '200 KB', bytes: 200_000 },
  { label: '500 KB', bytes: 500_000 },
  { label: '1 MB', bytes: 1_000_000 },
  { label: '2 MB', bytes: 2_000_000 },
  { label: '5 MB', bytes: 5_000_000 },
  { label: '10 MB', bytes: 10_000_000 },
];

/** Pick a maximum file size. null = no limit ("just make it smaller"). */
export function SizePicker({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  const isPreset = value === null || PRESETS.some((p) => p.bytes === value);
  const [custom, setCustom] = useState(!isPreset);
  const [unit, setUnit] = useState<'KB' | 'MB'>(value && value < 1_000_000 ? 'KB' : 'MB');
  const mult = unit === 'KB' ? 1000 : 1_000_000;
  const shown = value ? +(value / mult).toFixed(2) : '';

  return (
    <div>
      <div className="chips">
        {PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            className="chip"
            aria-pressed={!custom && value === p.bytes}
            onClick={() => {
              setCustom(false);
              onChange(p.bytes);
            }}
          >
            {p.label}
          </button>
        ))}
        <button type="button" className="chip" aria-pressed={custom} onClick={() => setCustom(true)}>
          Other size…
        </button>
        <button
          type="button"
          className="chip"
          aria-pressed={!custom && value === null}
          onClick={() => {
            setCustom(false);
            onChange(null);
          }}
        >
          No limit — just smaller
        </button>
      </div>
      {custom && (
        <div className="custom-size">
          <label className="sr-only" htmlFor="custom-size">
            Maximum size
          </label>
          <input
            id="custom-size"
            className="input num"
            type="number"
            min={1}
            step="any"
            inputMode="decimal"
            placeholder="e.g. 750"
            autoFocus
            value={shown}
            onChange={(e) => {
              const n = parseFloat(e.target.value);
              onChange(Number.isFinite(n) && n > 0 ? Math.round(n * mult) : null);
            }}
          />
          <select
            className="select"
            aria-label="Unit"
            value={unit}
            onChange={(e) => {
              const u = e.target.value as 'KB' | 'MB';
              const nm = u === 'KB' ? 1000 : 1_000_000;
              if (value) onChange(Math.round((value / mult) * nm));
              setUnit(u);
            }}
          >
            <option>KB</option>
            <option>MB</option>
          </select>
          <span className="unit">maximum per file</span>
        </div>
      )}
    </div>
  );
}
