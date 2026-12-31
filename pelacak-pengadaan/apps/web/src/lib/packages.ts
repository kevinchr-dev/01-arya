import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import type { EventFilter, PackageDetail, PackageEvents } from '@pelacak/shared';
import { api, ApiFailure, type ApiInit } from './api.ts';

export function usePackage(id: string) {
  return useQuery({ queryKey: ['package', id], queryFn: () => api<PackageDetail>(`/packages/${id}`) });
}

export function usePackageEvents(id: string, type: EventFilter, limit: number) {
  return useQuery({
    queryKey: ['package', id, 'events', type, limit],
    queryFn: () => api<PackageEvents>(`/packages/${id}/events?type=${type}&limit=${limit}`),
    placeholderData: (prev) => prev,
  });
}

/** Kunci acak per isian form; bukan ID tabel. */
function newKey(): string {
  return crypto.randomUUID(); // scan-ok: kunci Idempotency-Key, bukan ID tabel
}

/**
 * Menyimpan satu tindakan. Kunci pengulangan tetap sama selama isian belum berhasil tersimpan, jadi klik
 * Simpan dua kali, atau mencoba lagi setelah koneksi putus, tidak membuat entri ganda. Isian tidak dibuang
 * kalau gagal; error per isian dikembalikan untuk ditampilkan di dekat isiannya.
 */
export function useAction() {
  const qc = useQueryClient();
  const key = useRef(newKey());
  // Ref, bukan state: dua klik dalam satu frame melihat nilai yang sama sebelum React sempat render ulang.
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);

  const submit = useCallback(
    async <T>(path: string, init: Omit<ApiInit, 'idempotencyKey'> = {}): Promise<T | null> => {
      if (busy.current) return null;
      busy.current = true;
      setSaving(true);
      setErrors({});
      setMessage(null);
      try {
        // Kunci TIDAK diganti setelah berhasil: klik susulan sebelum lembar tertutup mendapat jawaban yang sama.
        const r = await api<T>(path, { method: 'POST', ...init, idempotencyKey: key.current });
        await Promise.all([
          qc.invalidateQueries({ queryKey: ['package'] }),
          qc.invalidateQueries({ queryKey: ['board'] }),
          // Kontak dan vendor yang dibuat di tempat ikut ke data master.
          qc.invalidateQueries({ queryKey: ['config'] }),
        ]);
        // Tetap terkunci: satu isian form = satu tindakan, dan lembarnya segera ditutup.
        return r;
      } catch (e) {
        busy.current = false;
        if (e instanceof ApiFailure) {
          setErrors(e.body.fields ?? {});
          setMessage(e.body.message);
          // Isian yang ditolak server tidak tersimpan; setelah diubah boleh dikirim dengan kunci baru.
          // Koneksi putus (0) atau error server: kunci tetap, supaya mencoba lagi tidak membuat entri ganda.
          if (e.status >= 400 && e.status < 500) key.current = newKey();
        } else setMessage('Belum tersimpan. Coba lagi.');
        return null;
      } finally {
        setSaving(false);
      }
    },
    [qc],
  );
  /** Untuk form yang tetap terbuka setelah tersimpan (admin): isian berikutnya = tindakan baru, kunci baru. */
  const reset = useCallback(() => {
    key.current = newKey();
    busy.current = false;
    setErrors({});
  }, []);
  return { submit, saving, errors, message, setMessage, reset };
}
