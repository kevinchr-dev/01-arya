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

export const publicConfig = z.object({
  appName: z.string(),
  appEnv: z.enum(APP_ENVS),
  version: z.string(),
  timezone: z.string(),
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

/** Bentuk jawaban error API. */
export const apiError = z.object({
  message: z.string(),
  fields: z.record(z.string(), z.string()).optional(),
  code: z.string().optional(),
  detail: z.unknown().optional(),
});
export type ApiError = z.infer<typeof apiError>;
