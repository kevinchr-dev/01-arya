import { z } from 'zod';
import { APP_ENVS } from './env.js';

export const loginInput = z.object({
  username: z
    .string()
    .trim()
    .min(1, 'Isi username.')
    .transform((v) => v.toLowerCase()),
  password: z.string().min(1, 'Isi password.'),
});
export type LoginInput = z.infer<typeof loginInput>;

export const changePasswordInput = z.object({
  currentPassword: z.string().min(1, 'Isi password sekarang.'),
  newPassword: z.string().min(1, 'Isi password baru.'),
});
export type ChangePasswordInput = z.infer<typeof changePasswordInput>;

export const me = z.object({
  id: z.string(),
  name: z.string(),
  username: z.string(),
  mustChangePassword: z.boolean(),
  roles: z.array(z.string()),
  permissions: z.array(z.string()),
});
export type Me = z.infer<typeof me>;

/** Data master untuk form dan board. Hanya dikirim kepada pengguna yang sudah login. Yang tidak aktif ikut, ditandai. */
export const masterData = z.object({
  workflows: z.array(z.object({ id: z.string(), name: z.string(), isActive: z.boolean() })),
  stages: z.array(
    z.object({
      id: z.string(),
      workflowId: z.string(),
      name: z.string(),
      position: z.number(),
      defaultPartyId: z.string().nullable(),
      evidenceRequired: z.boolean(),
      /** Dokumen yang harus dimiliki setiap RF aktif sebelum masuk tahap ini. */
      requiresDocument: z.enum(['rf', 'po', 'handover']).nullable(),
      isActive: z.boolean(),
    }),
  ),
  parties: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      isInternal: z.boolean(),
      color: z.string(),
      position: z.number(),
      isActive: z.boolean(),
    }),
  ),
  priorities: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      name: z.string(),
      level: z.number(),
      guideQuestion: z.string().nullable(),
      guideExample: z.string().nullable(),
      guideAvoid: z.string().nullable(),
      requiresReason: z.boolean(),
      isActive: z.boolean(),
    }),
  ),
  packageTypes: z.array(z.object({ id: z.string(), name: z.string(), isActive: z.boolean() })),
  /** Pengguna aktif, untuk pilihan PIC. */
  users: z.array(z.object({ id: z.string(), name: z.string() })),
  /** Target SLA aktif per prioritas, tahap, dan pihak (hari kerja). */
  slaTargets: z.array(
    z.object({ priorityId: z.string(), stageId: z.string(), partyId: z.string(), targetDays: z.number() }),
  ),
  channels: z.array(
    z.object({ id: z.string(), name: z.string(), needsWrittenSummary: z.boolean(), isActive: z.boolean() }),
  ),
  reasons: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(['hold', 'return', 'cancel']),
      name: z.string(),
      pausesSla: z.boolean(),
      isActive: z.boolean(),
    }),
  ),
  vendors: z.array(z.object({ id: z.string(), name: z.string(), isActive: z.boolean() })),
  contacts: z.array(
    z.object({
      id: z.string(),
      partyId: z.string(),
      vendorId: z.string().nullable(),
      name: z.string(),
      phone: z.string().nullable(),
    }),
  ),
  /** Kalender kerja untuk peringatan tanggal libur di form. Hitungan durasi tetap di database. */
  calendar: z.object({
    workDays: z.array(z.number()),
    holidays: z.array(z.object({ day: z.string(), name: z.string() })),
  }),
  settings: z.object({ attachmentMaxMb: z.number(), evidenceRequired: z.boolean() }),
});
export type MasterData = z.infer<typeof masterData>;

export const publicConfig = z.object({
  appName: z.string(),
  appEnv: z.enum(APP_ENVS),
  version: z.string(),
  timezone: z.string(),
  /** Ada hanya kalau request membawa sesi yang sah. */
  master: masterData.optional(),
});
export type PublicConfig = z.infer<typeof publicConfig>;

/** Satu bagian halaman /dev. Bagian yang gagal diperiksa membawa alasannya, tanpa menjatuhkan bagian lain. */
const section = <T extends z.ZodType>(data: T) =>
  z.discriminatedUnion('ok', [
    z.object({ ok: z.literal(true), data }),
    z.object({ ok: z.literal(false), error: z.string() }),
  ]);

export const devInfo = z.object({
  app: section(
    z.object({
      version: z.string(),
      builtAt: z.string(),
      mode: z.enum(APP_ENVS),
      commit: z.string(),
      branch: z.string(),
      nodeVersion: z.string(),
      startedAt: z.string(),
    }),
  ),
  database: section(
    z.object({
      latencyMs: z.number(),
      postgresVersion: z.string(),
      lastMigration: z.string().nullable(),
      lastMigrationAt: z.string().nullable(),
      pendingMigrations: z.array(z.string()),
      sizeBytes: z.number(),
    }),
  ),
  support: z.object({
    worker: section(z.object({ active: z.boolean() })),
    storage: section(z.object({ writable: z.boolean(), freeBytes: z.number() })),
    backup: section(
      z.object({ at: z.string(), outcome: z.string(), note: z.string().nullable() }).nullable(),
    ),
  }),
  calendar: section(
    z.object({
      timezone: z.string(),
      workDays: z.array(z.number()),
      nextHoliday: z.object({ day: z.string(), name: z.string() }).nullable(),
    }),
  ),
  builds: section(
    z.array(
      z.object({
        deployedAt: z.string(),
        version: z.string(),
        commit: z.string(),
        lastMigration: z.string().nullable(),
        note: z.string().nullable(),
        outcome: z.string(),
      }),
    ),
  ),
});
export type DevInfo = z.infer<typeof devInfo>;

