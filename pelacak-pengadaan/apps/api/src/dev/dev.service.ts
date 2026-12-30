import { Inject, Injectable } from '@nestjs/common';
import { access, constants, statfs } from 'node:fs/promises';
import { sql } from 'kysely';
import { WORKER_LOCK_KEY, type DevInfo } from '@pelacak/shared';
import { CONFIG, DATABASE, type RequestContext } from '../common/context.js';
import { lastMigration, pendingMigrations } from '../common/migrations.js';
import type { Config } from '../config.js';
import type { Database, Tx } from '../db/database.js';
import { isPgError } from '../db/errors.js';

const startedAt = new Date().toISOString();

type Section<T> = { ok: true; data: T } | { ok: false; error: string };

/**
 * Alasan kegagalan yang aman ditampilkan tanpa login: tidak memuat alamat, path, atau password.
 */
function reason(err: unknown): string {
  if (isPgError(err)) return `Database menolak (${err.code})`;
  const code = (err as { code?: string }).code;
  if (code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'ETIMEDOUT' || code === 'EAI_AGAIN') {
    return 'Tidak bisa terhubung ke database';
  }
  if (code === 'EACCES' || code === 'EROFS') return 'Tidak punya izin menulis';
  if (code === 'ENOENT') return 'Folder tidak ditemukan';
  return 'Gagal diperiksa';
}

async function section<T>(fn: () => Promise<T>): Promise<Section<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    return { ok: false, error: reason(err) };
  }
}

@Injectable()
export class DevService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CONFIG) private readonly cfg: Config,
  ) {}

  private read<T>(ctx: RequestContext, fn: (trx: Tx) => Promise<T>): Promise<T> {
    return this.db.withTx({ userId: null, requestId: ctx.requestId }, fn);
  }

  async info(ctx: RequestContext): Promise<DevInfo> {
    const b = this.cfg.build;
    const [database, worker, storage, backup, calendar, builds] = await Promise.all([
      section(async () => {
        const t0 = performance.now();
        await this.read(ctx, (trx) => sql`SELECT 1`.execute(trx));
        const latencyMs = Math.round(performance.now() - t0);
        return this.read(ctx, async (trx) => {
          const v = await sql<{ v: string; size: number }>`
            SELECT current_setting('server_version') AS v, pg_database_size(current_database()) AS size`.execute(
            trx,
          );
          const last = await lastMigration(trx);
          return {
            latencyMs,
            postgresVersion: v.rows[0]!.v.split(' ')[0]!,
            lastMigration: last?.file.replace(/^migrations\//, '') ?? null,
            lastMigrationAt: last?.appliedAt.toISOString() ?? null,
            pendingMigrations: (await pendingMigrations(trx, this.cfg.migrationsDir)).map((f) =>
              f.replace(/^migrations\//, ''),
            ),
            sizeBytes: v.rows[0]!.size,
          };
        });
      }),
      section(() =>
        this.read(ctx, async (trx) => {
          const r = await sql<{ active: boolean }>`
            SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND granted
                           AND classid = 0 AND objid = ${WORKER_LOCK_KEY} AND objsubid = 1) AS active`.execute(
            trx,
          );
          return { active: r.rows[0]!.active };
        }),
      ),
      section(async () => {
        await access(this.cfg.storagePath, constants.W_OK);
        const s = await statfs(this.cfg.storagePath);
        return { writable: true, freeBytes: s.bavail * s.bsize };
      }),
      section(() =>
        this.read(ctx, async (trx) => {
          const row = await trx
            .selectFrom('system_logs')
            .select(['occurred_at', 'outcome', sql<string | null>`detail->>'note'`.as('note')])
            .where('log_class', '=', 'write')
            .where('action', '=', 'job')
            .where(sql<boolean>`detail->>'job' = 'backup'`)
            .orderBy('occurred_at', 'desc')
            .limit(1)
            .executeTakeFirst();
          return row ? { at: row.occurred_at.toISOString(), outcome: row.outcome, note: row.note } : null;
        }),
      ),
      section(() =>
        this.read(ctx, async (trx) => {
          const tz = await sql<{ tz: string }>`SELECT app_timezone() AS tz`.execute(trx);
          const days = await trx
            .selectFrom('work_days')
            .select('iso_day')
            .where('is_working', '=', true)
            .where('deleted_at', 'is', null)
            .orderBy('iso_day')
            .execute();
          const next = await trx
            .selectFrom('holidays')
            .select(['day', 'name'])
            .where('deleted_at', 'is', null)
            .where('day', '>=', sql<string>`local_date(now())`)
            .orderBy('day')
            .limit(1)
            .executeTakeFirst();
          return {
            timezone: tz.rows[0]!.tz,
            workDays: days.map((d) => d.iso_day),
            nextHoliday: next ? { day: next.day, name: next.name } : null,
          };
        }),
      ),
      section(() =>
        this.read(ctx, async (trx) => {
          const rows = await trx
            .selectFrom('deployments')
            .select(['deployed_at', 'version', 'git_commit', 'last_migration', 'note', 'outcome'])
            .orderBy('deployed_at', 'desc')
            .limit(20)
            .execute();
          return rows.map((r) => ({
            deployedAt: r.deployed_at.toISOString(),
            version: r.version,
            commit: r.git_commit,
            lastMigration: r.last_migration,
            note: r.note,
            outcome: r.outcome,
          }));
        }),
      ),
    ]);

    return {
      app: {
        ok: true,
        data: {
          version: b.version,
          builtAt: b.builtAt,
          mode: this.cfg.appEnv,
          commit: b.commit,
          branch: b.branch,
          nodeVersion: process.version,
          startedAt,
        },
      },
      database,
      support: { worker, storage, backup },
      calendar,
      builds,
    };
  }
}
