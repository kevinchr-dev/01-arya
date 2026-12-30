import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // NestJS butuh decorator gaya lama; swc mengubahnya persis seperti build produksi.
  plugins: [swc.vite({ module: { type: 'es6' } })],
  resolve: { conditions: ['development'] },
  ssr: { resolve: { conditions: ['development'] } },
  test: {
    include: ['test/**/*.test.ts', 'src/**/*.test.ts'],
    globalSetup: './test/global-setup.ts',
    // Satu database bersama untuk semua file uji.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 240_000,
  },
});
