import type { MasterData, SlaStatus } from '@pelacak/shared';

type Priority = Pick<MasterData['priorities'][number], 'level' | 'isActive'>;

/**
 * Warna label prioritas mengikuti urutan level, bukan kodenya: level paling mendesak gelap, berikutnya abu-abu,
 * sisanya terang. Menambah atau mengganti kode prioritas di admin tidak perlu mengubah kode ini.
 */
export function priorityTone(level: number, priorities: readonly Priority[]): 'strong' | 'medium' | 'light' {
  const levels = [...new Set(priorities.filter((p) => p.isActive).map((p) => p.level))].sort((a, b) => a - b);
  const rank = levels.indexOf(level);
  return rank === 0 ? 'strong' : rank === 1 ? 'medium' : 'light';
}

export function PriorityBadge({
  code,
  name,
  level,
  priorities,
  size = 'sm',
}: {
  code: string;
  name?: string;
  level: number;
  priorities: readonly Priority[];
  size?: 'sm' | 'md';
}) {
  return (
    <span className={`priority priority-${priorityTone(level, priorities)} priority-${size}`} title={name}>
      {code}
    </span>
  );
}

/** Titik warna pihak. Warnanya dari parties.color; selalu disertai teks di sebelahnya. */
export function PartyDot({ color, size = 8 }: { color: string | undefined; size?: 8 | 10 }) {
  return (
    <span
      className="party-dot"
      aria-hidden="true"
      style={{ background: color ?? 'var(--dot-neutral)', width: size, height: size }}
    />
  );
}

export function slaTone(status: SlaStatus): 'late' | 'near' | 'neutral' {
  return status === 'late' ? 'late' : status === 'near' ? 'near' : 'neutral';
}

export function SlaBar({
  usedSeconds,
  targetDays,
  status,
}: {
  usedSeconds: number;
  targetDays: number;
  status: SlaStatus;
}) {
  const pct = Math.max(0, Math.min(100, (usedSeconds / (targetDays * 86_400)) * 100));
  return (
    <div className="sla-bar" aria-hidden="true">
      <div className={`sla-bar-fill sla-${slaTone(status)}`} style={{ width: `${pct}%` }} />
    </div>
  );
}
