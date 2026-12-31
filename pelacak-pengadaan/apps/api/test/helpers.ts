import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import request from 'supertest';
import { inject } from 'vitest';
import type { AppEnv } from '@pelacak/shared';
import { createApp } from '../src/app.js';
import type { AppOptions } from '../src/app.module.js';
import { hashPassword } from '../src/auth/password.js';
import type { Config } from '../src/config.js';
import { Database } from '../src/db/database.js';
import { createPool } from '../src/db/pool.js';

export const ORIGIN = 'http://aplikasi.uji';

export function testConfig(
  over: Partial<Config> & { appEnv?: AppEnv; database?: string; poolMax?: number } = {},
): Config {
  const d = inject('db');
  const { appEnv: env, database, poolMax, ...rest } = over;
  const appEnv = env ?? 'development';
  return {
    appEnv,
    isDevelopment: appEnv === 'development',
    db: {
      host: d.host,
      port: d.port,
      database: database ?? d.database,
      user: 'app_api',
      password: d.appPassword,
      poolMax: poolMax ?? 5,
    },
    appOrigins: [ORIGIN],
    // Uji mengirim X-Forwarded-For dari "proxy" di loopback, supaya setiap uji punya IP sendiri.
    trustProxy: 'loopback',
    slot: null,
    storagePath: `${process.env.TMPDIR ?? '/tmp'}/pelacak-uji-files`,
    backupKeepDays: 14,
    migrationsDir: new URL('../../../db/migrations', import.meta.url).pathname,
    apiPort: 0,
    build: {
      version: '9.9.9-uji',
      commit: 'a'.repeat(40),
      branch: 'uji',
      builtAt: '2026-12-28T02:12:00Z',
      lastMigration: null,
    },
    ...rest,
  };
}

/** Akses pemilik database, hanya untuk menyiapkan data uji dan memeriksa hasil. */
export function ownerPool(database?: string): pg.Pool {
  const d = inject('db');
  return new pg.Pool({
    host: d.host,
    port: d.port,
    user: 'pengadaan_owner',
    password: d.ownerPassword,
    database: database ?? d.database,
    max: 2,
  });
}

export interface TestApp {
  app: NestExpressApplication;
  http: ReturnType<typeof request>;
  db: Database;
  owner: pg.Pool;
  cfg: Config;
  close(): Promise<void>;
}

export async function startApp(
  over: Parameters<typeof testConfig>[0] = {},
  opts: AppOptions = {},
): Promise<TestApp> {
  const cfg = testConfig(over);
  const db = new Database(createPool(cfg.db, 'pelacak-uji'));
  const app = await createApp(cfg, db, opts);
  await app.init();
  const owner = ownerPool(cfg.db.database);
  return {
    app,
    http: request(app.getHttpServer()),
    db,
    owner,
    cfg,
    async close() {
      await app.close();
      await db.close();
      await owner.end();
    },
  };
}

export function uniqueName(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

/** IP acak per uji supaya batas login per IP tidak saling mengganggu. */
export function randomIp(): string {
  const b = () => Math.floor(Math.random() * 250) + 1;
  return `10.${b()}.${b()}.${b()}`;
}

/** Role baru dengan izin tertentu (tidak memakai role bawaan). */
export async function createRole(owner: pg.Pool, codes: string[]): Promise<string> {
  const r = await owner.query<{ id: string }>('INSERT INTO roles (name) VALUES ($1) RETURNING id', [
    uniqueName('role'),
  ]);
  const roleId = r.rows[0]!.id;
  if (codes.length) {
    await owner.query(
      `INSERT INTO role_permissions (role_id, permission_id) SELECT $1, id FROM permissions WHERE code = ANY($2::text[])`,
      [roleId, codes],
    );
  }
  return roleId;
}

export async function createUser(
  owner: pg.Pool,
  opts: { permissions?: string[]; mustChangePassword?: boolean; isActive?: boolean; password?: string } = {},
): Promise<{ id: string; username: string; password: string; name: string }> {
  const username = uniqueName('u');
  const password = opts.password ?? 'password-uji-123';
  const name = `Uji ${username}`;
  const r = await owner.query<{ id: string }>(
    `INSERT INTO users (name, username, password_hash, must_change_password, is_active) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [name, username, await hashPassword(password), opts.mustChangePassword ?? false, opts.isActive ?? true],
  );
  const id = r.rows[0]!.id;
  if (opts.permissions) {
    const roleId = await createRole(owner, opts.permissions);
    await owner.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)', [id, roleId]);
  }
  return { id, username, password, name };
}

/** Login, lalu mengembalikan nilai header Cookie untuk request berikutnya. */
export async function login(
  t: TestApp,
  user: { username: string; password: string },
  ip = randomIp(),
): Promise<string> {
  const res = await t.http
    .post('/api/auth/login')
    .set('Origin', ORIGIN)
    .set('X-Forwarded-For', ip)
    .send({ username: user.username, password: user.password });
  if (res.status !== 200) throw new Error(`login gagal: ${res.status} ${JSON.stringify(res.body)}`);
  return cookieFrom(res.headers['set-cookie']);
}

export function cookieFrom(setCookie: unknown): string {
  const list = Array.isArray(setCookie) ? (setCookie as string[]) : [String(setCookie)];
  const c = list.find((x) => x.startsWith('pelacak_sesi='));
  if (!c) throw new Error('cookie sesi tidak ada');
  return c.split(';')[0]!;
}

export async function logRows(owner: pg.Pool, requestId: string | undefined) {
  if (!requestId) throw new Error('respons tidak membawa X-Request-Id');
  const r = await owner.query(
    `SELECT log_class, source, action, outcome, user_id, actor_label, http_method, http_path, http_status, host(ip_address) AS ip, detail
     FROM system_logs WHERE request_id = $1 AND source = 'api'`,
    [requestId],
  );
  return r.rows;
}
