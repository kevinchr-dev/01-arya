// Admin panel (gambar 10 sampai 16, ditambah vendor, kontak, role, dan izin).
// Setiap halaman menyimpan semua perubahannya sekaligus: satu Simpan = satu transaksi.
// Baris lama membawa `version` (updated_at dari database, sampai mikrodetik). Kalau orang lain sudah
// mengubah baris itu, penyimpanan ditolak dan pengguna diminta memuat ulang.
import { z } from 'zod';

const text = (label: string, max = 200) =>
  z
    .string({ error: `${label} wajib diisi.` })
    .trim()
    .min(1, `${label} wajib diisi.`)
    .max(max, `${label} paling panjang ${max} huruf.`);
const optionalText = (max = 500) =>
  z
    .string()
    .trim()
    .max(max, `Paling panjang ${max} huruf.`)
    .nullish()
    .transform((v) => (v ? v : null));
const id = z.uuid('Pilihan tidak valid.');

/** Baris baru: tanpa id dan version. Baris lama: keduanya wajib. `deleted` = soft delete, false = pulihkan. */
const rowRef = {
  id: id.optional(),
  version: z.string().min(1).optional(),
  deleted: z.boolean().optional(),
};
type RowRef = { id?: string | undefined; version?: string | undefined };
const versioned = <T extends z.ZodType<RowRef>>(s: T) =>
  s.refine((r) => !r.id || !!r.version, {
    message: 'Versi data tidak ada. Muat ulang halaman.',
    path: ['version'],
  });

export interface Versioned {
  id: string;
  version: string;
  deleted: boolean;
}

// ---------------------------------------------------------------- SLA (gambar 10)

export const slaSave = z.object({
  workflowId: id,
  rows: z
    .array(
      z.object({
        stageId: id,
        partyId: id,
        warningPct: z
          .number({ error: 'Isi angka 1 sampai 100.' })
          .int('Isi angka bulat.')
          .min(1, 'Paling kecil 1.')
          .max(100, 'Paling besar 100.'),
        isActive: z.boolean(),
        cells: z.array(
          versioned(
            z.object({
              id: id.optional(),
              version: z.string().min(1).optional(),
              priorityId: id,
              // null = target untuk kombinasi ini dihapus.
              targetDays: z
                .number({ error: 'Isi jumlah hari kerja.' })
                .int('Isi angka bulat.')
                .min(1, 'Paling kecil 1 hari.')
                .max(365, 'Paling besar 365 hari.')
                .nullable(),
            }),
          ),
        ),
      }),
    )
    .max(500),
});
export type SlaSave = z.input<typeof slaSave>;

export interface SlaCell {
  id: string;
  version: string;
  targetDays: number;
}
export interface SlaRow {
  stageId: string;
  stageName: string;
  stagePosition: number;
  stageActive: boolean;
  partyId: string;
  partyName: string;
  /** true = pemegang bawaan tahap ini; baris ini selalu tampil. */
  isDefault: boolean;
  warningPct: number;
  isActive: boolean;
  /** Per priorityId. Tidak ada = belum punya target (kekurangan). */
  cells: Record<string, SlaCell>;
}
export interface SlaPage {
  workflowId: string;
  workflows: { id: string; name: string }[];
  priorities: { id: string; code: string; name: string }[];
  rows: SlaRow[];
  /** Kombinasi tahap aktif, pemegang bawaan, dan prioritas aktif yang belum punya target aktif. */
  gaps: number;
}

// ---------------------------------------------------------------- Prioritas (gambar 11)

export const prioritySave = z.object({
  rows: z
    .array(
      versioned(
        z.object({
          ...rowRef,
          code: text('Kode', 10),
          name: text('Nama', 60),
          guideQuestion: text('Pertanyaan penentu', 300),
          guideExample: optionalText(300),
          requiresReason: z.boolean(),
          isActive: z.boolean(),
        }),
      ),
    )
    .max(50),
});
export type PrioritySave = z.input<typeof prioritySave>;
export interface PriorityRow extends Versioned {
  code: string;
  name: string;
  level: number;
  guideQuestion: string;
  guideExample: string | null;
  requiresReason: boolean;
  isActive: boolean;
  activeUse: number;
  everUsed: boolean;
}

// ---------------------------------------------------------------- Alur kerja (gambar 12)

export const REQUIRED_DOCUMENTS = ['rf', 'po', 'handover'] as const;
export const stageSave = z.object({
  workflowId: id,
  rows: z
    .array(
      versioned(
        z.object({
          ...rowRef,
          name: text('Nama tahap', 80),
          position: z
            .number({ error: 'Isi nomor urut.' })
            .int('Isi angka bulat.')
            .min(1, 'Paling kecil 1.')
            .max(999, 'Paling besar 999.'),
          defaultPartyId: id,
          evidenceRequired: z.boolean(),
          requiresDocument: z.enum(REQUIRED_DOCUMENTS).nullable(),
          isActive: z.boolean(),
        }),
      ),
    )
    .max(100),
});
export type StageSave = z.input<typeof stageSave>;
export interface StageRow extends Versioned {
  name: string;
  position: number;
  defaultPartyId: string;
  evidenceRequired: boolean;
  requiresDocument: (typeof REQUIRED_DOCUMENTS)[number] | null;
  isActive: boolean;
  activeUse: number;
  everUsed: boolean;
}
export interface StagePage {
  workflowId: string;
  workflowName: string;
  workflows: { id: string; name: string }[];
  rows: StageRow[];
}

