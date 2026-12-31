// Satu-satunya modul yang membaca process.env. Bagian lain memakai objek Config yang sudah divalidasi.
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { appEnvError, type AppEnv } from '@pelacak/shared';

export interface BuildInfo {
  version: string;
  commit: string;
  branch: string;
  builtAt: string;
  lastMigration: string | null;
}

export interface Config {
  appEnv: AppEnv;
  isDevelopment: boolean;
  db: { host: string; port: number; database: string; user: 'app_api'; password: string; poolMax: number };
  /** Asal halaman aplikasi yang boleh mengirim request pengubah data (cek Origin). */
  appOrigins: string[];
  /** false, jumlah hop proxy (angka), atau daftar alamat/subnet proxy. */
  trustProxy: string | number | false;
  /** Slot blue-green tempat proses ini berjalan; null di development dan uji. */
  slot: 'blue' | 'green' | null;
  storagePath: string;
  /** Masa simpan backup (hari). File yatim baru dihapus dari sampah setelah selama ini. */
  backupKeepDays: number;
  migrationsDir: string;
  apiPort: number;
  build: BuildInfo;
}

export class ConfigError extends Error {}

const schema = z.object({
  DB_HOST: z.string().min(1, 'DB_HOST wajib diisi'),
  DB_PORT: z.coerce.number().int().positive().default(5432),
  DB_NAME: z.string().min(1).default('pengadaan'),
  APP_DB_PASSWORD: z.string().min(1, 'APP_DB_PASSWORD wajib diisi'),
  DB_POOL_MAX: z.coerce.number().int().positive().default(10),
  // Satu alamat, atau beberapa dipisah koma (development: localhost dan 127.0.0.1).
  APP_ORIGIN: z
    .string()
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    )
    .pipe(
      z
        .array(z.url('APP_ORIGIN wajib berupa alamat lengkap, mis. https://pengadaan.kampus.ac.id'))
        .min(1, 'APP_ORIGIN wajib diisi'),
    ),
  TRUST_PROXY: z.string().default(''),
  APP_SLOT: z.enum(['', 'blue', 'green'], 'APP_SLOT harus blue, green, atau kosong').default(''),
  STORAGE_PATH: z.string().min(1).default('/data/files'),
  BACKUP_KEEP_DAYS: z.coerce.number().int().positive('BACKUP_KEEP_DAYS harus angka hari').default(14),
  MIGRATIONS_DIR: z.string().min(1).default('/app/db/migrations'),
  API_PORT: z.coerce.number().int().positive().default(3000),
  BUILD_INFO_PATH: z.string().min(1).default('/app/build-info.json'),
});

const buildSchema = z.object({
  version: z.string(),
  commit: z.string(),
  branch: z.string(),
  builtAt: z.string(),
  lastMigration: z.string().nullable(),
});

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const envProblem = appEnvError(env.APP_ENV);
  if (envProblem) throw new ConfigError(envProblem);
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigError(
      'Konfigurasi tidak lengkap: ' +
        parsed.error.issues.map((i) => `${String(i.path[0])}: ${i.message}`).join('; '),
    );
  }
  const e = parsed.data;
  let build: BuildInfo;
  try {
    build = buildSchema.parse(JSON.parse(readFileSync(e.BUILD_INFO_PATH, 'utf8')));
  } catch {
    throw new ConfigError(
      `Info build tidak terbaca di ${e.BUILD_INFO_PATH}. Jalankan scripts/build-info.mjs.`,
    );
  }
  const appEnv = env.APP_ENV as AppEnv;
  return {
    appEnv,
    isDevelopment: appEnv === 'development',
    db: {
      host: e.DB_HOST,
      port: e.DB_PORT,
      database: e.DB_NAME,
      user: 'app_api',
      password: e.APP_DB_PASSWORD,
      poolMax: e.DB_POOL_MAX,
    },
    appOrigins: e.APP_ORIGIN.map((u) => new URL(u).origin),
    // Angka = jumlah proxy di depan API (proxy aplikasi, lalu proxy kampus). Selain itu daftar alamat/subnet.
    trustProxy:
      e.TRUST_PROXY === '' ? false : /^\d+$/.test(e.TRUST_PROXY) ? Number(e.TRUST_PROXY) : e.TRUST_PROXY,
    slot: e.APP_SLOT === '' ? null : e.APP_SLOT,
    storagePath: e.STORAGE_PATH,
    backupKeepDays: e.BACKUP_KEEP_DAYS,
    migrationsDir: e.MIGRATIONS_DIR,
    apiPort: e.API_PORT,
    build,
  };
}

/** Untuk titik masuk (API, worker, CLI): berhenti dengan pesan jelas kalau konfigurasinya salah. */
export function loadConfigOrExit(): Config {
  try {
    return loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(`GAGAL MULAI: ${err.message}`);
      process.exit(1);
    }
    throw err;
  }
}
