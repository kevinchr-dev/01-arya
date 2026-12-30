import { sql } from 'kysely';
import type { Tx } from '../db/database.js';

/** Membaca beberapa nilai angka dari tabel settings. Nilai yang tidak ada adalah kesalahan konfigurasi. */
export async function readNumberSettings<K extends string>(
  trx: Tx,
  keys: readonly K[],
): Promise<Record<K, number>> {
  const rows = await trx
    .selectFrom('settings')
    .select(['key', sql<string>`value #>> '{}'`.as('value')])
    .where('key', 'in', keys as readonly string[])
    .where('deleted_at', 'is', null)
    .execute();
  const out = {} as Record<K, number>;
  for (const k of keys) {
    const row = rows.find((r) => r.key === k);
    const n = Number(row?.value);
    if (!row || !Number.isFinite(n)) throw new Error(`Pengaturan "${k}" belum ada atau bukan angka`);
    out[k] = n;
  }
  return out;
}

export async function readTextSetting(trx: Tx, key: string, fallback: string): Promise<string> {
  const row = await trx
    .selectFrom('settings')
    .select(sql<string>`value #>> '{}'`.as('value'))
    .where('key', '=', key)
    .where('deleted_at', 'is', null)
    .executeTakeFirst();
  return row?.value ?? fallback;
}
