// Menyalakan PostgreSQL 18 asli, menjalankan db/migrate.sh apa adanya, lalu db/tests/uji_skema.sql.
import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';

export const OWNER = 'pengadaan_owner';
const OWNER_PASSWORD = 'owner-uji-rahasia';
const APP_PASSWORD = 'app-uji-rahasia';
const DB_DIR = fileURLToPath(new URL('../../../db', import.meta.url));

declare module 'vitest' {
  export interface ProvidedContext {
    db: {
      host: string;
      port: number;
      ownerPassword: string;
      appPassword: string;
      database: string;
      loadDatabase: string;
      freshDatabase: string;
    };
    schemaTest: { exitCode: number; output: string };
  }
}

async function migrate(c: StartedPostgreSqlContainer, database: string): Promise<void> {
  const r = await c.exec(['sh', '/db/migrate.sh'], {
    env: {
      PGUSER: OWNER,
      PGPASSWORD: OWNER_PASSWORD,
      PGDATABASE: database,
      APP_DB_PASSWORD: APP_PASSWORD,
      APP_ENV: 'development',
    },
  });
  if (r.exitCode !== 0) throw new Error(`migrate.sh gagal di ${database}:\n${r.output}`);
}

export default async function setup(project: TestProject) {
  const c = await new PostgreSqlContainer('postgres:18')
    .withUsername(OWNER)
    .withPassword(OWNER_PASSWORD)
    .withDatabase('pengadaan')
    .withCopyDirectoriesToContainer([{ source: DB_DIR, target: '/db' }])
    .start();

  await migrate(c, 'pengadaan');
  // Uji skema butuh database kosong yang baru dimigrasi, jadi dijalankan sebelum uji API mana pun.
  const schema = await c.exec([
    'sh',
    '-c',
    `psql -X -U ${OWNER} -d pengadaan -c "SET ROLE app_rw" -f /db/tests/uji_skema.sql 2>&1`,
  ]);
  // Database kedua yang tetap kosong, untuk uji yang butuh keadaan awal (admin pertama).
  const created = await c.exec([
    'psql',
    '-X',
    '-U',
    OWNER,
    '-d',
    'pengadaan',
    '-c',
    'CREATE DATABASE pengadaan_awal',
  ]);
  if (created.exitCode !== 0) throw new Error(created.output);
  await migrate(c, 'pengadaan_awal');
  // Database ketiga untuk uji beban log (50.000 kejadian), supaya uji lain tidak ikut melambat.
  const load = await c.exec([
    'psql',
    '-X',
    '-U',
    OWNER,
    '-d',
    'pengadaan',
    '-c',
    'CREATE DATABASE pengadaan_beban',
  ]);
  if (load.exitCode !== 0) throw new Error(load.output);
  await migrate(c, 'pengadaan_beban');

  project.provide('db', {
    host: c.getHost(),
    port: c.getMappedPort(5432),
    ownerPassword: OWNER_PASSWORD,
    appPassword: APP_PASSWORD,
    database: 'pengadaan',
    freshDatabase: 'pengadaan_awal',
    loadDatabase: 'pengadaan_beban',
  });
  project.provide('schemaTest', { exitCode: schema.exitCode, output: schema.output });
  return async () => {
    await c.stop();
  };
}
