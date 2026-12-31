import { useQuery } from '@tanstack/react-query';
import { formatDuration, type Board, type BoardItem, type BoardStatus } from '@pelacak/shared';
import { api } from './api.ts';

export function useBoard(status: BoardStatus) {
  return useQuery({ queryKey: ['board', status], queryFn: () => api<Board>(`/board?status=${status}`) });
}

/** Teks status SLA di kartu. Terlewat atau tidak ditentukan dari sla_status database, bukan dari teksnya. */
export function slaText(i: BoardItem): string {
  switch (i.slaStatus) {
    case 'late':
      return `Terlewat ${formatDuration(i.remainingSeconds ?? 0, 'card')}`;
    case 'near':
    case 'ok':
      return `Sisa ${formatDuration(i.remainingSeconds ?? 0, 'card')}`;
    case 'paused':
      return 'Dijeda';
    case 'none':
      return 'Tanpa target';
    case 'closed':
      return i.outcome === 'completed' ? 'Selesai' : 'Batal';
  }
}

/** "2 dari 3 hari": hari kerja terpakai (dibulatkan ke bawah) dari target. */
export function usedText(i: BoardItem): string | null {
  if (i.targetDays === null || i.usedSeconds === null) return null;
  return `${Math.floor(i.usedSeconds / 86_400)} dari ${i.targetDays} hari`;
}
