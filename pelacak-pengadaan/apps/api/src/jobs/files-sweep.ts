import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rm, stat, utimes } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { sql } from 'kysely';
import type { Database } from '../db/database.js';
import { KEY, PARTIAL_SUFFIX } from '../files/storage.js';

const DAY = 86_400_000;
export const TRASH = 'sampah';

export interface SweepResult {
  /** File tanpa catatan di attachments yang dipindah ke sampah. */
  trashed: number;
  /** File di sampah yang ternyata dipakai lagi, dikembalikan. */
  restored: number;
  /** File di sampah yang sudah lewat masa simpan backup, dihapus. */
  purged: number;
  /** File yang isinya sudah dihapus lewat attachment.redact tetapi masih tertinggal, dihapus. */
  redacted: number;
  /** Sisa tulisan yang terputus (nama sementara) lebih dari sehari, dihapus. */
  partial: number;
}

/** Semua kunci file (YYYY/MM/hex) di bawah folder, beserta waktu ubahnya. */
async function listKeys(root: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const years = await readdir(root).catch(() => [] as string[]);
  for (const y of years.filter((n) => /^\d{4}$/.test(n))) {
    for (const m of (await readdir(join(root, y)).catch(() => [] as string[])).filter((n) =>
      /^\d{2}$/.test(n),
    )) {
      for (const f of await readdir(join(root, y, m)).catch(() => [] as string[])) {
        const key = `${y}/${m}/${f}`;
        if (!KEY.test(key) && !key.endsWith(PARTIAL_SUFFIX)) continue;
        const st = await stat(join(root, key)).catch(() => null);
        if (st?.isFile()) out.set(key, st.mtimeMs);
      }
    }
  }
  return out;
}

async function move(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true });
  await rename(from, to);
}

/**
 * Tugas harian worker untuk folder file (ARSITEKTUR.md, Lampiran):
 * - File tanpa catatan di attachments (transaksinya gagal) yang lebih tua dari sehari dipindah ke `sampah`.
 * - File di sampah baru dihapus setelah `BACKUP_KEEP_DAYS` hari. Selama itu, memulihkan database ke masa lalu
 *   tidak akan kehilangan file yang dirujuknya. File di sampah yang dirujuk lagi dikembalikan.
 * - File yang isinya sudah dihapus lewat attachment.redact tetapi masih tertinggal (mis. proses mati sesudah
 *   COMMIT) dihapus.
 * Hanya menghapus file, tidak pernah menghapus baris database.
 */
export async function sweepFiles(
  db: Database,
  root: string,
  keepDays: number,
  now = Date.now(),
): Promise<SweepResult> {
  const result: SweepResult = { trashed: 0, restored: 0, purged: 0, redacted: 0, partial: 0 };
  const trashRoot = join(root, TRASH);
  // Daftar file dibaca dulu, baru daftar rujukan. File yang tersimpan di antara keduanya pasti lebih muda dari
  // sehari, jadi tidak tersentuh.
  const live = await listKeys(root);
  const trashed = await listKeys(trashRoot);
  const ctx = { userId: null, requestId: randomUUID() }; // scan-ok: request id, bukan ID tabel
  const refs = await db.withTx(ctx, (trx) =>
    sql<{ storage_key: string; redacted: boolean }>`
      SELECT a.storage_key, r.id IS NOT NULL AS redacted
      FROM attachments a LEFT JOIN attachment_redactions r ON r.attachment_id = a.id`.execute(trx),
  );
  const referenced = new Map(refs.rows.map((r) => [r.storage_key, r.redacted]));

  for (const [key, mtime] of live) {
    const path = join(root, key);
    if (key.endsWith(PARTIAL_SUFFIX)) {
      if (now - mtime > DAY) {
        await rm(path, { force: true });
        result.partial++;
      }
      continue;
    }
    const redacted = referenced.get(key);
    if (redacted === true) {
      await rm(path, { force: true });
      result.redacted++;
    } else if (redacted === undefined && now - mtime > DAY) {
      const to = join(trashRoot, key);
      await move(path, to);
      // Waktu ubah = waktu masuk sampah, supaya masa simpannya dihitung dari sini.
      const t = new Date(now);
      await utimes(to, t, t);
      result.trashed++;
    }
  }
  for (const [key, mtime] of trashed) {
    const path = join(trashRoot, key);
    const redacted = referenced.get(key);
    if (redacted === true) {
      await rm(path, { force: true });
      result.redacted++;
    } else if (redacted === false) {
      if (!live.has(key)) await move(path, join(root, key));
      else await rm(path, { force: true });
      result.restored++;
    } else if (now - mtime > keepDays * DAY) {
      await rm(path, { force: true });
      result.purged++;
    }
  }
  return result;
}

/** Menjalankan sweepFiles dan mencatat hasilnya ke system_logs sebagai tugas otomatis (job "files"). */
export async function runFilesJob(db: Database, root: string, keepDays: number): Promise<SweepResult | null> {
  let outcome: 'success' | 'failed' = 'success';
  let detail: Record<string, unknown>;
  let result: SweepResult | null = null;
  try {
    result = await sweepFiles(db, root, keepDays);
    detail = { job: 'files', ...result };
  } catch (err) {
    outcome = 'failed';
    detail = { job: 'files', note: (err as Error).message.slice(0, 500) };
  }
  const ctx = { userId: null, requestId: randomUUID() }; // scan-ok: request id, bukan ID tabel
  await db.withTx(ctx, (trx) =>
    trx
      .insertInto('system_logs')
      .values({
        log_class: 'write',
        source: 'worker',
        action: 'job',
        outcome,
        detail: JSON.stringify(detail),
      })
      .execute(),
  );
  return result;
}
