import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureDeployCheckAccount } from '../src/admin/deploy-check-account.js';
import { FirstAdminError } from '../src/admin/first-admin.js';
import { login, startApp, uniqueName, type TestApp } from './helpers.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

describe('cli pastikan-akun-cek (akun uji singkat deploy)', () => {
  it('dibuat tanpa izin, bisa login dan membaca /api/auth/me', async () => {
    const username = uniqueName('cek-deploy');
    const password = 'password-cek-deploy-panjang';
    expect(await ensureDeployCheckAccount(t.db, { username, password })).toBe('dibuat');
    const cookie = await login(t, { username, password });
    const me = await t.http.get('/api/auth/me').set('Cookie', cookie);
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ username, permissions: [], roles: [], mustChangePassword: false });
  });

  it('dipanggil lagi: tidak mengubah apa pun, termasuk password', async () => {
    const username = uniqueName('cek-deploy');
    await ensureDeployCheckAccount(t.db, { username, password: 'password-pertama-panjang' });
    const before = await t.owner.query('SELECT password_hash, updated_at FROM users WHERE username = $1', [
      username,
    ]);
    expect(await ensureDeployCheckAccount(t.db, { username, password: 'password-lain-panjang' })).toBe(
      'sudah ada',
    );
    const after = await t.owner.query('SELECT password_hash, updated_at FROM users WHERE username = $1', [
      username,
    ]);
    expect(after.rows[0]).toEqual(before.rows[0]);
  });

  it('akun nonaktif tidak diaktifkan diam-diam, password pendek ditolak', async () => {
    const username = uniqueName('cek-deploy');
    await ensureDeployCheckAccount(t.db, { username, password: 'password-cek-panjang' });
    await t.owner.query('UPDATE users SET is_active = false WHERE username = $1', [username]);
    await expect(
      ensureDeployCheckAccount(t.db, { username, password: 'password-cek-panjang' }),
    ).rejects.toThrow(/nonaktif/);
    await expect(
      ensureDeployCheckAccount(t.db, { username: uniqueName('cek'), password: 'pendek' }),
    ).rejects.toThrow(FirstAdminError);
  });
});
