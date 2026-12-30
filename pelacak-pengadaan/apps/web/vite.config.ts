import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const root = new URL('../../', import.meta.url);
// Versi web disematkan saat build, dari package.json root. Mode (APP_ENV) TIDAK: diambil dari GET /api/config.
const version: string = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')).version;

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  resolve: {
    alias: { '@pelacak/shared': fileURLToPath(new URL('packages/shared/src/index.ts', root)) },
  },
  server: {
    proxy: { '/api': { target: process.env.API_URL ?? 'http://localhost:3000', changeOrigin: false } },
  },
  build: { outDir: 'dist', sourcemap: true },
});
