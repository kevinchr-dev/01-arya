// Log project (gambar 08), log sistem (gambar 09), dan laporan (belum ada di mockup).
// Halaman dimuat bertahap dengan cursor; ekspor Excel memakai saringan yang sama dan dicatat.
import { z } from 'zod';

const day = z.iso.date('Isi tanggal.');
const search = z
  .string()
  .trim()
  .max(200, 'Kata pencarian paling panjang 200 huruf.')
  .optional()
  .transform((v) => (v ? v : undefined));
const dateRange = {
  from: day.optional(),
  to: day.optional(),
};
const rangeCheck = (r: { from?: string | undefined; to?: string | undefined }) =>
  !r.from || !r.to || r.from <= r.to;
const RANGE_ERROR = { message: 'Tanggal awal harus sebelum tanggal akhir.', path: ['to'] };
const page = {
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
};

// ---------------------------------------------------------------- log project

/** Saringan jenis di gambar 08. Perpindahan = transition dan closed. */
export const PROJECT_LOG_KINDS = ['all', 'followup', 'transition', 'document', 'correction'] as const;
export type ProjectLogKind = (typeof PROJECT_LOG_KINDS)[number];

export const projectLogQuery = z
  .object({
    q: search,
    kind: z.enum(PROJECT_LOG_KINDS).default('all'),
    ...dateRange,
    partyId: z.uuid('Pilihan tidak valid.').optional(),
    recordedBy: z.uuid('Pilihan tidak valid.').optional(),
    ...page,
  })
  .refine(rangeCheck, RANGE_ERROR);
export type ProjectLogQuery = z.input<typeof projectLogQuery>;

export interface ProjectLogRow {
  id: string;
  seq: number;
  prevSeq: number | null;
  eventType: 'created' | 'transition' | 'closed' | 'followup' | 'document' | 'change' | 'note' | 'correction';
  occurredAt: string;
  recordedAt: string;
  recordedLate: boolean;
  recordedByName: string;
  projectId: string;
  projectName: string;
  packageId: string | null;
  packageName: string | null;
  rfNumber: string | null;
  summary: string;
  stageName: string | null;
  partyName: string | null;
  contactName: string | null;
  channelName: string | null;
  question: string | null;
  answer: string | null;
  response: 'answered' | 'promised' | 'no_response' | null;
  promisedFor: string | null;
  commitmentStatus: 'kept' | 'missed' | 'waiting' | null;
  files: string | null;
  correctionAction: 'amend' | 'void' | null;
  /** Nomor entri yang dikoreksi. */
  targetSeq: number | null;
  /** Entri ini dibatalkan oleh koreksi. */
  isVoided: boolean;
  /** Perpindahan dan penutupan: pemegang dan tahap sebelumnya, serta waktu kerja di sana (detik). */
  fromPartyName: string | null;
  fromStageName: string | null;
  heldSeconds: number | null;
  isPaused: boolean;
  correctedOccurredAt: string | null;
}
export interface ProjectLogPage {
  total: number;
  rows: ProjectLogRow[];
  nextCursor: string | null;
}

// ---------------------------------------------------------------- log sistem

/** Saringan jenis di gambar 09. Otomatis = dari worker (tugas terjadwal). */
export const SYSTEM_LOG_KINDS = ['all', 'read', 'write', 'login', 'job'] as const;
export type SystemLogKind = (typeof SYSTEM_LOG_KINDS)[number];
export const SYSTEM_LOG_OUTCOMES = ['success', 'failed', 'denied'] as const;

export const systemLogQuery = z
  .object({
    q: search,
    kind: z.enum(SYSTEM_LOG_KINDS).default('all'),
    outcome: z.enum(SYSTEM_LOG_OUTCOMES).optional(),
    userId: z.uuid('Pilihan tidak valid.').optional(),
    ...dateRange,
    ...page,
  })
  .refine(rangeCheck, RANGE_ERROR);
export type SystemLogQuery = z.input<typeof systemLogQuery>;

export interface SystemLogRow {
  id: string;
  logClass: 'read' | 'write';
  occurredAt: string;
  source: 'api' | 'database' | 'worker';
  action: string;
  outcome: (typeof SYSTEM_LOG_OUTCOMES)[number];
  userId: string | null;
  actorLabel: string | null;
  /** Role pengguna sekarang, dipisah koma. */
  roles: string | null;
  httpMethod: string | null;
  httpPath: string | null;
  httpStatus: number | null;
  ipAddress: string | null;
  userAgent: string | null;
  resourceType: string | null;
  resourceId: string | null;
  /** Nama data yang diakses kalau masih bisa ditemukan (paket, project, file, pengguna, …). */
  resourceName: string | null;
  /** Kolom yang berubah pada log write dari database (paling banyak 6), nilai dipotong. */
  changes: { field: string; from: string | null; to: string | null }[] | null;
  detail: Record<string, unknown> | null;
}
export interface SystemLogPage {
  total: number;
  rows: SystemLogRow[];
  nextCursor: string | null;
  users: { id: string; name: string }[];
}

// ---------------------------------------------------------------- laporan

export const reportQuery = z
  .object({
    from: day,
    to: day,
    workflowId: z.uuid('Pilihan tidak valid.').optional(),
  })
  .refine(rangeCheck, RANGE_ERROR);
export type ReportQuery = z.input<typeof reportQuery>;

export interface ReportPartyRow {
  partyId: string;
  partyName: string;
  isInternal: boolean;
  /** Detik waktu kerja di dalam rentang, tanpa waktu jeda. */
  totalSeconds: number;
  packages: number;
  /** totalSeconds / packages. */
  averageSeconds: number;
  commitments: number;
  missedCommitments: number;
}
export interface ReportStageRow {
  stageId: string;
  stageName: string;
  position: number;
  totalSeconds: number;
  packages: number;
  averageSeconds: number;
  /** Tahap yang selesai di dalam rentang dan punya target. */
  slaCounted: number;
  slaMet: number;
}
export interface ReportPage {
  from: string;
  to: string;
  workflowId: string;
  workflows: { id: string; name: string }[];
  parties: ReportPartyRow[];
  stages: ReportStageRow[];
  sla: { counted: number; met: number };
  packages: number;
}
