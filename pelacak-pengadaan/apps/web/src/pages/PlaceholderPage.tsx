import { EmptyState } from '../ui/index.ts';

/** Halaman yang isinya dibuat di tahap berikutnya. */
export function PlaceholderPage({ title }: { title: string }) {
  return (
    <>
      <div className="page-head">
        <h1 className="page-title">{title}</h1>
      </div>
      <EmptyState title="Halaman ini sedang disiapkan" text="Isinya belum tersedia di versi ini." />
    </>
  );
}
