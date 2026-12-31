import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Me, PublicConfig } from '@pelacak/shared';
import { api, ApiFailure } from './api.ts';

/**
 * Config dari server. Data master hanya ikut kalau sudah login, jadi kunci cache-nya mengikuti pengguna:
 * setelah login, logout, atau ganti password, config dimuat ulang dengan sendirinya.
 */
export function useConfig(me: Me | null | undefined, ready: boolean) {
  const who = me ? `${me.id}:${me.mustChangePassword ? 'awal' : 'aktif'}` : 'tamu';
  return useQuery({
    queryKey: ['config', who],
    queryFn: () => api<PublicConfig>('/config'),
    staleTime: 60_000,
    enabled: ready,
  });
}

/** Pengguna yang login, atau null kalau belum. */
export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api<Me>('/auth/me');
      } catch (err) {
        if (err instanceof ApiFailure && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 30_000,
  });
}

export function useSetMe() {
  const qc = useQueryClient();
  return (me: Me | null) => qc.setQueryData(['me'], me);
}
