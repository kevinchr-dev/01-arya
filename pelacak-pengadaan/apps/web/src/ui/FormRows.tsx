import type { ReactNode } from 'react';

/** Baris form: label di kiri, isian di kanan. error = elemen pesan yang sudah terhubung lewat aria-describedby. */
export function FormLine({
  label,
  error,
  children,
}: {
  label: string;
  error?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="form-line-wrap">
      <label className="form-line">
        <span>{label}</span>
        {children}
      </label>
      {error}
    </div>
  );
}

/** Baris form bertumpuk: label kecil di atas, isian lebar di bawah. */
export function FormStack({
  label,
  error,
  children,
}: {
  label: string;
  error?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="form-line-wrap">
      <label className="form-stack">
        <span className="form-label">{label}</span>
        {children}
      </label>
      {error}
    </div>
  );
}
