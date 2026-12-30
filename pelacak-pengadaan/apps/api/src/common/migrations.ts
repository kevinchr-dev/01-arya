import { readdir } from 'node:fs/promises';
import { sql } from 'kysely';
import type { Tx } from '../db/database.js';

/** Nama file migrasi yang dibawa image ini, mis. "migrations/0011_....sql" (sama dengan schema_migrations.file). */
export async function bundledMigrations(dir: string): Promise<string[]> {
  const files = await readdir(dir);
  return files
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => `migrations/${f}`);
}

export async function pendingMigrations(trx: Tx, dir: string): Promise<string[]> {
  const bundled = await bundledMigrations(dir);
  const applied = new Set(
    (await trx.selectFrom('schema_migrations').select('file').execute()).map((r) => r.file),
  );
  return bundled.filter((f) => !applied.has(f));
}

export async function lastMigration(trx: Tx): Promise<{ file: string; appliedAt: Date } | null> {
  const row = await trx
    .selectFrom('schema_migrations')
    .select(['file', 'applied_at'])
    .orderBy('file', 'desc')
    .limit(1)
    .executeTakeFirst();
  return row ? { file: row.file, appliedAt: row.applied_at } : null;
}

export async function ping(trx: Tx): Promise<void> {
  await sql`SELECT 1`.execute(trx);
}
