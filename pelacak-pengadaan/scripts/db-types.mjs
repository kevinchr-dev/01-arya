// Membuat apps/api/src/db/types.ts dari database development, login sebagai app_api (yang dilihat aplikasi).
// Pakai: npm run db:types  (database development harus menyala: npm run dev)
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const env = Object.fromEntries(
  readFileSync(new URL('../.env', import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const url = `postgres://app_api:${encodeURIComponent(env.APP_DB_PASSWORD)}@127.0.0.1:${env.DB_PORT || 5432}/${env.DB_NAME || 'pengadaan'}`;
const r = spawnSync(
  'npx',
  [
    'kysely-codegen',
    '--dialect',
    'postgres',
    '--url',
    'env(DATABASE_URL)',
    '--out-file',
    'apps/api/src/db/types.ts',
    '--exclude-pattern',
    'system_logs_*',
    '--date-parser',
    'string',
  ],
  { stdio: 'inherit', env: { ...process.env, DATABASE_URL: url } },
);
if (r.status !== 0) process.exit(r.status ?? 1);

// int8 dibaca sebagai number oleh apps/api/src/db/pool.ts. Samakan tipenya.
const out = new URL('../apps/api/src/db/types.ts', import.meta.url);
const src = readFileSync(out, 'utf8');
const fixed = src.replace(
  'export type Int8 = ColumnType<string, bigint | number | string, bigint | number | string>;',
  'export type Int8 = ColumnType<number, bigint | number | string, bigint | number | string>;',
);
if (fixed === src)
  throw new Error('Pola tipe Int8 dari kysely-codegen berubah. Perbarui scripts/db-types.mjs.');
writeFileSync(out, fixed);
