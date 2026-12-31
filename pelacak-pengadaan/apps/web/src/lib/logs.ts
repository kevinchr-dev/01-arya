import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { ProjectLogPage, ReportPage, SystemLogPage } from '@pelacak/shared';
import { api } from './api.ts';

/** Isian saringan ke query string. Isian kosong tidak dikirim. */
export function toQuery(filters: Record<string, string | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
}

function useLog<T extends { nextCursor: string | null }>(
  kind: 'project' | 'system',
  filters: Record<string, string | undefined>,
) {
  return useInfiniteQuery({
    queryKey: ['logs', kind, filters],
    queryFn: ({ pageParam }) =>
      api<T>(`/logs/${kind}${toQuery({ ...filters, cursor: pageParam ?? undefined })}`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: keepPreviousData,
  });
}

export const useProjectLog = (filters: Record<string, string | undefined>) =>
  useLog<ProjectLogPage>('project', filters);
export const useSystemLog = (filters: Record<string, string | undefined>) =>
  useLog<SystemLogPage>('system', filters);

export function useReport(filters: { from: string; to: string; workflowId?: string }) {
  return useQuery({
    queryKey: ['report', filters],
    queryFn: () => api<ReportPage>(`/reports/sla${toQuery(filters)}`),
    placeholderData: keepPreviousData,
  });
}

/** Nilai yang diketik baru dikirim setelah berhenti mengetik sebentar. */
export { useDebounced } from './debounce.ts';
