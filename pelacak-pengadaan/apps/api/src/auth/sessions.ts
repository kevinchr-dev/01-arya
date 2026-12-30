import { createHash, randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import { sql } from 'kysely';
import type { Database, Tx } from '../db/database.js';
import type { SessionUser } from '../common/context.js';
import { readNumberSettings } from '../common/settings.js';

export const SESSION_COOKIE = 'pelacak_sesi';

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Token acak 256 bit. Yang disimpan di database hanya hash SHA-256-nya. */
export async function createSession(
  trx: Tx,
  userId: string,
  req: Request,
): Promise<{ token: string; expiresAt: Date }> {
  const { 'auth.session_hours': hours } = await readNumberSettings(trx, ['auth.session_hours']);
  const token = randomBytes(32).toString('base64url');
  const row = await trx
    .insertInto('sessions')
    .values({
      user_id: userId,
      token_hash: hashToken(token),
      expires_at: sql<Date>`now() + make_interval(hours => ${hours})`,
      ip_address: req.ip ?? null,
      user_agent: req.get('user-agent') ?? null,
    })
    .returning('expires_at')
    .executeTakeFirstOrThrow();
  return { token, expiresAt: row.expires_at };
}

export function readSessionToken(req: Request): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === SESSION_COOKIE) {
      const v = part.slice(i + 1).trim();
      return v === '' ? null : decodeURIComponent(v);
    }
  }
  return null;
}

export function setSessionCookie(res: Response, token: string, expiresAt: Date, secure: boolean): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: Response, secure: boolean): void {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure, sameSite: 'lax', path: '/' });
}

/** Sesi yang masih berlaku beserta izin penggunanya, atau null. */
export async function resolveSession(
  db: Database,
  requestId: string,
  token: string,
): Promise<SessionUser | null> {
  return db.withTx({ userId: null, requestId }, async (trx) => {
    const s = await trx
      .selectFrom('sessions as s')
      .innerJoin('users as u', 'u.id', 's.user_id')
      .select(['s.id as sessionId', 'u.id as userId', 'u.name', 'u.username', 'u.must_change_password'])
      .where('s.token_hash', '=', hashToken(token))
      .where('s.deleted_at', 'is', null)
      .where('s.expires_at', '>', sql<Date>`now()`)
      .where('u.deleted_at', 'is', null)
      .where('u.is_active', '=', true)
      .executeTakeFirst();
    if (!s) return null;
    const grants = await trx
      .selectFrom('user_roles as ur')
      .innerJoin('roles as r', 'r.id', 'ur.role_id')
      .leftJoin('role_permissions as rp', (j) =>
        j.onRef('rp.role_id', '=', 'r.id').on('rp.deleted_at', 'is', null),
      )
      .leftJoin('permissions as p', 'p.id', 'rp.permission_id')
      .select(['r.name as role', 'p.code'])
      .where('ur.user_id', '=', s.userId)
      .where('ur.deleted_at', 'is', null)
      .where('r.deleted_at', 'is', null)
      .execute();
    return {
      sessionId: s.sessionId,
      userId: s.userId,
      name: s.name,
      username: s.username,
      mustChangePassword: s.must_change_password,
      roles: [...new Set(grants.map((g) => g.role))].sort(),
      permissions: new Set(grants.map((g) => g.code).filter((c): c is string => c !== null)),
    };
  });
}
