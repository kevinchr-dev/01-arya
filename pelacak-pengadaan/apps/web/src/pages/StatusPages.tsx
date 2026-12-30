import { Link } from 'react-router';
import { Button, EmptyState } from '../ui/index.ts';

export function NotFoundPage() {
  return (
    <main className="auth-page">
      <EmptyState
        title="Alamat tidak ditemukan"
        text="Periksa lagi alamatnya."
        action={<Link to="/">Ke halaman utama</Link>}
      />
    </main>
  );
}

export function LoadingPage() {
  return (
    <main className="auth-page" aria-busy="true">
      <p className="auth-text" role="status">
        Memuat…
      </p>
    </main>
  );
}

export function ErrorPage({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <main className="auth-page">
      <EmptyState
        title="Tidak bisa memuat halaman"
        text={message}
        action={
          <Button variant="primary" onClick={onRetry}>
            Coba lagi
          </Button>
        }
      />
    </main>
  );
}

export function NoAccessPage() {
  return (
    <EmptyState
      title="Anda tidak punya izin untuk halaman ini"
      text="Minta admin menambahkan izin yang diperlukan."
    />
  );
}