// ---------------------------------------------------------------- Kalender (gambar 13)

export const HOLIDAY_KINDS = ['national', 'campus'] as const;
export const calendarSave = z.object({
  holidays: z
    .array(
      versioned(
        z.object({
          ...rowRef,
          day: z.iso.date('Isi tanggal.'),
          name: text('Keterangan', 120),
          kind: z.enum(HOLIDAY_KINDS, 'Pilih jenisnya.'),
        }),
      ),
    )
    .max(400),
  workDays: z
    .array(
      z.object({
        isoDay: z.number().int().min(1).max(7),
        id: id,
        version: z.string().min(1),
        isWorking: z.boolean(),
      }),
    )
    .max(7),
});
export type CalendarSave = z.input<typeof calendarSave>;
export interface HolidayRow extends Versioned {
  day: string;
  name: string;
  kind: (typeof HOLIDAY_KINDS)[number];
}
export interface WorkDayRow {
  id: string;
  version: string;
  isoDay: number;
  isWorking: boolean;
}
export interface CalendarPage {
  holidays: HolidayRow[];
  workDays: WorkDayRow[];
}

// ---------------------------------------------------------------- Data master (gambar 14)

const active = { isActive: z.boolean() };
export const REASON_KINDS = ['hold', 'return', 'cancel'] as const;
export const masterSave = z.object({
  parties: z
    .array(
      versioned(
        z.object({
          ...rowRef,
          ...active,
          name: text('Nama', 60),
          isInternal: z.boolean(),
          color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Pilih warna.'),
        }),
      ),
    )
    .max(50)
    .default([]),
  packageTypes: z
    .array(versioned(z.object({ ...rowRef, ...active, name: text('Nama', 60) })))
    .max(100)
    .default([]),
  channels: z
    .array(
      versioned(z.object({ ...rowRef, ...active, name: text('Nama', 60), needsWrittenSummary: z.boolean() })),
    )
    .max(100)
    .default([]),
  reasons: z
    .array(
      versioned(
        z.object({
          ...rowRef,
          ...active,
          name: text('Nama', 120),
          kind: z.enum(REASON_KINDS, 'Pilih jenis alasan.'),
          pausesSla: z.boolean(),
        }),
      ),
    )
    .max(200)
    .default([]),
  documentTypes: z
    .array(versioned(z.object({ ...rowRef, ...active, name: text('Nama', 60) })))
    .max(100)
    .default([]),
  workflows: z
    .array(versioned(z.object({ ...rowRef, ...active, name: text('Nama', 60) })))
    .max(20)
    .default([]),
});
export type MasterSave = z.input<typeof masterSave>;
export type MasterGroup = keyof z.output<typeof masterSave>;
export interface MasterRow extends Versioned {
  name: string;
  isActive: boolean;
  activeUse: number;
}
export interface MasterPage {
  parties: (MasterRow & { isInternal: boolean; color: string })[];
  packageTypes: MasterRow[];
  channels: (MasterRow & { needsWrittenSummary: boolean })[];
  reasons: (MasterRow & { kind: (typeof REASON_KINDS)[number]; pausesSla: boolean })[];
  documentTypes: MasterRow[];
  workflows: MasterRow[];
}

// ---------------------------------------------------------------- Vendor dan kontak (belum ada di mockup)

const email = z
  .string()
  .trim()
  .max(200)
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Format email tidak valid.');
export const vendorSave = z.object({
  vendors: z
    .array(
      versioned(
        z.object({
          ...rowRef,
          ...active,
          name: text('Nama vendor', 120),
          phone: optionalText(40),
          email,
          address: optionalText(300),
          note: optionalText(500),
        }),
      ),
    )
    .max(500)
    .default([]),
  contacts: z
    .array(
      versioned(
        z.object({
          ...rowRef,
          ...active,
          name: text('Nama kontak', 120),
          partyId: id,
          vendorId: id.nullish().transform((v) => v ?? null),
          phone: optionalText(40),
          email,
        }),
      ),
    )
    .max(1000)
    .default([]),
});
export type VendorSave = z.input<typeof vendorSave>;
export interface VendorRow extends Versioned {
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  note: string | null;
  isActive: boolean;
  activeUse: number;
}
export interface ContactRow extends Versioned {
  name: string;
  partyId: string;
  vendorId: string | null;
  phone: string | null;
  email: string | null;
  isActive: boolean;
}
export interface VendorPage {
  vendors: VendorRow[];
  contacts: ContactRow[];
  parties: { id: string; name: string; isInternal: boolean; isActive: boolean }[];
}

