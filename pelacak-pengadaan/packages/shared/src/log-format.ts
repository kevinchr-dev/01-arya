// Teks tampilan log yang sama untuk halaman web dan ekspor Excel.
import { formatDateTime, formatDayShort, formatDuration } from './format.js';
import type { ProjectLogRow, SystemLogRow } from './logs.js';

export const EVENT_TYPE_LABEL: Record<ProjectLogRow['eventType'], string> = {
  created: 'Dibuat',
  transition: 'Perpindahan',
  closed: 'Ditutup',
  followup: 'Follow up',
  document: 'Dokumen',
  change: 'Perubahan',
  note: 'Catatan',
  correction: 'Koreksi',
};

export const RESPONSE_TEXT = {
  answered: 'Dijawab',
  promised: 'Dijanjikan',
  no_response: 'Belum direspons',
} as const;

/** Kolom "Isi" di gambar 08: baris utama dan keterangan di bawahnya. */
export function projectLogText(r: ProjectLogRow, timeZone: string): { title: string; detail: string } {
  const notes: string[] = [];
  let title = r.summary;
  if (r.eventType === 'followup') {
    title = r.answer ?? r.question ?? r.summary;
    if (r.promisedFor && r.commitmentStatus === 'missed')
      notes.push(`Dijanjikan ${formatDayShort(r.promisedFor)}, meleset`);
    else if (r.promisedFor && r.commitmentStatus === 'kept')
      notes.push(`Dijanjikan ${formatDayShort(r.promisedFor)}, ditepati`);
    else if (r.promisedFor) notes.push(`Dijanjikan ${formatDayShort(r.promisedFor)}`);
    else if (r.response) notes.push(RESPONSE_TEXT[r.response]);
    if (r.files) notes.push(`bukti ${r.files}`);
  } else if (r.eventType === 'transition' || r.eventType === 'closed') {
    const moved = r.fromPartyName !== null && r.fromPartyName !== r.partyName;
    if (r.eventType === 'transition' && moved) title = `${r.fromPartyName} ke ${r.partyName}`;
    else if (r.eventType === 'transition' && r.fromPartyName && r.fromStageName !== r.stageName)
      title = `${r.fromStageName} ke ${r.stageName}`;
    if (title !== r.summary) notes.push(r.summary);
    if (r.fromPartyName && r.heldSeconds !== null && (moved || r.eventType === 'closed'))
      notes.push(`${formatDuration(r.heldSeconds, 'full')} di ${r.fromPartyName}`);
    if (r.files) notes.push(`lampiran ${r.files}`);
  } else if (r.eventType === 'correction') {
    notes.push(
      r.correctionAction === 'void' ? `Membatalkan entri #${r.targetSeq}` : `Koreksi entri #${r.targetSeq}`,
    );
    if (r.correctedOccurredAt)
      notes.push(
        `waktu yang benar ${formatDateTime(r.correctedOccurredAt, timeZone, { year: false, comma: false })}`,
      );
  } else if (r.files) {
    notes.push(`Lampiran ${r.files}`);
  }
  if (r.isVoided) notes.push('dibatalkan lewat koreksi');
  return { title, detail: notes.join(', ') };
}

export const projectLogPackage = (r: ProjectLogRow) => [r.packageName, r.rfNumber].filter(Boolean).join(', ');
export const projectLogParty = (r: ProjectLogRow) => [r.partyName, r.contactName].filter(Boolean).join(', ');
export const projectLogChain = (r: ProjectLogRow) =>
  r.prevSeq ? `#${r.seq} dari #${r.prevSeq}` : `#${r.seq}`;

// ---------------------------------------------------------------- log sistem

/** Nama tabel atau jenis data di system_logs ke label. Tabel adalah skema, bukan data master. */
const RESOURCE_LABEL: Record<string, string> = {
  packages: 'Paket',
  projects: 'Project',
  project_events: 'Kejadian',
  followups: 'Follow up',
  commitments: 'Janji',
  commitment_results: 'Hasil janji',
  attachments: 'File',
  attachment_redactions: 'Hapus isi file',
  requisitions: 'RF', // scan-ok: tabel requisitions
  purchase_orders: 'PO/SPK', // scan-ok: tabel purchase_orders
  handovers: 'BAST', // scan-ok: tabel handovers
  package_vendors: 'Vendor paket',
  vendors: 'Data vendor',
  contacts: 'Kontak',
  users: 'Pengguna',
  user_roles: 'Role pengguna',
  roles: 'Role',
  role_permissions: 'Izin role',
  sessions: 'Sesi',
  settings: 'Pengaturan',
  priorities: 'Prioritas',
  stages: 'Tahap',
  workflows: 'Alur kerja',
  sla_policies: 'Target SLA',
  parties: 'Pemegang',
  channels: 'Kanal',
  reasons: 'Alasan',
  document_types: 'Jenis dokumen',
  package_types: 'Jenis paket',
  holidays: 'Hari libur',
  work_days: 'Hari kerja',
  idempotency_keys: 'Kunci pengulangan',
  board: 'Board',
  logs: 'Log',
  reports: 'Laporan',
};
const ADMIN_LABEL: Record<string, string> = {
  sla: 'Target SLA',
  priorities: 'Prioritas',
  stages: 'Alur kerja',
  calendar: 'Kalender kerja',
  master: 'Data master',
  vendors: 'Vendor dan kontak',
  users: 'Pengguna',
  roles: 'Role dan izin',
  general: 'Pengaturan umum',
  status: 'Status backup',
};
export function resourceLabel(type: string | null): string {
  if (!type) return '';
  if (type.startsWith('admin.')) return `Admin ${ADMIN_LABEL[type.slice(6)] ?? type.slice(6)}`;
  if (type.startsWith('logs.')) return type === 'logs.system' ? 'Log sistem' : 'Log project';
  return RESOURCE_LABEL[type] ?? type;
}

