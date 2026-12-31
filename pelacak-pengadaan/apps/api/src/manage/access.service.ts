// Pengguna (gambar 15), role, dan izin.
// Admin = pengguna aktif yang punya izin user.manage (bukan nama role). Setelah setiap perubahan pengguna
// atau role, transaksi memastikan masih ada minimal satu admin aktif; kalau tidak, semuanya dibatalkan.
import { HttpStatus, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import type { z } from 'zod';
import { PERMISSIONS, type roleSave, type RolePage, type userSave, type UserPage } from '@pelacak/shared';
import { hashPassword } from '../auth/password.js';
import { AppError } from '../common/errors.js';
import { readNumberSettings } from '../common/settings.js';
import type { Tx } from '../db/database.js';
import { applyRow, count, invalid, lockVersioned, rejectDuplicates, type RowOutcome } from './rows.js';

/** Dua admin yang mengubah pengguna bersamaan tidak boleh sama-sama lolos pemeriksaan admin terakhir. */
const ACCESS_LOCK = 72_701_005;

export const LAST_ADMIN_MESSAGE =
  'Harus ada minimal satu admin aktif, yaitu pengguna aktif yang punya izin mengelola pengguna. Perubahan ini dibatalkan.';

@Injectable()
export class AccessService {
  async users(trx: Tx, selfId: string): Promise<UserPage> {
    const rows = await sql<
      Omit<UserPage['rows'][number], 'roleId' | 'roleName' | 'otherRoles' | 'isSelf'> & {
        roles: { id: string; name: string }[];
      }
    >`
      SELECT u.id, u.updated_at::text AS version, false AS deleted, u.name, u.username, u.is_active AS "isActive",
             u.must_change_password AS "mustChangePassword",
             coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name) ORDER BY ur.created_at)
                         FROM user_roles ur JOIN roles r ON r.id = ur.role_id AND r.deleted_at IS NULL
                        WHERE ur.user_id = u.id AND ur.deleted_at IS NULL), '[]') AS roles,
             coalesce((SELECT jsonb_agg(DISTINCT p.code)
                         FROM user_roles ur JOIN roles r ON r.id = ur.role_id AND r.deleted_at IS NULL
                         JOIN role_permissions rp ON rp.role_id = r.id AND rp.deleted_at IS NULL
                         JOIN permissions p ON p.id = rp.permission_id
                        WHERE ur.user_id = u.id AND ur.deleted_at IS NULL), '[]') AS permissions,
             (SELECT count(*)::int FROM v_board b WHERE b.outcome IS NULL AND b.pic_id = u.id) AS "activeUse"
      FROM users u WHERE u.deleted_at IS NULL
      ORDER BY u.is_active DESC, u.name`.execute(trx);
    const roles = await sql<UserPage['roles'][number]>`
      SELECT r.id, r.name,
             coalesce((SELECT jsonb_agg(p.code ORDER BY p.code) FROM role_permissions rp
                         JOIN permissions p ON p.id = rp.permission_id
                        WHERE rp.role_id = r.id AND rp.deleted_at IS NULL), '[]') AS permissions
      FROM roles r WHERE r.deleted_at IS NULL ORDER BY r.name`.execute(trx);
    const { 'auth.password_min_length': min } = await readNumberSettings(trx, ['auth.password_min_length']);
    return {
      rows: rows.rows.map(({ roles: rs, ...u }) => ({
        ...u,
        roleId: rs[0]?.id ?? null,
        roleName: rs[0]?.name ?? null,
        otherRoles: rs.slice(1).map((r) => r.name),
        isSelf: u.id === selfId,
      })),
      roles: roles.rows,
      passwordMinLength: min,
    };
  }

  async saveUsers(trx: Tx, selfId: string, input: z.output<typeof userSave>): Promise<number> {
    await sql`SELECT pg_advisory_xact_lock(${ACCESS_LOCK})`.execute(trx);
    const { 'auth.password_min_length': min } = await readNumberSettings(trx, ['auth.password_min_length']);
    rejectDuplicates(
      input.rows.filter((r) => !r.id),
      (r) => r.username ?? '',
      () => 'rows',
      'Username ini dipakai dua kali.',
    );
    let changed = 0;
    for (const [i, row] of input.rows.entries()) {
      const f = `rows.${i}`;
      const role = await trx
        .selectFrom('roles')
        .select('id')
        .where('id', '=', row.roleId)
        .where('deleted_at', 'is', null)
        .executeTakeFirst();
      if (!role) throw invalid(`${f}.roleId`, 'Role ini tidak ada. Pilih yang lain.');
      const password = row.password?.length ? row.password : null;
      if (password !== null && password.length < min)
        throw invalid(`${f}.password`, `Password paling sedikit ${min} karakter.`);

      let userId: string;
      if (!row.id) {
        if (!row.username) throw invalid(`${f}.username`, 'Username wajib diisi.');
        if (password === null) throw invalid(`${f}.password`, 'Isi password awal untuk pengguna baru.');
        const u = await trx
          .insertInto('users')
          .values({
            name: row.name,
            username: row.username,
            password_hash: await hashPassword(password),
            must_change_password: true,
            is_active: row.isActive,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        userId = u.id;
        changed++;
      } else {
        userId = row.id;
        const cur = await lockVersioned(trx, 'users', row.id, row.version, ['name', 'is_active'], f);
        if (cur.deleted_at !== null) throw invalid(f, 'Pengguna ini sudah dihapus. Muat ulang halaman.');
        if (row.id === selfId && !row.isActive)
          throw invalid(`${f}.isActive`, 'Anda tidak bisa menonaktifkan akun sendiri.');
        const set: Record<string, unknown> = {};
        if (cur.name !== row.name) set.name = row.name;
        if (cur.is_active !== row.isActive) set.is_active = row.isActive;
        if (password !== null) {
          set.password_hash = await hashPassword(password);
          set.must_change_password = true;
        }
        if (Object.keys(set).length) {
          await trx.updateTable('users').set(set).where('id', '=', row.id).execute();
          changed++;
        }
        // Dinonaktifkan atau password diatur ulang: semua sesinya berakhir.
        if ((cur.is_active && !row.isActive) || password !== null) {
          await trx
            .updateTable('sessions')
            .set({ deleted_at: sql`now()` })
            .where('user_id', '=', row.id)
            .where('deleted_at', 'is', null)
            .execute();
        }
      }

      const current = await trx
        .selectFrom('user_roles')
        .select(['id', 'role_id'])
        .where('user_id', '=', userId)
        .where('deleted_at', 'is', null)
        .execute();
      if (current.length !== 1 || current[0]!.role_id !== row.roleId) {
        for (const ur of current.filter((c) => c.role_id !== row.roleId)) {
          await trx
            .updateTable('user_roles')
            .set({ deleted_at: sql`now()` })
            .where('id', '=', ur.id)
            .execute();
        }
        if (!current.some((c) => c.role_id === row.roleId))
          await trx.insertInto('user_roles').values({ user_id: userId, role_id: row.roleId }).execute();
        // Versi pengguna ikut berubah, supaya admin lain yang membuka halaman lama tidak menimpa role ini.
        if (row.id) await sql`UPDATE users SET name = name WHERE id = ${userId}`.execute(trx);
        changed++;
      }
    }
    await requireAdmin(trx);
    return changed;
  }

  async roles(trx: Tx): Promise<RolePage> {
    const rows = await sql<RolePage['rows'][number]>`
      SELECT r.id, r.updated_at::text AS version, r.deleted_at IS NOT NULL AS deleted, r.name,
             coalesce((SELECT jsonb_agg(p.code ORDER BY p.code) FROM role_permissions rp
                         JOIN permissions p ON p.id = rp.permission_id
                        WHERE rp.role_id = r.id AND rp.deleted_at IS NULL), '[]') AS permissions,
             (SELECT count(*)::int FROM user_roles ur JOIN users u ON u.id = ur.user_id
               WHERE ur.role_id = r.id AND ur.deleted_at IS NULL AND u.deleted_at IS NULL AND u.is_active) AS "userCount"
      FROM roles r ORDER BY r.deleted_at IS NOT NULL, r.name`.execute(trx);
    const permissions = await trx
      .selectFrom('permissions')
      .select(['code', 'description'])
      .orderBy('code')
      .execute();
    return { rows: rows.rows, permissions };
  }

  async saveRoles(trx: Tx, input: z.output<typeof roleSave>): Promise<number> {
    await sql`SELECT pg_advisory_xact_lock(${ACCESS_LOCK})`.execute(trx);
    rejectDuplicates(
      input.rows,
      (r) => r.name,
      (i) => `rows.${i}.name`,
      'Nama role ini dipakai dua kali.',
    );
    const permissions = await trx.selectFrom('permissions').select(['id', 'code']).execute();
    const out: { outcome: RowOutcome }[] = [];
    for (const [i, row] of input.rows.entries()) {
      const f = `rows.${i}`;
      const unknown = row.permissions.find((c) => !permissions.some((p) => p.code === c));
      if (unknown) throw invalid(`${f}.permissions`, `Izin ${unknown} tidak dikenal. Muat ulang halaman.`);
      const r = await applyRow(
        trx,
        {
          table: 'roles',
          columns: { name: 'name' },
          blockDelete: async (t, id) => {
            const n = await sql<{ n: number }>`
              SELECT count(*)::int AS n FROM user_roles ur JOIN users u ON u.id = ur.user_id
              WHERE ur.role_id = ${id} AND ur.deleted_at IS NULL AND u.deleted_at IS NULL`.execute(t);
            const users = n.rows[0]?.n ?? 0;
            return users > 0
              ? `Masih dipakai ${users} pengguna. Pindahkan penggunanya ke role lain dulu.`
              : null;
          },
        },
        row,
        f,
      );
      out.push(r);
      if (row.deleted || !r.id) continue;
      const current = await trx
        .selectFrom('role_permissions as rp')
        .innerJoin('permissions as p', 'p.id', 'rp.permission_id')
        .select(['rp.id', 'p.code'])
        .where('rp.role_id', '=', r.id)
        .where('rp.deleted_at', 'is', null)
        .execute();
      let touched = false;
      for (const c of current.filter((c) => !row.permissions.includes(c.code))) {
        await trx
          .updateTable('role_permissions')
          .set({ deleted_at: sql`now()` })
          .where('id', '=', c.id)
          .execute();
        touched = true;
      }
      for (const code of row.permissions.filter((c) => !current.some((x) => x.code === c))) {
        const p = permissions.find((x) => x.code === code)!;
        await trx.insertInto('role_permissions').values({ role_id: r.id, permission_id: p.id }).execute();
        touched = true;
      }
      if (touched) {
        if (r.outcome === 'unchanged') {
          await sql`UPDATE roles SET name = name WHERE id = ${r.id}`.execute(trx);
          out.push({ outcome: 'updated' });
        }
      }
    }
    await requireAdmin(trx);
    return count(out);
  }
}

/** Masih ada pengguna aktif dengan izin mengelola pengguna? Kalau tidak, transaksi dibatalkan. */
export async function requireAdmin(trx: Tx): Promise<void> {
  const r = await sql<{ n: number }>`
    SELECT count(DISTINCT u.id)::int AS n
    FROM users u
    JOIN user_roles ur ON ur.user_id = u.id AND ur.deleted_at IS NULL
    JOIN roles r ON r.id = ur.role_id AND r.deleted_at IS NULL
    JOIN role_permissions rp ON rp.role_id = r.id AND rp.deleted_at IS NULL
    JOIN permissions p ON p.id = rp.permission_id AND p.code = ${PERMISSIONS.userManage}
    WHERE u.is_active AND u.deleted_at IS NULL`.execute(trx);
  if ((r.rows[0]?.n ?? 0) === 0) throw new AppError(HttpStatus.UNPROCESSABLE_ENTITY, LAST_ADMIN_MESSAGE);
}
