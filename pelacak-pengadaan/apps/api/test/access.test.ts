import { Reflector, DiscoveryService, MetadataScanner, DiscoveryModule } from '@nestjs/core';
import { PATH_METADATA } from '@nestjs/common/constants.js';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS } from '@pelacak/shared';
import { AppModule } from '../src/app.module.js';
import { ACCESS_KEY } from '../src/auth/access.decorator.js';
import { Database } from '../src/db/database.js';
import { createPool } from '../src/db/pool.js';
import { createUser, login, logRows, startApp, testConfig, type TestApp } from './helpers.js';
import { UndeclaredController } from './test-controllers.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp({}, { extraControllers: [UndeclaredController] });
});
afterAll(() => t.close());

describe('endpoint tanpa deklarasi izin', () => {
  it('ditolak walaupun sudah login dengan semua izin', async () => {
    const admin = await createUser(t.owner, { permissions: Object.values(PERMISSIONS) });
    const cookie = await login(t, admin);
    const res = await t.http.get('/api/uji-tanpa-izin').set('Cookie', cookie);
    expect(res.status).toBe(403);
    expect(res.body).not.toHaveProperty('bocor');
    const rows = await logRows(t.owner, res.headers['x-request-id']);
    expect(rows).toEqual([expect.objectContaining({ action: 'denied' })]);
    expect(rows[0].detail).toEqual({ reason: 'no_declaration' });
  });

  it('ditolak tanpa login', async () => {
    expect((await t.http.get('/api/uji-tanpa-izin')).status).toBe(403);
  });
});

describe('semua endpoint asli menyatakan aksesnya', () => {
  for (const appEnv of ['development', 'production'] as const) {
    it(`APP_ENV=${appEnv}`, async () => {
      const cfg = testConfig({ appEnv });
      const db = new Database(createPool(cfg.db, 'pelacak-uji'));
      const mod = await Test.createTestingModule({
        imports: [AppModule.forRoot(cfg, db), DiscoveryModule],
      }).compile();
      try {
        const discovery = mod.get(DiscoveryService);
        const scanner = mod.get(MetadataScanner);
        const reflector = mod.get(Reflector);
        const routes: string[] = [];
        const missing: string[] = [];
        for (const wrapper of discovery.getControllers()) {
          if (!wrapper.metatype) continue;
          const proto = Object.getPrototypeOf(wrapper.instance);
          for (const name of scanner.getAllMethodNames(proto)) {
            const handler = proto[name];
            if (Reflect.getMetadata(PATH_METADATA, handler) === undefined) continue;
            const route = `${wrapper.metatype.name}.${name}`;
            routes.push(route);
            if (!reflector.getAllAndOverride(ACCESS_KEY, [handler, wrapper.metatype])) missing.push(route);
          }
        }
        expect(routes.length).toBeGreaterThanOrEqual(appEnv === 'development' ? 8 : 7);
        expect(missing).toEqual([]);
      } finally {
        await mod.close();
        await db.close();
      }
    });
  }
});
