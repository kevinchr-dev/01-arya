import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS } from '@pelacak/shared';
import { createUser, login, logRows, ORIGIN, randomIp, startApp, type TestApp } from './helpers.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

describe('login', () => {
  it('berhasil: cookie HttpOnly, SameSite=Lax, dan data pengguna', async () => {
    const u = await createUser(t.owner, { permissions: [PERMISSIONS.projectRead] });
    const res = await t.http
      .post('/api/auth/login')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', randomIp())
      .send({ username: u.username.toUpperCase(), password: u.password });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      username: u.username,
      mustChangePassword: false,
      permissions: ['project.read'],
    });
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).not.toMatch(/Secure/); // development
    const token = cookie.split(';')[0]!.split('=')[1]!;
    const stored = await t.owner.query('SELECT token_hash FROM sessions WHERE user_id = $1', [u.id]);
    expect(stored.rows[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.rows[0].token_hash).not.toBe(token);
  });

  it('pesan gagal sama untuk username salah dan password salah', async () => {
    const u = await createUser(t.owner);
    const a = await t.http
      .post('/api/auth/login')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', randomIp())
      .send({ username: u.username, password: 'salah' });
    const b = await t.http
      .post('/api/auth/login')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', randomIp())
      .send({ username: 'tidak-ada-sama-sekali', password: 'salah' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body).toEqual(b.body);
    expect(a.body.message).toBe('Username atau password salah.');
  });

  it('pengguna nonaktif tidak bisa login', async () => {
    const u = await createUser(t.owner, { isActive: false });
    const res = await t.http
      .post('/api/auth/login')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', randomIp())
      .send(u);
    expect(res.status).toBe(401);
  });

  it('dibatasi per akun setelah auth.login_max_failures kali gagal', async () => {
    const u = await createUser(t.owner);
    const max = Number(
      (await t.owner.query(`SELECT value #>> '{}' AS v FROM settings WHERE key = 'auth.login_max_failures'`))
        .rows[0].v,
    );
    for (let i = 0; i < max; i++) {
      const r = await t.http
        .post('/api/auth/login')
        .set('Origin', ORIGIN)
        .set('X-Forwarded-For', randomIp())
        .send({ username: u.username, password: 'salah' });
      expect(r.status).toBe(401);
    }
    // Password benar pun ditolak selama masih dalam rentang waktu.
    const r = await t.http
      .post('/api/auth/login')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', randomIp())
      .send(u);
    expect(r.status).toBe(429);
    expect((await logRows(t.owner, r.headers['x-request-id'])).map((x) => x.detail?.reason)).toEqual([
      'rate_limited',
    ]);
  });

  it('dibatasi per IP setelah auth.login_max_failures_ip kali gagal', async () => {
    const ip = randomIp();
    const max = Number(
      (
        await t.owner.query(
          `SELECT value #>> '{}' AS v FROM settings WHERE key = 'auth.login_max_failures_ip'`,
        )
      ).rows[0].v,
    );
    for (let i = 0; i < max; i++) {
      await t.http
        .post('/api/auth/login')
        .set('Origin', ORIGIN)
        .set('X-Forwarded-For', ip)
        .send({ username: `acak-${i}`, password: 'salah' });
    }
    const u = await createUser(t.owner);
    const r = await t.http.post('/api/auth/login').set('Origin', ORIGIN).set('X-Forwarded-For', ip).send(u);
    expect(r.status).toBe(429);
    // IP lain tidak terpengaruh.
    const other = await t.http
      .post('/api/auth/login')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', randomIp())
      .send(u);
    expect(other.status).toBe(200);
  });

  it('POST tanpa Origin aplikasi ditolak', async () => {
    const u = await createUser(t.owner);
    const r = await t.http.post('/api/auth/login').set('Origin', 'http://situs-lain.example').send(u);
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('bad_origin');
    const none = await t.http.post('/api/auth/login').send(u);
    expect(none.status).toBe(403);
  });

  it('isian kosong dijawab 422 per isian', async () => {
    const r = await t.http
      .post('/api/auth/login')
      .set('Origin', ORIGIN)
      .send({ username: ' ', password: '' });
    expect(r.status).toBe(422);
    expect(r.body.fields).toEqual({ username: 'Isi username.', password: 'Isi password.' });
  });
});