const REASON_TEXT: Record<string, string> = {
  wrong_credentials: 'Username atau password salah',
  rate_limited: 'Terlalu banyak percobaan',
  no_session: 'Belum login',
  no_permission: 'Tidak punya hak akses',
  no_declaration: 'Endpoint tanpa aturan akses',
  bad_origin: 'Asal permintaan tidak dikenal',
  password_change_required: 'Wajib ganti password dulu',
};
const OUTCOME_TEXT = { success: 'Berhasil', failed: 'Gagal', denied: 'Ditolak' } as const;

/** Jenis di kolom Aksi gambar 09. */
export function systemLogKind(r: SystemLogRow): { key: 'read' | 'write' | 'login' | 'job'; label: string } {
  if (r.source === 'worker' || r.action === 'job') return { key: 'job', label: 'Otomatis' };
  if (r.action === 'login') return { key: 'login', label: 'Login' };
  if (r.logClass === 'read') return { key: 'read', label: 'Read' };
  return { key: 'write', label: 'Write' };
}

/** Kolom "Data yang diakses": judul dan keterangan. */
export function systemLogText(r: SystemLogRow): { title: string; detail: string } {
  const d = r.detail ?? {};
  const reason = typeof d.reason === 'string' ? (REASON_TEXT[d.reason] ?? d.reason) : null;
  if (r.action === 'login')
    return r.outcome === 'success'
      ? { title: 'Sesi baru', detail: 'Masuk ke aplikasi' }
      : { title: `Akun ${r.actorLabel ?? ''}`.trim(), detail: reason ?? 'Login gagal' };
  if (r.action === 'job') {
    const job = typeof d.job === 'string' ? d.job : 'tugas';
    return { title: `Tugas ${job}`, detail: typeof d.note === 'string' ? d.note : '' };
  }
  const label = resourceLabel(r.resourceType);
  const title = [label, r.resourceName].filter(Boolean).join(' ') || (r.httpPath ?? '');
  if (r.action === 'denied') return { title, detail: reason ?? 'Ditolak' };
  if (r.action === 'download') return { title, detail: 'Unduh file' };
  if (r.action === 'export') return { title, detail: 'Ekspor ke Excel' };
  if (r.action === 'read') return { title, detail: 'Dibaca' };
  if (r.action === 'insert') return { title, detail: 'Entri baru' };
  if (r.action === 'soft_delete') return { title, detail: 'Dihapus' };
  if (r.action === 'restore') return { title, detail: 'Dipulihkan' };
  if (r.action === 'update' && r.changes?.length) {
    const c = r.changes
      .slice(0, 2)
      .map((x) => `${x.field}: ${x.from ?? 'kosong'} menjadi ${x.to ?? 'kosong'}`);
    const more = r.changes.length > 2 ? `, dan ${r.changes.length - 2} kolom lain` : '';
    return { title, detail: c.join('; ') + more };
  }
  return { title, detail: r.action };
}

/** "Chrome, Windows" dari user agent. */
export function deviceLabel(ua: string | null): string {
  if (!ua) return '';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Version\/.*Safari\//.test(ua)
          ? 'Safari'
          : /curl|node|undici/i.test(ua)
            ? 'Skrip'
            : 'Peramban lain';
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Mac OS X|Macintosh/.test(ua)
            ? 'macOS'
            : /Linux/.test(ua)
              ? 'Linux'
              : '';
  return [browser, os].filter(Boolean).join(', ');
}

export function systemLogResult(r: SystemLogRow): { title: string; detail: string } {
  const detail =
    r.source === 'worker' ? 'Worker' : r.source === 'database' ? 'Database' : deviceLabel(r.userAgent);
  return { title: OUTCOME_TEXT[r.outcome], detail };
}

export function systemLogRequest(r: SystemLogRow): string {
  if (r.httpMethod) return `${r.httpMethod} ${r.httpPath ?? ''}`.trim();
  if (r.action === 'job' && typeof r.detail?.job === 'string') return `job ${r.detail.job}`;
  if (r.source === 'database' && r.resourceType) return `tabel ${r.resourceType}`;
  return '';
}

export function systemLogUser(r: SystemLogRow): { title: string; detail: string } {
  if (!r.actorLabel && r.source === 'worker') return { title: 'Sistem', detail: 'Terjadwal' }; // scan-ok: label tampilan gambar 09, bukan data master
  if (!r.actorLabel && r.source === 'database') return { title: 'Sistem', detail: 'Database' };
  if (!r.actorLabel) return { title: 'Tanpa login', detail: '' };
  return { title: r.actorLabel, detail: r.roles ?? '' };
}
