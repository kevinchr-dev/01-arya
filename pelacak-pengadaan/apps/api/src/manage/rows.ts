// Mesin simpan admin panel: setiap baris dari form dicocokkan dengan database dalam transaksi yang sama.
// - Baris baru (tanpa id): INSERT.
// - Baris lama: dikunci (FOR UPDATE), versinya (updated_at) dibandingkan. Beda = sudah diubah orang lain.
// - deleted: true = soft delete (deleted_at), false pada baris yang terhapus = pulihkan.
// - Hanya kolom yang benar-benar berubah yang ditulis, supaya log audit tidak berisi perubahan kosong.
// Tidak ada DELETE: penghapusan selalu lewat deleted_at, dan stamp_row mengisi deleted_by.
import { HttpStatus } from '@nestjs/common';
import { sql, type RawBuilder } from 'kysely';
import { AppError } from '../common/errors.js';
import type { Tx } from '../db/database.js';

export const STALE_MESSAGE =
  'Data ini sudah diubah orang lain sejak halaman dibuka. Muat ulang halaman, lalu ulangi perubahan Anda.';

export const invalid = (field: string, message: string) =>
  new AppError(HttpStatus.UNPROCESSABLE_ENTITY, message, { fields: { [field]: message } });
export const stale = (field: string) =>
  new AppError(HttpStatus.CONFLICT, STALE_MESSAGE, { fields: { [field]: STALE_MESSAGE } });

/** updated_at sebagai teks lengkap (mikrodetik), dipakai sebagai versi baris. */
export const versionOf = (column = 'updated_at') => sql<string>`${sql.ref(column)}::text`;

export interface RowSpec {
  table: string;
  /** Nama isian -> nama kolom. */
  columns: Record<string, string>;
  /** Tidak boleh dihapus (hanya dinonaktifkan) kalau fungsi ini mengembalikan pesan. */
  blockDelete?: (trx: Tx, id: string) => Promise<string | null>;
  /** Kolom tambahan untuk baris baru (mis. workflow_id, position). */
  insertExtra?: (trx: Tx, row: Record<string, unknown>) => Promise<Record<string, unknown>>;
}

export interface InputRow {
  id?: string | undefined;
  version?: string | undefined;
  deleted?: boolean | undefined;
  [key: string]: unknown;
}

export type RowOutcome = 'inserted' | 'updated' | 'deleted' | 'restored' | 'unchanged';

/** Menerapkan satu baris. `field` = awalan nama isian untuk pesan error, mis. "rows.3". */
export async function applyRow(
  trx: Tx,
  spec: RowSpec,
  row: InputRow,
  field: string,
): Promise<{ id: string; outcome: RowOutcome }> {
  const values: Record<string, unknown> = {};
  for (const [input, column] of Object.entries(spec.columns)) {
    if (row[input] !== undefined) values[column] = row[input];
  }

  if (!row.id) {
    if (row.deleted) return { id: '', outcome: 'unchanged' };
    const all = { ...values, ...(spec.insertExtra ? await spec.insertExtra(trx, row) : {}) };
    const cols = Object.keys(all);
    const r = await sql<{ id: string }>`
      INSERT INTO ${sql.table(spec.table)} (${sql.join(cols.map((c) => sql.ref(c)))})
      VALUES (${sql.join(cols.map((c) => all[c]))})
      RETURNING id`.execute(trx);
    return { id: r.rows[0]!.id, outcome: 'inserted' };
  }

  const current = await lockVersioned(
    trx,
    spec.table,
    row.id,
    row.version,
    Object.values(spec.columns),
    field,
  );
  const wasDeleted = current.deleted_at !== null;

  if (row.deleted && !wasDeleted) {
    const reason = spec.blockDelete ? await spec.blockDelete(trx, row.id) : null;
    if (reason) throw invalid(`${field}.deleted`, reason);
    await update(trx, spec.table, row.id, { deleted_at: sql`now()` });
    return { id: row.id, outcome: 'deleted' };
  }
  if (wasDeleted && row.deleted !== false) return { id: row.id, outcome: 'unchanged' };

  const changed: Record<string, unknown> = {};
  for (const [column, value] of Object.entries(values)) {
    if (!same(current[column], value)) changed[column] = value;
  }
  if (wasDeleted) {
    await update(trx, spec.table, row.id, { ...changed, deleted_at: null });
    return { id: row.id, outcome: 'restored' };
  }
  if (Object.keys(changed).length === 0) return { id: row.id, outcome: 'unchanged' };
  await update(trx, spec.table, row.id, changed);
  return { id: row.id, outcome: 'updated' };
}

/** Mengunci satu baris dan memastikan versinya masih sama dengan yang dilihat pengguna. */
export async function lockVersioned(
  trx: Tx,
  table: string,
  id: string,
  version: string | undefined,
  columns: string[],
  field: string,
): Promise<Record<string, unknown> & { deleted_at: string | null }> {
  const cols = [...new Set([...columns, 'deleted_at'])];
  const r = await sql<Record<string, unknown> & { deleted_at: string | null; v: string }>`
    SELECT ${sql.join(cols.map((c) => sql.ref(c)))}, updated_at::text AS v
    FROM ${sql.table(table)} WHERE id = ${id} FOR UPDATE`.execute(trx);
  const current = r.rows[0];
  if (!current || current.v !== version) throw stale(field);
  return current;
}

async function update(
  trx: Tx,
  table: string,
  id: string,
  values: Record<string, unknown | RawBuilder<unknown>>,
) {
  const sets = Object.entries(values).map(([c, v]) => sql`${sql.ref(c)} = ${v}`);
  await sql`UPDATE ${sql.table(table)} SET ${sql.join(sets)} WHERE id = ${id}`.execute(trx);
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || a === undefined || b === undefined) return false;
  if (a instanceof Date) return a.toISOString().slice(0, 10) === String(b) || a.toISOString() === String(b);
  return String(a) === String(b);
}

/** Nama yang dipakai dua kali di satu kiriman (huruf besar-kecil sama saja), sebelum kena unique index. */
export function rejectDuplicates<T extends InputRow>(
  rows: T[],
  key: (r: T) => string,
  field: (i: number) => string,
  message: string,
): void {
  const seen = new Map<string, number>();
  rows.forEach((r, i) => {
    if (r.deleted) return;
    const k = key(r).trim().toLowerCase();
    if (seen.has(k)) throw invalid(field(i), message);
    seen.set(k, i);
  });
}

/** Pesan baku untuk data yang sudah pernah dipakai. */
export const USED_MESSAGE = 'Sudah pernah dipakai, jadi hanya bisa dinonaktifkan, tidak bisa dihapus.';

/** true kalau salah satu query rujukan menemukan baris. */
export async function referenced(trx: Tx, checks: RawBuilder<unknown>[]): Promise<boolean> {
  for (const q of checks) {
    const r = await sql<{ found: boolean }>`SELECT EXISTS (${q}) AS found`.execute(trx);
    if (r.rows[0]?.found) return true;
  }
  return false;
}

export function count(outcomes: { outcome: RowOutcome }[]): number {
  return outcomes.filter((o) => o.outcome !== 'unchanged').length;
}
