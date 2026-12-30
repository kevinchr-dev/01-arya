import { randomUUID } from 'node:crypto';
import { hashPassword } from '../auth/password.js';
import { readNumberSettings } from '../common/settings.js';
import type { Database } from '../db/database.js';
import { FirstAdminError } from './first-admin.js';

/**
 * Akun yang dipakai ops/deploy.sh untuk uji singkat (login lalu GET /api/auth/me) ke slot baru.
 * Tanpa role, jadi tanpa izin apa pun. Dibuat kalau belum ada; kalau sudah ada, tidak diubah
 * (password tidak pernah ditimpa dari sini).
 */
export async function ensureDeployCheckAccount(
  db: Database,
  input: { username: string; password: string },
): Promise<'dibuat' | 'sudah ada'> {
  const username = input.username.trim().toLowerCase();
  if (!/^[a-z0-9._-]{2,}$/.test(username)) {
    throw new FirstAdminError(
      'Username akun cek tidak valid: huruf kecil, angka, titik, garis bawah, atau tanda hubung.',
    );
  }
  const ctx = { userId: null, requestId: randomUUID() }; // scan-ok: request id, bukan ID tabel
  const found = await db.withTx(ctx, async (trx) => {
    const user = await trx
      .selectFrom('users')
      .select(['id', 'is_active', 'deleted_at'])
      .where('username', '=', username)
      .executeTakeFirst();
    const s = await readNumberSettings(trx, ['auth.password_min_length']);
    return { user, minLength: s['auth.password_min_length'] };
  });
  if (found.user) {
    if (!found.user.is_active || found.user.deleted_at) {
      throw new FirstAdminError(
        `Akun "${username}" ada tetapi nonaktif atau dihapus. Aktifkan lewat Admin, atau pakai username lain.`,
      );
    }
    return 'sudah ada';
  }
  if (input.password.length < found.minLength) {
    throw new FirstAdminError(`Password akun cek minimal ${found.minLength} karakter.`);
  }
  const passwordHash = await hashPassword(input.password);
  await db.withTx(ctx, (trx) =>
    trx
      .insertInto('users')
      .values({ name: 'Pemeriksa deploy', username, password_hash: passwordHash })
      .execute(),
  );
  return 'dibuat';
}
