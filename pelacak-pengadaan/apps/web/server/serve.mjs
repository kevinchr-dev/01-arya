// Server web untuk stage dan production: menyajikan hasil build Vite.
// - Halaman yang dikenal (packages/shared/src/routes.json) mendapat index.html.
// - Alamat lain, termasuk /dev di luar development, mendapat 404 yang sama persis.
// - APP_ENV dibaca saat berjalan. Nilai kosong atau salah: berhenti saat mulai.
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_ENVS = ['development', 'stage', 'production'];
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};
const NOT_FOUND_BODY =
  '<!doctype html><html lang="id"><meta charset="utf-8"><title>Alamat tidak ditemukan</title><p>Alamat tidak ditemukan.</p></html>\n';

export function matchesRoute(pattern, pathname) {
  const a = pattern.split('/').filter(Boolean);
  const b = pathname.split('/').filter(Boolean);
  return a.length === b.length && a.every((seg, i) => seg.startsWith(':') || seg === b[i]);
}

/** Membuat handler. Dipisah dari listen() supaya bisa diuji. */
export async function createHandler({ appEnv, distDir, routesFile }) {
  if (!APP_ENVS.includes(appEnv ?? '')) {
    throw new Error(
      `APP_ENV wajib diisi dengan development, stage, atau production. Nilai sekarang: ${appEnv ? `"${appEnv}"` : 'kosong'}. Periksa file .env.`,
    );
  }
  const isDev = appEnv === 'development';
  const routes = JSON.parse(await readFile(routesFile, 'utf8')).routes.filter((r) => isDev || !r.devOnly);
  const indexHtml = await readFile(join(distDir, 'index.html'));
  const root = normalize(distDir + sep);

  const common = (res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    // Script, data, gambar, dan font hanya dari aplikasi ini. style 'unsafe-inline' untuk atribut style React
    // (warna titik pihak, lebar kolom). Tidak boleh dibingkai situs lain.
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
        "font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    );
  };
  const notFound = (res) => {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(NOT_FOUND_BODY);
  };

  return async (req, res) => {
    common(res);
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.statusCode = 405;
      res.setHeader('Allow', 'GET, HEAD');
      res.end();
      return;
    }
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    } catch {
      return notFound(res);
    }
    if (pathname === '/healthz') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('hidup\n');
      return;
    }
    if (routes.some((r) => matchesRoute(r.path, pathname))) {
      res.statusCode = 200;
      res.setHeader('Content-Type', TYPES['.html']);
      res.setHeader('Cache-Control', 'no-cache');
      res.end(req.method === 'HEAD' ? undefined : indexHtml);
      return;
    }
    // Berkas statis hasil build. index.html tidak disajikan lewat namanya sendiri.
    const file = normalize(join(distDir, pathname));
    if (!file.startsWith(root) || pathname === '/index.html' || pathname.endsWith('/')) return notFound(res);
    try {
      const s = await stat(file);
      if (!s.isFile()) return notFound(res);
      res.statusCode = 200;
      res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
      res.setHeader('Content-Length', s.size);
      // Nama file hasil build Vite memuat hash isinya, jadi aman disimpan lama.
      res.setHeader(
        'Cache-Control',
        pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      );
      if (req.method === 'HEAD') return res.end();
      createReadStream(file).pipe(res);
    } catch {
      notFound(res);
    }
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const here = new URL('.', import.meta.url);
  try {
    const handler = await createHandler({
      appEnv: process.env.APP_ENV,
      distDir: process.env.WEB_DIST ?? fileURLToPath(new URL('../dist', here)),
      routesFile:
        process.env.WEB_ROUTES ?? fileURLToPath(new URL('../../../packages/shared/src/routes.json', here)),
    });
    const port = Number(process.env.WEB_PORT ?? 8080);
    const server = createServer((req, res) => {
      handler(req, res).catch(() => {
        res.statusCode = 500;
        res.end();
      });
    });
    server.listen(port, '0.0.0.0', () =>
      console.log(`Web (${process.env.APP_ENV}) mendengar di port ${port}`),
    );
    const stop = () => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(1), 30_000).unref();
    };
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
  } catch (err) {
    console.error(`GAGAL MULAI: ${err.message}`);
    process.exit(1);
  }
}
