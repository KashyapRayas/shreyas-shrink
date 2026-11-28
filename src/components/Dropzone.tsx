import { Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export function Dropzone({
  onFiles,
  accept,
  compact,
  title,
  hint,
}: {
  onFiles: (files: File[]) => void;
  accept: string;
  compact?: boolean;
  title: string;
  hint: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);

  // Paste screenshots / copied files straight in (Ctrl/Cmd + V).
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length) onFiles(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [onFiles]);

  return (
    <div
      className={`dropzone${drag ? ' drag' : ''}${compact ? ' compact' : ''}`}
      role="button"
      tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          input.current?.click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        const files = Array.from(e.dataTransfer.files);
        if (files.length) onFiles(files);
      }}
    >
      <div className="dz-icon">
        <Upload size={compact ? 18 : 20} strokeWidth={2} />
      </div>
      {compact ? (
        <div style={{ textAlign: 'left' }}>
          <div style={{ fontWeight: 500, fontSize: 14 }}>Add more files</div>
          <div className="dz-hint">Click, drag files here, or paste</div>
        </div>
      ) : (
        <>
          <div className="dz-title">{title}</div>
          <div className="dz-hint">{hint}</div>
          <span className="btn btn-primary" style={{ marginTop: 6 }}>
            Choose files
          </span>
        </>
      )}
      <input
        ref={input}
        type="file"
        multiple
        accept={accept}
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </div>
  );
}
