import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS } from '@pelacak/shared';
import { createUser, login, logRows, ORIGIN, randomIp, startApp, type TestApp } from './helpers.js';
import { ProbeController } from './test-controllers.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp({}, { extraControllers: [ProbeController] });
});
afterAll(() => t.close());

describe('log sistem: tepat satu baris per kejadian', () => {
  it('GET yang berhasil', async () => {
    const u = await createUser(t.owner);
    const cookie = await login(t, u);
    const ip = randomIp();
    const res = await t.http
      .get('/api/auth/me')
      .set('Cookie', cookie)
      .set('X-Forwarded-For', ip)
      .set('User-Agent', 'uji/1');
    expect(res.status).toBe(200);
    const rows = await logRows(t.owner, res.headers['x-request-id']);
    expect(rows).toEqual([
      expect.objectContaining({
        log_class: 'read',
        source: 'api',
        action: 'read',
        outcome: 'success',
        user_id: u.id,
        actor_label: u.name,
        http_method: 'GET',
        http_path: '/api/auth/me',
        http_status: 200,
        ip,
      }),
    ]);
  });

  it('login gagal', async () => {
    const u = await createUser(t.owner);
    const res = await t.http
      .post('/api/auth/login')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', randomIp())
      .send({ username: u.username, password: 'salah' });
    expect(res.status).toBe(401);
    const rows = await logRows(t.owner, res.headers['x-request-id']);
    expect(rows).toEqual([
      expect.objectContaining({
        log_class: 'write',
        action: 'login',
        outcome: 'failed',
        actor_label: u.username,
        user_id: u.id,
        http_status: 401,
      }),
    ]);
    expect(rows[0].detail).toEqual({ reason: 'wrong_credentials' });
    // Password yang dicoba tidak pernah ikut tercatat.
    expect(JSON.stringify(rows)).not.toContain('salah');
  });

  it('akses ditolak (tidak punya izin)', async () => {
    const u = await createUser(t.owner, { permissions: [PERMISSIONS.projectRead] });
    const cookie = await login(t, u);
    const res = await t.http.get('/api/uji/butuh-izin').set('Cookie', cookie);
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('Anda tidak punya izin untuk tindakan ini.');
    const rows = await logRows(t.owner, res.headers['x-request-id']);
    expect(rows).toEqual([
      expect.objectContaining({
        log_class: 'write',
        action: 'denied',
        outcome: 'denied',
        user_id: u.id,
        http_status: 403,
      }),
    ]);
    expect(rows[0].detail).toEqual({ reason: 'no_permission' });
  });

  it('akses ditolak (belum login)', async () => {
    const res = await t.http.get('/api/auth/me');
    expect(res.status).toBe(401);
    const rows = await logRows(t.owner, res.headers['x-request-id']);
    expect(rows).toEqual([
      expect.objectContaining({ action: 'denied', outcome: 'denied', user_id: null, http_status: 401 }),
    ]);
  });

  it('login berhasil tercatat (write), selain baris audit sesi dari trigger', async () => {
    const u = await createUser(t.owner);
    const res = await t.http
      .post('/api/auth/login')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', randomIp())
      .send(u);
    expect(res.status).toBe(200);
    const rows = await logRows(t.owner, res.headers['x-request-id']);
    expect(rows.filter((r) => r.action === 'login')).toEqual([
      expect.objectContaining({ log_class: 'write', outcome: 'success', user_id: u.id }),
    ]);
    const audit = await t.owner.query(
      `SELECT action, new_data FROM system_logs WHERE request_id = $1 AND source = 'database' AND resource_type = 'sessions'`,
      [res.headers['x-request-id']],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0].new_data).not.toHaveProperty('token_hash');
  });

  it('pemeriksaan kesehatan tidak dicatat', async () => {
    const res = await t.http.get('/api/health/live');
    expect(res.status).toBe(200);
    expect(await logRows(t.owner, res.headers['x-request-id'])).toEqual([]);
  });

  it('404 untuk alamat yang tidak ada', async () => {
    const res = await t.http.get('/api/tidak-ada');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: 'Alamat tidak ditemukan.' });
  });
});
