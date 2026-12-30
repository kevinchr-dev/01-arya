import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Me, PublicConfig } from '@pelacak/shared';
import { api, ApiFailure } from './api.ts';

export function useConfig() {
  return useQuery({ queryKey: ['config'], queryFn: () => api<PublicConfig>('/config'), staleTime: 60_000 });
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
