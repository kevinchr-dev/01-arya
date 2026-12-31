import { useEffect, useId, type CSSProperties, type ReactNode } from 'react';
import { useBlocker } from 'react-router';
import { Button, DiscardPrompt, EmptyState } from '../../ui/index.ts';

/**
 * Kerangka satu halaman admin (gambar 10 sampai 16): judul, tombol tambah, Simpan, tabel, catatan kaki.
 * Semua perubahan disimpan sekaligus. Pindah halaman dengan isian yang belum disimpan meminta konfirmasi.
 */
export function AdminFrame({
  title,
  addLabel,
  onAdd,
  extraActions,
  onSave,
  saving,
  dirty,
  message,
  notes,
  loading,
  failed,
  toolbar,
  children,
}: {
  title: ReactNode;
  addLabel?: string;
  onAdd?: () => void;
  extraActions?: ReactNode;
  onSave: () => void;
  saving: boolean;
  dirty: boolean;
  message: string | null;
  notes: ReactNode[];
  loading: boolean;
  failed: boolean;
  toolbar?: ReactNode;
  children: ReactNode;
}) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  return (
    <div className="admin-page">
      <header className="page-head admin-head">
        <h1 className="page-title">{title}</h1>
        <div className="admin-actions">
          {extraActions}
          {onAdd && addLabel && (
            <Button onClick={onAdd} disabled={loading || failed}>
              {addLabel}
            </Button>
          )}
          <Button
            variant="primary"
            onClick={onSave}
            disabled={saving || loading || failed}
            aria-disabled={!dirty}
          >
            {saving ? 'Menyimpan…' : 'Simpan'}
          </Button>
        </div>
      </header>
      {blocker.state === 'blocked' && (
        <DiscardPrompt onStay={() => blocker.reset()} onLeave={() => blocker.proceed()} />
      )}
      {message && (
        <p className="notice notice-error admin-message" role="alert">
          {message}
        </p>
      )}
      {toolbar && <div className="admin-toolbar">{toolbar}</div>}
      {loading ? (
        <p className="pkg-muted">Memuat…</p>
      ) : failed ? (
        <EmptyState
          title="Halaman ini belum bisa dimuat"
          text="Muat ulang halaman. Kalau masih gagal, hubungi admin."
        />
      ) : (
        children
      )}
      <div className="admin-notes">
        {notes.map((n, i) => (
          <p key={i}>{n}</p>
        ))}
        <p>Setiap perubahan tercatat di log sistem.</p>
      </div>
    </div>
  );
}

