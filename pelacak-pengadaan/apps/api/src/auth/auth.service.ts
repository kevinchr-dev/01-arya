import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { sql } from 'kysely';
import type { ChangePasswordInput, LoginInput, Me } from '@pelacak/shared';
import { DATABASE, txContext, type SessionUser } from '../common/context.js';
import { AppError } from '../common/errors.js';
import { readNumberSettings } from '../common/settings.js';
import type { Database } from '../db/database.js';
import { writeRequestLog } from '../log/system-log.js';
import { hashPassword, verifyPassword } from './password.js';
import { createSession } from './sessions.js';

const LOGIN_FAILED = 'Username atau password salah.';

export function toMe(s: SessionUser): Me {
  return {
    id: s.userId,
    name: s.name,
    username: s.username,
    mustChangePassword: s.mustChangePassword,
    roles: s.roles,
    permissions: [...s.permissions].sort(),
  };
}

@Injectable()
export class AuthService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Mengembalikan token sesi baru. Login gagal dicatat sebagai satu baris log write. */
  async login(req: Request, input: LoginInput): Promise<{ token: string; expiresAt: Date }> {
    const ip = req.ip ?? null;
    // 1. Baca saja. Pemeriksaan password (lambat) dilakukan di luar transaksi.
    const pre = await this.db.withTx(txContext(req), async (trx) => {
      const s = await readNumberSettings(trx, [
        'auth.login_max_failures',
        'auth.login_max_failures_ip',
        'auth.login_window_minutes',
      ]);
      const fails = await trx
        .selectFrom('system_logs')
        .select([
          sql<number>`count(*) FILTER (WHERE actor_label = ${input.username})::int`.as('account'),
          sql<number>`count(*) FILTER (WHERE ip_address = ${ip}::inet)::int`.as('ip'),
        ])
        .where('log_class', '=', 'write')
        .where('action', '=', 'login')
        .where('outcome', '=', 'failed')
        .where(
          'occurred_at',
          '>',
          sql<Date>`now() - make_interval(mins => ${s['auth.login_window_minutes']})`,
        )
        .executeTakeFirstOrThrow();
      const user = await trx
        .selectFrom('users')
        .select(['id', 'name', 'password_hash', 'is_active'])
        .where('username', '=', input.username)
        .where('deleted_at', 'is', null)
        .executeTakeFirst();
      const limited =
        fails.account >= s['auth.login_max_failures'] ||
        (ip !== null && fails.ip >= s['auth.login_max_failures_ip']);
      return { user, limited };
    });

    const fail = async (reason: string, status: number, message: string): Promise<never> => {
      await this.db.withTx(txContext(req), (trx) =>
        writeRequestLog(trx, req, {
          logClass: 'write',
          action: 'login',
          outcome: 'failed',
          status,
          userId: pre.user?.id ?? null,
          actorLabel: input.username,
          detail: { reason },
        }),
      );
      throw new AppError(status, message, { code: reason });
    };

    if (pre.limited) {
      return fail(
        'rate_limited',
        HttpStatus.TOO_MANY_REQUESTS,
        'Terlalu banyak percobaan login. Coba lagi beberapa menit lagi.',
      );
    }
    const ok =
      (await verifyPassword(pre.user?.password_hash, input.password)) && pre.user?.is_active === true;
    if (!ok || !pre.user) return fail('wrong_credentials', HttpStatus.UNAUTHORIZED, LOGIN_FAILED);

    // 2. Sesi baru dan catatan login berhasil, dalam satu transaksi.
    const user = pre.user;
    return this.db.withTx({ userId: user.id, requestId: req.ctx.requestId }, async (trx) => {
      const session = await createSession(trx, user.id, req);
      await writeRequestLog(trx, req, {
        logClass: 'write',
        action: 'login',
        status: 200,
        userId: user.id,
        actorLabel: user.name,
      });
      return session;
    });
  }

  async logout(req: Request): Promise<void> {
    const session = req.ctx.session;
    if (!session) return;
    await this.db.withTx(txContext(req), (trx) =>
      trx
        .updateTable('sessions')
        .set({ deleted_at: sql<Date>`now()` })
        .where('id', '=', session.sessionId)
        .where('deleted_at', 'is', null)
        .execute(),
    );
  }

  /** Mengganti password, mencabut semua sesi, lalu menerbitkan sesi baru untuk perangkat ini. */
  async changePassword(
    req: Request,
    input: ChangePasswordInput,
  ): Promise<{ token: string; expiresAt: Date }> {
    const session = req.ctx.session!;
    const pre = await this.db.withTx(txContext(req), async (trx) => {
      const s = await readNumberSettings(trx, ['auth.password_min_length']);
      const user = await trx
        .selectFrom('users')
        .select(['password_hash', sql<string>`updated_at::text`.as('version')])
        .where('id', '=', session.userId)
        .executeTakeFirstOrThrow();
      return { minLength: s['auth.password_min_length'], user };
    });

    if (!(await verifyPassword(pre.user.password_hash, input.currentPassword))) {
      throw new AppError(HttpStatus.UNPROCESSABLE_ENTITY, 'Periksa lagi isian yang ditandai.', {
        fields: { currentPassword: 'Password sekarang salah.' },
      });
    }
    if (input.newPassword.length < pre.minLength) {
      throw new AppError(HttpStatus.UNPROCESSABLE_ENTITY, 'Periksa lagi isian yang ditandai.', {
        fields: { newPassword: `Password baru minimal ${pre.minLength} karakter.` },
      });
    }
    if (input.newPassword === input.currentPassword) {
      throw new AppError(HttpStatus.UNPROCESSABLE_ENTITY, 'Periksa lagi isian yang ditandai.', {
        fields: { newPassword: 'Password baru harus berbeda dari password sekarang.' },
      });
    }
    const newHash = await hashPassword(input.newPassword);

    return this.db.withTx(txContext(req), async (trx) => {
      const r = await trx
        .updateTable('users')
        .set({ password_hash: newHash, must_change_password: false })
        .where('id', '=', session.userId)
        .where(sql<boolean>`updated_at::text = ${pre.user.version}`)
        .executeTakeFirst();
      if (r.numUpdatedRows === 0n) {
        throw new AppError(
          HttpStatus.CONFLICT,
          'Akun ini baru saja diubah di tempat lain. Muat ulang lalu coba lagi.',
        );
      }
      await trx
        .updateTable('sessions')
        .set({ deleted_at: sql<Date>`now()` })
        .where('user_id', '=', session.userId)
        .where('deleted_at', 'is', null)
        .execute();
      return createSession(trx, session.userId, req);
    });
  }
}
