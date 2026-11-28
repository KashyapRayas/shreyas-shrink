import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

/** Big drop area when empty; a small "Add more" link once files are in. */
export function Dropzone({
  onFiles,
  accept,
  compact,
  hint,
}: {
  onFiles: (files: File[]) => void;
  accept: string;
  compact?: boolean;
  hint: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);

  // Paste copied files or screenshots with Ctrl/Cmd + V
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length) onFiles(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [onFiles]);

  // Dropping anywhere on the page works too
  useEffect(() => {
    const over = (e: DragEvent) => {
      e.preventDefault();
      setDrag(true);
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setDrag(false);
    };
    const drop = (e: DragEvent) => {
      e.preventDefault();
      setDrag(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length) onFiles(files);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [onFiles]);

  const picker = (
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
  );

  if (compact) {
    return (
      <>
        <button type="button" className="add-more" onClick={() => input.current?.click()}>
          <Plus size={15} /> Add more
        </button>
        {picker}
      </>
    );
  }

  return (
    <div
      className={`dropzone${drag ? ' drag' : ''}`}
      role="button"
      tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          input.current?.click();
        }
      }}
    >
      <div className="dz-title">
        <span className="mouse-only">Drop files here</span>
        <span className="touch-only">Add your files</span>
      </div>
      <div className="dz-hint">{hint}</div>
      <span className="btn btn-ink">Choose files</span>
      {picker}
    </div>
  );
}