// ---------------------------------------------------------------- board

export const BOARD_STATUSES = ['open', 'completed', 'cancelled'] as const;
export type BoardStatus = (typeof BOARD_STATUSES)[number];
export const boardQuery = z.object({
  status: z.enum(BOARD_STATUSES, 'Saringan status tidak dikenal.').default('open'),
});

export const SLA_STATUSES = ['late', 'near', 'ok', 'none', 'paused', 'closed'] as const;
export type SlaStatus = (typeof SLA_STATUSES)[number];

/** Satu kartu board = satu paket. Durasi dalam detik waktu kerja, dihitung database (v_board). */
export const boardItem = z.object({
  packageId: z.string(),
  projectId: z.string(),
  projectName: z.string(),
  packageName: z.string(),
  packageTypeName: z.string(),
  workflowId: z.string(),
  rfNumbers: z.array(z.string()),
  poNumbers: z.array(z.string()),
  priorityCode: z.string(),
  priorityLevel: z.number(),
  stageId: z.string().nullable(),
  stageName: z.string().nullable(),
  partyId: z.string().nullable(),
  partyName: z.string().nullable(),
  outcome: z.enum(['completed', 'cancelled']).nullable(),
  isPaused: z.boolean(),
  pauseReason: z.string().nullable(),
  startedAt: z.string().nullable(),
  targetDays: z.number().nullable(),
  usedSeconds: z.number().nullable(),
  remainingSeconds: z.number().nullable(),
  dueAt: z.string().nullable(),
  slaStatus: z.enum(SLA_STATUSES),
  nextFollowupOn: z.string().nullable(),
  nextAction: z.string().nullable(),
  /** Masuk "Perlu di-follow up hari ini": jadwalnya tiba, atau lama tanpa kabar (perlu dikonfirmasi). */
  followupDue: z.object({ isScheduled: z.boolean(), isStale: z.boolean() }).nullable(),
});
export type BoardItem = z.infer<typeof boardItem>;
/** Urutan dari server: sla_rank, priority_level, remaining_seconds. */
export const board = z.object({ status: z.enum(BOARD_STATUSES), items: z.array(boardItem) });
export type Board = z.infer<typeof board>;

// ---------------------------------------------------------------- project baru dan tambah paket

const optionalText = (max: number, tooLong: string) =>
  z
    .string()
    .trim()
    .max(max, tooLong)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

const startedAt = z.iso
  .datetime({ offset: true, error: 'Tanggal mulai tidak valid.' })
  .optional()
  .nullable()
  .transform((v) => v ?? null);

export const createProjectInput = z.object({
  name: z
    .string('Isi nama project.')
    .trim()
    .min(1, 'Isi nama project.')
    .max(200, 'Nama project terlalu panjang.'),
  description: optionalText(4000, 'Kebutuhan terlalu panjang.'),
  priorityId: z.uuid('Pilih prioritas.'),
  priorityReason: optionalText(2000, 'Alasan terlalu panjang.'),
  dueDate: z.iso
    .date('Due date tidak valid.')
    .optional()
    .nullable()
    .transform((v) => v ?? null),
  picId: z.uuid('Pilih PIC.'),
  packageTypeId: z.uuid('Pilih jenis paket pertama.'),
  workflowId: z.uuid('Pilih alur kerja.'),
  estimatedValue: z
    .number('Estimasi nilai harus angka.')
    .nonnegative('Estimasi nilai tidak boleh negatif.')
    .max(999_999_999_999_999, 'Estimasi nilai terlalu besar.')
    .multipleOf(0.01, 'Estimasi nilai paling banyak dua angka di belakang koma.')
    .optional()
    .nullable()
    .transform((v) => v ?? null),
  /** Kosong = sekarang. Boleh dimundurkan, tidak boleh di masa depan. */
  startedAt,
});
export type CreateProjectInput = z.input<typeof createProjectInput>;

export const addPackageInput = z.object({
  packageTypeId: z.uuid('Pilih jenis paket.'),
  workflowId: z.uuid('Pilih alur kerja.'),
  stageId: z.uuid('Pilih tahap awal.'),
  /** Kosong = nama jenis paket. */
  name: optionalText(200, 'Nama paket terlalu panjang.'),
  startedAt,
});
export type AddPackageInput = z.input<typeof addPackageInput>;

export const created = z.object({ projectId: z.string(), packageId: z.string() });
export type Created = z.infer<typeof created>;

/** Bentuk jawaban error API. */
export const apiError = z.object({
  message: z.string(),
  fields: z.record(z.string(), z.string()).optional(),
  code: z.string().optional(),
  detail: z.unknown().optional(),
});
export type ApiError = z.infer<typeof apiError>;
