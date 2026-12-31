import { useEffect, useRef, type ReactNode } from 'react';

/**
 * Lembar di atas halaman. Memakai <dialog> asli: fokus terkunci di dalamnya, Escape memanggil onClose,
 * dan fokus kembali ke tombol asal saat ditutup. Menutup lembar yang isiannya belum disimpan diputuskan
 * oleh pemanggil lewat onClose (lihat useLeaveGuard).
 */
const FOCUSABLE =
  'input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), ' +
  'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

export function Sheet({
  label,
  onClose,
  children,
  wide = false,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const d = ref.current!;
    const opener = document.activeElement as HTMLElement | null;
    if (!d.open) d.showModal();
    document.documentElement.classList.add('sheet-open');
    const onCancel = (e: Event) => {
      e.preventDefault();
      close.current();
    };
    d.addEventListener('cancel', onCancel);
    // Isi lembar sering berganti setelah dibuka (memuat lalu form). Elemen yang sedang fokus ikut terbuang dan fokus
    // jatuh ke <body>, sehingga pengguna keyboard harus mulai lagi dari awal halaman. Kembalikan ke elemen pertama
    // yang bisa difokus di lembar, seperti pilihan showModal(). Fokus yang ada di tempat lain tidak diambil.
    const refocus = () => {
      if (!d.open || (document.activeElement && document.activeElement !== document.body)) return;
      const first = d.querySelector<HTMLElement>(FOCUSABLE);
      (first ?? d).focus();
    };
    const watch = new MutationObserver(refocus);
    watch.observe(d, { childList: true, subtree: true });
    return () => {
      watch.disconnect();
      d.removeEventListener('cancel', onCancel);
      document.documentElement.classList.remove('sheet-open');
      if (d.open) d.close();
      opener?.focus?.();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={wide ? 'sheet sheet-wide' : 'sheet'}
      aria-label={label}
      tabIndex={-1}
      onPointerDown={(e) => {
        // Klik di latar gelap (di luar isi lembar) sama dengan Batal.
        if (e.target === ref.current) close.current();
      }}
    >
      <div className="sheet-body">{children}</div>
    </dialog>
  );
}

/** Baris atas lembar: Batal, judul, Simpan. */
export function SheetBar({
  title,
  onCancel,
  action,
}: {
  title: string;
  onCancel: () => void;
  action?: ReactNode;
}) {
  return (
    <div className="form-bar">
      <button type="button" className="link-btn form-cancel" onClick={onCancel}>
        Batal
      </button>
      <h2 className="form-title">{title}</h2>
      <div className="form-bar-action">{action}</div>
    </div>
  );
}

/** Pertanyaan sebelum membuang isian yang belum disimpan. */
export function DiscardPrompt({ onStay, onLeave }: { onStay: () => void; onLeave: () => void }) {
  return (
    <div className="notice notice-warn discard" role="alertdialog" aria-label="Isian belum disimpan">
      <span>Isian belum disimpan. Tutup dan buang isiannya?</span>
      <span className="discard-actions">
        <button type="button" className="link-btn" onClick={onStay} autoFocus>
          Lanjut mengisi
        </button>
        <button type="button" className="link-btn is-danger" onClick={onLeave}>
          Buang
        </button>
      </span>
    </div>
  );
}
