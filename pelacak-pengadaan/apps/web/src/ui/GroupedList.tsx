import type { ReactNode } from 'react';

export function GroupedList({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section>
      {title && <h2 className="group-title">{title}</h2>}
      <ul className="group">{children}</ul>
    </section>
  );
}

export function Row({ label, value, tone }: { label: ReactNode; value?: ReactNode; tone?: 'late' }) {
  return (
    <li className="row">
      <span className="row-label">{label}</span>
      {value !== undefined && (
        <span className={tone === 'late' ? 'row-value is-late' : 'row-value'}>{value}</span>
      )}
    </li>
  );
}
