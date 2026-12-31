import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BackupStatus, SaveResult } from '@pelacak/shared';
import { api } from './api.ts';
import { useAction } from './packages.ts';

export function useAdminPage<T>(path: string, enabled = true) {
  return useQuery({ queryKey: ['admin', path], queryFn: () => api<T>(`/admin${path}`), enabled });
}

/** Status backup untuk peringatan di semua halaman. Diperiksa ulang setiap 10 menit. */
export function useBackupStatus(enabled: boolean) {
  return useQuery({
    queryKey: ['admin', '/status'],
    queryFn: () => api<BackupStatus>('/admin/status'),
    enabled,
    refetchInterval: 10 * 60_000,
    staleTime: 5 * 60_000,
  });
}

/**
 * Draf isian satu halaman admin. Draf dibuat ulang dari data server saat halaman dimuat dan setelah
 * tersimpan; selama belum disimpan, perubahan hanya ada di draf (dirty = berbeda dari data server).
 */
export function useDraft<P, D>(page: P | undefined, toDraft: (p: P) => D) {
  const [draft, setDraft] = useState<D | null>(null);
  const base = useRef<string | null>(null);
  const toDraftRef = useRef(toDraft);
  toDraftRef.current = toDraft;
  useEffect(() => {
    if (!page) return;
    const d = toDraftRef.current(page);
    base.current = JSON.stringify(d);
    setDraft(d);
  }, [page]);
  const dirty = useMemo(() => draft !== null && JSON.stringify(draft) !== base.current, [draft]);
  return { draft, setDraft, dirty };
}

/** Simpan satu halaman admin: satu transaksi di server, jawabannya halaman yang sudah diperbarui. */
export function useAdminSave<P>(getPath: string) {
  const qc = useQueryClient();
  const action = useAction();
  const { submit, reset } = action;
  const save = useCallback(
    async (postPath: string, body: unknown): Promise<SaveResult<P> | null> => {
      const r = await submit<SaveResult<P>>(`/admin${postPath}`, { body });
      if (!r) return null;
      qc.setQueryData(['admin', getPath], r.page);
      // Pilihan di form lain (project baru, follow up, board) ikut data master yang baru.
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['admin'], refetchType: 'none' }),
        // Role atau izin sendiri bisa ikut berubah.
        qc.invalidateQueries({ queryKey: ['me'] }),
      ]);
      reset();
      return r;
    },
    [submit, reset, qc, getPath],
  );
  return { ...action, save };
}
