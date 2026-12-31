import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, originAllowed } from '../src/config.js';

const dir = mkdtempSync(join(tmpdir(), 'pelacak-cfg-'));
const buildInfo = join(dir, 'build-info.json');
writeFileSync(
  buildInfo,
  JSON.stringify({
    version: '1.2.3',
    commit: 'b'.repeat(40),
    branch: 'x',
    builtAt: '2026-12-28T02:12:00Z',
    lastMigration: null,
  }),
);
const base = {
  DB_HOST: 'db',
  APP_DB_PASSWORD: 'x',
  APP_ORIGIN: 'http://localhost:5173',
  BUILD_INFO_PATH: buildInfo,
};

describe('APP_ENV', () => {
  it.each([[undefined], [''], ['prod'], ['Development'], ['test']])(
    'nilai %j membuat aplikasi berhenti',
    (value) => {
      expect(() => loadConfig({ ...base, APP_ENV: value })).toThrow(ConfigError);
      expect(() => loadConfig({ ...base, APP_ENV: value })).toThrow(
        /APP_ENV wajib diisi dengan development, stage, atau production/,
      );
    },
  );

  it.each(['development', 'stage', 'production'])('%s diterima', (value) => {
    const cfg = loadConfig({ ...base, APP_ENV: value });
    expect(cfg.appEnv).toBe(value);
    expect(cfg.isDevelopment).toBe(value === 'development');
    expect(cfg.build.version).toBe('1.2.3');
  });

  it('NODE_ENV bukan pengganti APP_ENV', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'development' })).toThrow(/APP_ENV/);
  });
});

describe('isian lain', () => {
  it('password database wajib', () => {
    expect(() => loadConfig({ ...base, APP_ENV: 'stage', APP_DB_PASSWORD: '' })).toThrow(/APP_DB_PASSWORD/);
  });
  it('APP_ORIGIN boleh beberapa alamat dipisah koma, dan setiap alamat harus lengkap', () => {
    const cfg = loadConfig({
      ...base,
      APP_ENV: 'stage',
      APP_ORIGIN: 'http://localhost:5173, http://127.0.0.1:5173/',
    });
    expect(cfg.appOrigins).toEqual(['http://localhost:5173', 'http://127.0.0.1:5173']);
    expect(() =>
      loadConfig({ ...base, APP_ENV: 'stage', APP_ORIGIN: 'http://localhost:5173,localhost' }),
    ).toThrow(/APP_ORIGIN/);
    expect(() => loadConfig({ ...base, APP_ENV: 'stage', APP_ORIGIN: '' })).toThrow(/APP_ORIGIN/);
  });
  it('APP_ORIGIN https://*.domain: semua subdomain satu tingkat, hanya https', () => {
    const cfg = loadConfig({
      ...base,
      APP_ENV: 'stage',
      APP_ORIGIN: 'https://*.Kevinchr.com, https://pengadaan.kampus.ac.id',
    });
    expect(cfg.appOrigins).toEqual(['https://*.kevinchr.com', 'https://pengadaan.kampus.ac.id']);
    const boleh = (o: string | undefined) => originAllowed(cfg.appOrigins, o);
    expect(boleh('https://pelacak.kevinchr.com')).toBe(true);
    expect(boleh('https://pengadaan-2.kevinchr.com')).toBe(true);
    expect(boleh('https://pengadaan.kampus.ac.id')).toBe(true);
    for (const o of [
      'https://kevinchr.com', // domain induk tidak termasuk
      'https://a.b.kevinchr.com', // hanya satu tingkat
      'http://pelacak.kevinchr.com', // tanpa HTTPS
      'https://pelacak.kevinchr.com:8443', // port lain
      'https://evil-kevinchr.com',
      'https://pelacak.kevinchr.com.evil.net',
      'https://*.kevinchr.com',
      'https://-x.kevinchr.com',
      'https://pelacak.kevinchr.com/',
      'null',
      '',
      undefined,
    ]) {
      expect(boleh(o), String(o)).toBe(false);
    }
    for (const bad of [
      'https://*.com',
      'http://*.kevinchr.com',
      'https://a.*.kevinchr.com',
      'https://*kevinchr.com',
    ]) {
      expect(() => loadConfig({ ...base, APP_ENV: 'stage', APP_ORIGIN: bad }), bad).toThrow(/APP_ORIGIN/);
    }
  });
  it('TRUST_PROXY angka berarti jumlah hop proxy; selain itu daftar alamat', () => {
    expect(loadConfig({ ...base, APP_ENV: 'stage', TRUST_PROXY: '2' }).trustProxy).toBe(2);
    expect(loadConfig({ ...base, APP_ENV: 'stage', TRUST_PROXY: '10.0.0.5' }).trustProxy).toBe('10.0.0.5');
    expect(loadConfig({ ...base, APP_ENV: 'stage', TRUST_PROXY: '' }).trustProxy).toBe(false);
  });
  it('APP_SLOT hanya blue, green, atau kosong', () => {
    expect(loadConfig({ ...base, APP_ENV: 'stage', APP_SLOT: 'green' }).slot).toBe('green');
    expect(loadConfig({ ...base, APP_ENV: 'stage' }).slot).toBe(null);
    expect(() => loadConfig({ ...base, APP_ENV: 'stage', APP_SLOT: 'merah' })).toThrow(/APP_SLOT/);
  });
  it('info build wajib terbaca', () => {
    expect(() =>
      loadConfig({ ...base, APP_ENV: 'stage', BUILD_INFO_PATH: join(dir, 'tidak-ada.json') }),
    ).toThrow(/Info build/);
  });
});