// ---------------------------------------------------------------- Pengguna (gambar 15)

export const userSave = z.object({
  rows: z
    .array(
      versioned(
        z.object({
          ...rowRef,
          name: text('Nama', 120),
          // Hanya dipakai untuk pengguna baru; username lama tidak diubah.
          username: z
            .string()
            .trim()
            .toLowerCase()
            .regex(
              /^[a-z0-9._-]{3,40}$/,
              'Username 3 sampai 40 huruf kecil, angka, titik, garis bawah, atau strip.',
            )
            .optional(),
          roleId: id,
          isActive: z.boolean(),
          // Pengguna baru: password awal wajib. Pengguna lama: diisi = atur ulang password.
          password: z.string().max(200).optional(),
        }),
      ),
    )
    .max(500),
});
export type UserSave = z.input<typeof userSave>;
export interface UserRow extends Versioned {
  name: string;
  username: string;
  roleId: string | null;
  roleName: string | null;
  /** Lebih dari satu role (dari sebelum admin panel ada). Menyimpan role baru menggantikan semuanya. */
  otherRoles: string[];
  permissions: string[];
  isActive: boolean;
  mustChangePassword: boolean;
  activeUse: number;
  isSelf: boolean;
}
export interface UserPage {
  rows: UserRow[];
  roles: { id: string; name: string; permissions: string[] }[];
  passwordMinLength: number;
}

// ---------------------------------------------------------------- Role dan izin (belum ada di mockup)

export const roleSave = z.object({
  rows: z
    .array(
      versioned(
        z.object({
          ...rowRef,
          name: text('Nama role', 60),
          permissions: z.array(z.string().min(1).max(60)).max(50),
        }),
      ),
    )
    .max(100),
});
export type RoleSave = z.input<typeof roleSave>;
export interface RoleRow extends Versioned {
  name: string;
  permissions: string[];
  userCount: number;
}
export interface RolePage {
  rows: RoleRow[];
  permissions: { code: string; description: string }[];
}

// ---------------------------------------------------------------- Umum (gambar 16)

/**
 * Aturan isian per kunci pengaturan. Kunci adalah kontrak antara kode dan database (seperti kode izin),
 * bukan data master. Kunci yang belum dikenal tetap bisa diubah dengan tipe nilainya sekarang.
 */
export type SettingRule =
  | { kind: 'int'; min: number; max: number }
  | { kind: 'text'; max: number; pattern?: RegExp; patternMessage?: string }
  | { kind: 'bool' }
  | { kind: 'timezone' };
export const SETTING_RULES: Record<string, SettingRule> = {
  'app.name': { kind: 'text', max: 60 },
  'app.timezone': { kind: 'timezone' },
  'attachment.max_mb': { kind: 'int', min: 1, max: 100 },
  'followup.stale_days': { kind: 'int', min: 1, max: 60 },
  'reminder.time': {
    kind: 'text',
    max: 5,
    pattern: /^([01]\d|2[0-3]):[0-5]\d$/,
    patternMessage: 'Tulis jam dengan format 07:00.',
  },
  'log.read_retention_months': { kind: 'int', min: 1, max: 120 },
  'evidence.required': { kind: 'bool' },
  'auth.session_hours': { kind: 'int', min: 1, max: 168 },
  'auth.login_max_failures': { kind: 'int', min: 3, max: 100 },
  'auth.login_max_failures_ip': { kind: 'int', min: 5, max: 1000 },
  'auth.login_window_minutes': { kind: 'int', min: 1, max: 1440 },
  'auth.password_min_length': { kind: 'int', min: 8, max: 128 },
};

export const settingsSave = z.object({
  rows: z
    .array(
      z.object({ id: id, version: z.string().min(1), value: z.union([z.string(), z.number(), z.boolean()]) }),
    )
    .max(100),
});
export type SettingsSave = z.input<typeof settingsSave>;
export interface SettingRow {
  id: string;
  version: string;
  key: string;
  description: string;
  value: string | number | boolean;
}

export interface BackupStatus {
  lastSuccessAt: string | null;
  lastSuccessName: string | null;
  /** Awal rentang yang bisa dipulihkan: backup dasar tertua yang masih disimpan (UTC, nama folder). */
  earliest: string | null;
  lastArchivedAt: string | null;
  lastFailureAt: string | null;
  lastFailureNote: string | null;
  archiveFailedAt: string | null;
  /** Backup berhasil terakhir lebih tua dari 26 jam, atau belum pernah ada. */
  backupStale: boolean;
  /** Pengarsipan WAL gagal setelah arsip terakhir yang berhasil. */
  archiveFailing: boolean;
}
export interface GeneralPage {
  settings: SettingRow[];
  version: {
    version: string;
    commit: string;
    branch: string;
    builtAt: string;
    slot: string | null;
    appEnv: string;
  };
  backup: BackupStatus;
}

/** Jawaban setiap Simpan di admin: halaman yang sudah diperbarui, supaya form langsung memakai versi baru. */
export interface SaveResult<T> {
  page: T;
  changed: number;
}
