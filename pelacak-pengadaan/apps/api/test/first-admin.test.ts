import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import { createFirstAdmin, FirstAdminError } from '../src/admin/first-admin.js';
import { Database } from '../src/db/database.js';
import { createPool } from '../src/db/pool.js';
import { ownerPool, testConfig } from './helpers.js';

// Database terpisah yang masih kosong: belum ada admin.
const database = inject('db').freshDatabase;
let db: Database;
beforeAll(() => {
  db = new Database(createPool(testConfig({ database }).db, 'pelacak-uji'));
});
afterAll(() => db.close());

describe('cli buat-admin', () => {
  it('password terlalu pendek ditolak', async () => {
    await expect(
      createFirstAdmin(db, { username: 'dimas', name: 'Dimas', password: 'pendek' }),
    ).rejects.toThrow(FirstAdminError);
  });

  it('membuat admin pertama dengan role yang memiliki semua izin', async () => {
    const r = await createFirstAdmin(db, {
      username: 'Dimas',
      name: 'Dimas',
      password: 'password-admin-panjang',
    });
    const owner = ownerPool(database);
    try {
      const u = await owner.query(
        'SELECT username, must_change_password, password_hash FROM users WHERE id = $1',
        [r.id],
      );
      expect(u.rows[0]).toMatchObject({ username: 'dimas', must_change_password: false });
      expect(u.rows[0].password_hash).toMatch(/^\$argon2id\$/);
      const missing = await owner.query(
        `SELECT p.code FROM permissions p WHERE NOT EXISTS (
           SELECT 1 FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id AND rp.deleted_at IS NULL
           WHERE ur.user_id = $1 AND rp.permission_id = p.id)`,
        [r.id],
      );
      expect(missing.rows).toEqual([]);
    } finally {
      await owner.end();
    }
  });

  it('tidak bisa dipakai lagi setelah admin ada', async () => {
    await expect(
      createFirstAdmin(db, { username: 'lain', name: 'Lain', password: 'password-admin-panjang' }),
    ).rejects.toThrow(/Admin sudah ada/);
  });
});
