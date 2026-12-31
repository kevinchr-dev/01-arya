import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { createHandler } from './serve.mjs';

const dist = mkdtempSync(join(tmpdir(), 'pelacak-web-'));
writeFileSync(join(dist, 'index.html'), '<!doctype html><div id="root"></div>');
mkdirSync(join(dist, 'assets'));
writeFileSync(join(dist, 'assets', 'app-abc123.js'), 'console.log(1)');
const routesFile = fileURLToPath(new URL('../../../packages/shared/src/routes.json', import.meta.url));

const servers = [];
async function serve(appEnv) {
  const handler = await createHandler({ appEnv, distDir: dist, routesFile });
  const server = createServer((req, res) => void handler(req, res));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  return (path) => fetch(base + path);
}
afterAll(() => Promise.all(servers.map((s) => new Promise((r) => s.close(r)))));

const headersOf = (res) =>
  Object.fromEntries([...res.headers].filter(([k]) => !['date', 'connection', 'keep-alive'].includes(k)));

describe.each(['stage', 'production'])('server web, APP_ENV=%s', (appEnv) => {
  it('/dev menjawab 404 yang sama persis dengan alamat yang tidak ada', async () => {
    const get = await serve(appEnv);
    const dev = await get('/dev');
    const none = await get('/alamat-yang-tidak-ada');
    expect(dev.status).toBe(404);
    expect(none.status).toBe(404);
    expect(await dev.text()).toBe(await none.text());
    expect(headersOf(dev)).toEqual(headersOf(none));
  });

  it('halaman yang dikenal dan berkas build tersaji', async () => {
    const get = await serve(appEnv);
    for (const path of ['/', '/login', '/ganti-password']) {
      const res = await get(path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/html');
    }
    const asset = await get('/assets/app-abc123.js');
    expect(asset.status).toBe(200);
    expect(asset.headers.get('x-content-type-options')).toBe('nosniff');
    expect(asset.headers.get('cache-control')).toContain('immutable');
    const page = await get('/laporan');
    const csp = page.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(page.headers.get('x-frame-options')).toBe('DENY');
  });

  it('tidak bisa keluar dari folder build', async () => {
    const get = await serve(appEnv);
    expect((await get('/..%2f..%2fetc%2fpasswd')).status).toBe(404);
    expect((await get('/assets/../../package.json')).status).toBe(404);
  });
});

describe('server web, APP_ENV=development', () => {
  it('/dev tersedia', async () => {
    const get = await serve('development');
    expect((await get('/dev')).status).toBe(200);
  });
});

describe('APP_ENV wajib', () => {
  it.each([undefined, '', 'prod'])('%j ditolak saat mulai', async (appEnv) => {
    await expect(createHandler({ appEnv, distDir: dist, routesFile })).rejects.toThrow(/APP_ENV wajib diisi/);
  });
});