/** Tabel admin: kolom diatur lewat grid supaya header dan baris selalu sejajar. */
export function AdminTable({
  columns,
  heads,
  children,
  label,
  minWidth = 900,
}: {
  columns: string;
  heads: ReactNode[];
  children: ReactNode;
  label: string;
  minWidth?: number;
}) {
  return (
    <div className="admin-card">
      <div className="admin-scroll">
        <div
          className="admin-table"
          role="table"
          aria-label={label}
          style={{ '--cols': columns, minWidth } as CSSProperties}
        >
          <div className="admin-tr admin-thead" role="row">
            {heads.map((h, i) => (
              <div key={i} role="columnheader" className="admin-th">
                {h}
              </div>
            ))}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

export function AdminRow({
  children,
  muted,
  note,
}: {
  children: ReactNode;
  muted?: boolean;
  /** Baris kedua selebar tabel: peringatan atau error untuk baris ini. */
  note?: ReactNode;
}) {
  return (
    <div className={`admin-rowgroup${muted ? ' is-muted' : ''}`} role="rowgroup">
      <div className="admin-tr" role="row">
        {children}
      </div>
      {note && <div className="admin-row-note">{note}</div>}
    </div>
  );
}

export function Cell({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div role="cell" className={`admin-td${className ? ` ${className}` : ''}`}>
      {children}
    </div>
  );
}

type Err = string | undefined;
const errProps = (id: string, error: Err) =>
  error ? { 'aria-invalid': true as const, 'aria-describedby': id } : {};
function CellError({ id, error }: { id: string; error: Err }) {
  return error ? (
    <span id={id} className="field-error admin-cell-error">
      {error}
    </span>
  ) : null;
}

export function TextCell({
  label,
  value,
  onChange,
  error,
  disabled,
  placeholder,
  type = 'text',
  narrow,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: Err;
  disabled?: boolean;
  placeholder?: string;
  type?: 'text' | 'date' | 'email' | 'tel' | 'password' | 'time';
  narrow?: boolean;
}) {
  const id = useId();
  return (
    <Cell>
      <input
        className={`admin-input${narrow ? ' is-narrow' : ''}`}
        type={type}
        aria-label={label}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        {...errProps(id, error)}
      />
      <CellError id={id} error={error} />
    </Cell>
  );
}

export function NumberCell({
  label,
  value,
  onChange,
  error,
  placeholder,
  disabled,
  className,
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  error?: Err;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  return (
    <Cell>
      <input
        className={`admin-input is-narrow${className ? ` ${className}` : ''}`}
        type="number"
        inputMode="numeric"
        aria-label={label}
        value={value ?? ''}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        {...errProps(id, error)}
      />
      <CellError id={id} error={error} />
    </Cell>
  );
}

export function SelectCell({
  label,
  value,
  onChange,
  options,
  error,
  disabled,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  error?: Err;
  disabled?: boolean;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <Cell>
      <select
        className="admin-input"
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        {...errProps(id, error)}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <CellError id={id} error={error} />
    </Cell>
  );
}

export function SwitchCell({
  label,
  checked,
  onChange,
  disabled,
  error,
}: {
  label: string;
  checked: boolean;
  onChange?: (v: boolean) => void;
  disabled?: boolean;
  error?: Err;
}) {
  const id = useId();
  return (
    <Cell>
      <input
        type="checkbox"
        role="switch"
        className="switch"
        aria-label={label}
        checked={checked}
        disabled={disabled || !onChange}
        onChange={(e) => onChange?.(e.target.checked)}
        {...errProps(id, error)}
      />
      <CellError id={id} error={error} />
    </Cell>
  );
}

/** Tombol hapus atau pulihkan di ujung baris. Data yang sudah pernah dipakai hanya bisa dinonaktifkan. */
export function RowMenu({
  label,
  deleted,
  isNew,
  canDelete,
  onDelete,
  onRestore,
  error,
}: {
  label: string;
  deleted: boolean;
  isNew: boolean;
  canDelete: boolean;
  onDelete: () => void;
  onRestore: () => void;
  error?: Err;
}) {
  const id = useId();
  return (
    <Cell className="admin-td-menu">
      {deleted ? (
        <button type="button" className="link-btn" onClick={onRestore} aria-label={`Pulihkan ${label}`}>
          Pulihkan
        </button>
      ) : canDelete || isNew ? (
        <button
          type="button"
          className="link-btn is-danger"
          onClick={onDelete}
          aria-label={`${isNew ? 'Buang' : 'Hapus'} ${label}`}
        >
          {isNew ? 'Buang' : 'Hapus'}
        </button>
      ) : null}
      <CellError id={id} error={error} />
    </Cell>
  );
}

/** Peringatan saat menonaktifkan data yang masih dipakai paket aktif (PRD §9). */
export function inUseNote(
  name: string,
  activeUse: number,
  wasActive: boolean,
  isActive: boolean,
  what = 'paket aktif',
) {
  if (!wasActive || isActive || activeUse === 0) return null;
  return (
    <span className="admin-warn">
      {name} masih dipakai {activeUse} {what}. Yang sudah berjalan tetap memakainya; pilihan ini tidak muncul
      lagi di form baru.
    </span>
  );
}

/** Saringan "Tampilkan yang dihapus" untuk memulihkan data. */
export function ShowDeleted({
  value,
  onChange,
  count,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
  count: number;
}) {
  if (count === 0 && !value) return null;
  return (
    <label className="admin-show-deleted">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} /> Tampilkan yang
      dihapus ({count})
    </label>
  );
}

/** Kunci baris di draf: id dari database, atau kunci sementara untuk baris baru. */
let seq = 0;
export const tempKey = () => `baru-${++seq}`;
