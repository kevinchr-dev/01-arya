import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { PERMISSIONS } from '@pelacak/shared';
import { hashPassword } from '../auth/password.js';
import { readNumberSettings } from '../common/settings.js';
import type { Database } from '../db/database.js';

export class FirstAdminError extends Error {}

/**
 * Membuat admin pertama. Hanya bisa kalau belum ada pengguna aktif dengan izin user.manage.
 * Role yang diberikan: role yang memiliki SEMUA izin, dicari lewat izinnya, bukan lewat namanya.
 */
export async function createFirstAdmin(
  db: Database,
  input: { username: string; name: string; password: string },
): Promise<{ id: string; role: string }> {
  const username = input.username.trim().toLowerCase();
  const name = input.name.trim();
  if (!/^[a-z0-9._-]{2,}$/.test(username)) {
    throw new FirstAdminError(
      'Username minimal 2 karakter: huruf kecil, angka, titik, garis bawah, atau tanda hubung.',
    );
  }
  if (name === '') throw new FirstAdminError('Nama wajib diisi.');
  const ctx = { userId: null, requestId: randomUUID() }; // scan-ok: request id, bukan ID tabel

  const minLength = await db.withTx(ctx, async (trx) => {
    const s = await readNumberSettings(trx, ['auth.password_min_length']);
    return s['auth.password_min_length'];
  });
  if (input.password.length < minLength) throw new FirstAdminError(`Password minimal ${minLength} karakter.`);
  const passwordHash = await hashPassword(input.password);

  return db.withTx(ctx, async (trx) => {
    const existing = await trx
      .selectFrom('users as u')
      .innerJoin('user_roles as ur', 'ur.user_id', 'u.id')
      .innerJoin('roles as r', 'r.id', 'ur.role_id')
      .innerJoin('role_permissions as rp', 'rp.role_id', 'r.id')
      .innerJoin('permissions as p', 'p.id', 'rp.permission_id')
      .select('u.id')
      .where('p.code', '=', PERMISSIONS.userManage)
      .where('u.is_active', '=', true)
      .where('u.deleted_at', 'is', null)
      .where('ur.deleted_at', 'is', null)
      .where('r.deleted_at', 'is', null)
      .where('rp.deleted_at', 'is', null)
      .executeTakeFirst();
    if (existing) {
      throw new FirstAdminError('Admin sudah ada. Pengguna berikutnya dibuat lewat Admin > Pengguna.');
    }
    const role = await trx
      .selectFrom('roles as r')
      .select(['r.id', 'r.name'])
      .where('r.deleted_at', 'is', null)
      .where(({ not, exists, selectFrom }) =>
        not(
          exists(
            selectFrom('permissions as p')
              .select(sql`1`.as('x'))
              .where(({ not: n, exists: e, selectFrom: sf }) =>
                n(
                  e(
                    sf('role_permissions as rp')
                      .select(sql`1`.as('y'))
                      .whereRef('rp.role_id', '=', 'r.id')
                      .whereRef('rp.permission_id', '=', 'p.id')
                      .where('rp.deleted_at', 'is', null),
                  ),
                ),
              ),
          ),
        ),
      )
      .orderBy('r.id')
      .executeTakeFirst();
    if (!role)
      throw new FirstAdminError('Tidak ada role yang memiliki semua izin. Periksa data role di database.');

    const user = await trx
      .insertInto('users')
      .values({ name, username, password_hash: passwordHash, must_change_password: false })
      .returning('id')
      .executeTakeFirstOrThrow();
    await trx.insertInto('user_roles').values({ user_id: user.id, role_id: role.id }).execute();
    return { id: user.id, role: role.name };
  });
}
