import { readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import { devInfo } from '@pelacak/shared';
import { startApp, type TestApp } from './helpers.js';

describe('/api/dev/info di development', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await startApp({ appEnv: 'development' });
  });
  afterAll(() => t.close());

  it('lengkap sesuai skema, tanpa login', async () => {
    const res = await t.http.get('/api/dev/info');
    expect(res.status).toBe(200);
    const info = devInfo.parse(res.body);
    expect(info.app).toMatchObject({ ok: true, data: { mode: 'development', version: '9.9.9-uji' } });
    expect(info.database.ok).toBe(true);
    if (info.database.ok) {
      expect(info.database.data.postgresVersion).toMatch(/^18\./);
      const latest = readdirSync(t.cfg.migrationsDir)
        .filter((f) => f.endsWith('.sql'))
        .sort()
        .at(-1);
      expect(info.database.data.lastMigration).toBe(latest);
      expect(info.database.data.pendingMigrations).toEqual([]);
    }
    expect(info.calendar).toMatchObject({
      ok: true,
      data: { timezone: 'Asia/Jakarta', workDays: [1, 2, 3, 4, 5] },
    });
    expect(info.support.storage).toMatchObject({ ok: true, data: { writable: true } });
  });

  it('tidak memuat rahasia, alamat database, atau data project', async () => {
    const d = inject('db');
    const text = JSON.stringify((await t.http.get('/api/dev/info')).body);
    for (const secret of [
      d.appPassword,
      d.ownerPassword,
      `${d.host}:${d.port}`,
      String(d.port),
      'postgres://',
      'APP_DB_PASSWORD',
      t.cfg.storagePath,
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it('bagian yang gagal diperiksa tidak menjatuhkan bagian lain', async () => {
    const broken = await startApp({ appEnv: 'development', storagePath: '/folder/yang/tidak/ada' });
    try {
      const info = devInfo.parse((await broken.http.get('/api/dev/info')).body);
      expect(info.support.storage).toEqual({ ok: false, error: 'Folder tidak ditemukan' });
      expect(info.database.ok).toBe(true);
    } finally {
      await broken.close();
    }
  });
});

describe.each(['stage', 'production'] as const)('/api/dev/info di %s', (appEnv) => {
  let t: TestApp;
  beforeAll(async () => {
    t = await startApp({ appEnv });
  });
  afterAll(() => t.close());

  it('menjawab 404 yang sama persis dengan alamat yang tidak ada', async () => {
    const dev = await t.http.get('/api/dev/info');
    const none = await t.http.get('/api/tidak-ada-sama-sekali');
    expect(dev.status).toBe(404);
    expect(dev.text).toBe(none.text);
    expect(dev.headers['content-type']).toBe(none.headers['content-type']);
    expect(Object.keys(dev.headers).sort()).toEqual(Object.keys(none.headers).sort());
  });

  it('/api/config menyebut modenya', async () => {
    const res = await t.http.get('/api/config');
    expect(res.body).toMatchObject({ appEnv, version: '9.9.9-uji', appName: 'Pelacak Pengadaan' });
  });
});
