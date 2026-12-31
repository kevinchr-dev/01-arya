import { formatDuration, type PackageDetail } from '@pelacak/shared';

type SlaFields = Pick<
  PackageDetail,
  'slaStatus' | 'usedSeconds' | 'remainingSeconds' | 'targetDays' | 'pauseReason' | 'outcome'
>;

/** "14 dari 10 hari, terlewat 4 hari" / "2 dari 5 hari, sisa 3 hari". Terlewat ditentukan dari sla_status. */
export function slaPhrase(p: SlaFields): string {
  if (p.outcome) return p.outcome === 'completed' ? 'Selesai' : 'Dibatalkan';
  if (p.slaStatus === 'paused') return `Ditunda${p.pauseReason ? `: ${p.pauseReason}` : ''}`;
  if (p.targetDays === null || p.usedSeconds === null) return 'Tanpa target';
  const used = `${Math.floor(p.usedSeconds / 86_400)} dari ${p.targetDays} hari`;
  const rest = formatDuration(p.remainingSeconds ?? 0, 'card');
  return p.slaStatus === 'late' ? `${used}, terlewat ${rest}` : `${used}, sisa ${rest}`;
}

/** Judul ringkasan detail: "Terlewat 4 hari 1 jam" / "Sisa 2 hari 3 jam". */
export function slaHeadline(p: SlaFields): string {
  if (p.outcome) return p.outcome === 'completed' ? 'Selesai' : 'Dibatalkan';
  if (p.slaStatus === 'paused') return 'Ditunda'; // scan-ok: status SLA berhenti, bukan nama alasan
  if (p.targetDays === null || p.remainingSeconds === null) return 'Tanpa target';
  const t = formatDuration(p.remainingSeconds, 'full');
  return p.slaStatus === 'late' ? `Terlewat ${t}` : `Sisa ${t}`;
}
