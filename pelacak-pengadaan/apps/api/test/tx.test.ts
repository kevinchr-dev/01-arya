import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createUser, login, startApp, type TestApp } from './helpers.js';
import { ProbeController } from './test-controllers.js';

let t: TestApp;
beforeAll(async () => {
  // Satu koneksi saja: setiap request pasti memakai koneksi yang sama.
  t = await startApp({ poolMax: 1 }, { extraControllers: [ProbeController] });
});
afterAll(() => t.close());

describe('withTx', () => {
  it('app.user_id tidak bocor antar request yang memakai koneksi yang sama', async () => {
    const u = await createUser(t.owner);
    const cookie = await login(t, u);
    const a = await t.http.get('/api/uji/konteks').set('Cookie', cookie);
    const b = await t.http.get('/api/uji/konteks');
    const c = await t.http.get('/api/uji/konteks').set('Cookie', cookie);
    expect(a.body.userId).toBe(u.id);
    expect(b.body.userId).toBe('');
    expect(c.body.userId).toBe(u.id);
    expect(new Set([a.body.pid, b.body.pid, c.body.pid]).size).toBe(1);
    expect(a.body.requestId).toBe(a.headers['x-request-id']);
    expect(b.body.requestId).toBe(b.headers['x-request-id']);
  });

  it('gagal di tengah membatalkan semuanya', async () => {
    const name = `vendor-${randomUUID()}`;
    await expect(
      t.db.withTx({ userId: null, requestId: randomUUID() }, async (trx) => {
        await trx.insertInto('vendors').values({ name }).execute();
        throw new Error('gagal di tengah');
      }),
    ).rejects.toThrow('gagal di tengah');
    const r = await t.owner.query('SELECT count(*)::int AS n FROM vendors WHERE name = $1', [name]);
    expect(r.rows[0].n).toBe(0);
    const logs = await t.owner.query(
      `SELECT count(*)::int AS n FROM system_logs WHERE new_data->>'name' = $1`,
      [name],
    );
    expect(logs.rows[0].n).toBe(0);
  });

  it('diulang otomatis untuk 40001, paling banyak tiga kali', async () => {
    let calls = 0;
    const serializationFailure = Object.assign(new Error('could not serialize'), { code: '40001' });
    const result = await t.db.withTx({ userId: null, requestId: randomUUID() }, async () => {
      calls++;
      if (calls < 3) throw serializationFailure;
      return 'ok';
    });
    expect(result).toBe('ok');
    expect(calls).toBe(3);

    calls = 0;
    await expect(
      t.db.withTx({ userId: null, requestId: randomUUID() }, async () => {
        calls++;
        throw serializationFailure;
      }),
    ).rejects.toThrow('could not serialize');
    expect(calls).toBe(4);
  });

  it('error lain tidak diulang', async () => {
    let calls = 0;
    await expect(
      t.db.withTx({ userId: null, requestId: randomUUID() }, async () => {
        calls++;
        throw Object.assign(new Error('unik'), { code: '23505' });
      }),
    ).rejects.toThrow('unik');
    expect(calls).toBe(1);
  });

  it('pelaku perubahan diisi database dari app.user_id', async () => {
    const u = await createUser(t.owner);
    const name = `vendor-${randomUUID()}`;
    await t.db.withTx({ userId: u.id, requestId: randomUUID() }, (trx) =>
      trx.insertInto('vendors').values({ name }).execute(),
    );
    const r = await t.owner.query('SELECT created_by FROM vendors WHERE name = $1', [name]);
    expect(r.rows[0].created_by).toBe(u.id);
  });
});
