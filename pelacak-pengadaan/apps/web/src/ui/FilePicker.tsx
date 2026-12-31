import { useEffect, useId, useRef, useState } from 'react';
import { formatBytes } from '@pelacak/shared';

/**
 * Bukti: banyak file, pilih dari perangkat (termasuk kamera di HP), tarik ke kotak, atau paste screenshot.
 * Paste ditangkap di seluruh lembar selama komponen ini tampil.
 */
export function FilePicker({
  files,
  onChange,
  maxMb,
  error,
  hint,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  maxMb: number;
  error?: string | undefined;
  hint?: string | undefined;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const current = useRef(files);
  current.current = files;

  const add = (list: FileList | File[]) => {
    const incoming = [...list].map((f, i) =>
      // Screenshot yang di-paste tidak punya nama yang berarti.
      f.name && f.name !== 'image.png'
        ? f
        : new File([f], `screenshot-${Date.now()}-${i + 1}.png`, { type: f.type }),
    );
    if (incoming.length) onChange([...current.current, ...incoming]);
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const pasted = [...(e.clipboardData?.files ?? [])];
      if (pasted.length) {
        e.preventDefault();
        add(pasted);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  const tooBig = files.filter((f) => f.size > maxMb * 1024 * 1024);
  const describedBy = [error ? `${id}-error` : '', hint ? `${id}-hint` : '', tooBig.length ? `${id}-big` : '']
    .filter(Boolean)
    .join(' ');

  return (
    <div className="file-picker">
      <div
        className={over ? 'form-group file-drop is-over' : 'form-group file-drop'}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          add(e.dataTransfer.files);
        }}
      >
        <button
          type="button"
          className="link-btn file-add"
          onClick={() => input.current?.click()}
          aria-describedby={describedBy || undefined}
        >
          Tambah foto atau file
        </button>
        <span className="file-sub">Bisa juga paste screenshot</span>
        <input
          ref={input}
          type="file"
          multiple
          className="visually-hidden"
          tabIndex={-1}
          aria-hidden="true"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx"
          onChange={(e) => {
            if (e.target.files) add(e.target.files);
            e.target.value = '';
          }}
        />
        {files.length > 0 && (
          <ul className="file-list" aria-label="File terpilih">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="file-item">
                <span className="file-name">{f.name}</span>
                <span className="file-size">{formatBytes(f.size)}</span>
                <button
                  type="button"
                  className="link-btn"
                  aria-label={`Hapus ${f.name} dari pilihan`}
                  onClick={() => onChange(files.filter((_, j) => j !== i))}
                >
                  Hapus
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {hint && (
        <p id={`${id}-hint`} className="form-note">
          {hint}
        </p>
      )}
      {tooBig.length > 0 && (
        <p id={`${id}-big`} className="field-error">
          {tooBig.map((f) => f.name).join(', ')} lebih dari {maxMb} MB. Perkecil atau pilih file lain.
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}
