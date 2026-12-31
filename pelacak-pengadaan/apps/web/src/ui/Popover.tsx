import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

/**
 * Tombol yang membuka panel kecil di bawahnya. Ditutup dengan Escape, tombol Tutup, atau klik di luar;
 * fokus kembali ke tombol asal.
 */
export function Popover({
  trigger,
  title,
  children,
  triggerClassName = 'link-btn',
  closeOnSelect = false,
}: {
  trigger: ReactNode;
  title: string;
  children: ReactNode;
  triggerClassName?: string;
  /** Menu tindakan: klik pada tombol di dalam panel menutup panel (tindakannya membuka lembar sendiri). */
  closeOnSelect?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
    const close = (returnFocus: boolean) => {
      setOpen(false);
      if (returnFocus) button.current?.focus();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close(true);
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!panel.current?.contains(target) && !button.current?.contains(target)) close(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  return (
    <div className="popover-anchor">
      <button
        ref={button}
        type="button"
        className={triggerClassName}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        {trigger}
      </button>
      {open && (
        <div
          ref={panel}
          id={id}
          className="popover"
          role="dialog"
          aria-label={title}
          tabIndex={-1}
          onClick={(e) => {
            if (closeOnSelect && (e.target as HTMLElement).closest('.popover-body button')) setOpen(false);
          }}
        >
          <div className="popover-head">
            <strong>{title}</strong>
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                setOpen(false);
                button.current?.focus();
              }}
            >
              Tutup
            </button>
          </div>
          <div className="popover-body">{children}</div>
        </div>
      )}
    </div>
  );
}