describe('sesi', () => {
  it('logout mencabut sesi (soft delete)', async () => {
    const u = await createUser(t.owner);
    const cookie = await login(t, u);
    expect((await t.http.get('/api/auth/me').set('Cookie', cookie)).status).toBe(200);
    expect((await t.http.post('/api/auth/logout').set('Origin', ORIGIN).set('Cookie', cookie)).status).toBe(
      204,
    );
    expect((await t.http.get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
    const s = await t.owner.query('SELECT deleted_at, deleted_by FROM sessions WHERE user_id = $1', [u.id]);
    expect(s.rows[0].deleted_at).not.toBeNull();
    expect(s.rows[0].deleted_by).toBe(u.id);
  });

  it('sesi kedaluwarsa ditolak', async () => {
    const u = await createUser(t.owner);
    const cookie = await login(t, u);
    await t.owner.query(`UPDATE sessions SET expires_at = now() - interval '1 second' WHERE user_id = $1`, [
      u.id,
    ]);
    expect((await t.http.get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
  });

  it('menonaktifkan pengguna langsung menolak sesinya', async () => {
    const u = await createUser(t.owner);
    const cookie = await login(t, u);
    await t.owner.query('UPDATE users SET is_active = false WHERE id = $1', [u.id]);
    expect((await t.http.get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
  });
});

describe('ganti password', () => {
  it('pengguna baru wajib ganti password awal; setelah diganti semua sesi lama dicabut', async () => {
    const u = await createUser(t.owner, { mustChangePassword: true, permissions: [PERMISSIONS.projectRead] });
    const other = await login(t, u); // sesi di perangkat lain
    const cookie = await login(t, u);
    const me = await t.http.get('/api/auth/me').set('Cookie', cookie);
    expect(me.body.mustChangePassword).toBe(true);

    const res = await t.http
      .post('/api/auth/password')
      .set('Origin', ORIGIN)
      .set('Cookie', cookie)
      .send({ currentPassword: u.password, newPassword: 'password-baru-yang-panjang' });
    expect(res.status).toBe(200);
    expect(res.body.mustChangePassword).toBe(false);
    const fresh = String(res.headers['set-cookie']).split(';')[0]!;

    expect((await t.http.get('/api/auth/me').set('Cookie', other)).status).toBe(401);
    expect((await t.http.get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
    expect((await t.http.get('/api/auth/me').set('Cookie', fresh)).status).toBe(200);
    expect(
      (await t.http.post('/api/auth/login').set('Origin', ORIGIN).set('X-Forwarded-For', randomIp()).send(u))
        .status,
    ).toBe(401);
    expect(
      (
        await t.http
          .post('/api/auth/login')
          .set('Origin', ORIGIN)
          .set('X-Forwarded-For', randomIp())
          .send({ username: u.username, password: 'password-baru-yang-panjang' })
      ).status,
    ).toBe(200);

    const audit = await t.owner.query(
      `SELECT new_data FROM system_logs WHERE resource_type = 'users' AND resource_id = $1 AND action = 'update'`,
      [u.id],
    );
    expect(JSON.stringify(audit.rows)).not.toContain('argon2');
  });

  it('password sekarang salah, terlalu pendek, atau sama ditolak per isian', async () => {
    const u = await createUser(t.owner);
    const cookie = await login(t, u);
    const send = (body: object) =>
      t.http.post('/api/auth/password').set('Origin', ORIGIN).set('Cookie', cookie).send(body);
    expect(
      (await send({ currentPassword: 'salah', newPassword: 'password-baru-yang-panjang' })).body.fields,
    ).toEqual({ currentPassword: 'Password sekarang salah.' });
    expect(
      (await send({ currentPassword: u.password, newPassword: 'pendek' })).body.fields.newPassword,
    ).toMatch(/minimal 10 karakter/);
    expect(
      (await send({ currentPassword: u.password, newPassword: u.password })).body.fields.newPassword,
    ).toMatch(/berbeda/);
  });
});

describe('cookie di stage', () => {
  it('Secure wajib', async () => {
    const s = await startApp({ appEnv: 'stage' });
    try {
      const u = await createUser(s.owner);
      const res = await s.http
        .post('/api/auth/login')
        .set('Origin', ORIGIN)
        .set('X-Forwarded-For', randomIp())
        .send(u);
      expect(res.status).toBe(200);
      expect(String(res.headers['set-cookie'])).toMatch(/Secure/);
    } finally {
      await s.close();
    }
  });
});
