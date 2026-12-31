import { createHash } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import type { Request } from 'express';
import { sql } from 'kysely';
import type { Database, Tx, TxContext } from '../db/database.js';
import { AppError } from './errors.js';

export interface Once<T> {
  body: T;
  /** true = jawaban tersimpan dari request sebelumnya dengan kunci yang sama; tidak ada yang ditulis lagi. */
  replayed: boolean;
}

/** Kunci dari header Idempotency-Key. Kosong = tanpa perlindungan pengulangan. */
export function idempotencyKey(req: Request): string | null {
  const k = req.get('idempotency-key')?.trim();
  if (!k) return null;
  if (k.length < 8 || k.length > 200)
    throw new AppError(HttpStatus.BAD_REQUEST, 'Idempotency-Key tidak valid.');
  return k;
}

export function requestHash(req: Request, data: unknown, fileHashes: readonly string[]): string {
  return createHash('sha256')
    .update(
      JSON.stringify({ method: req.method, path: req.originalUrl.split('?')[0], data, files: fileHashes }),
    )
    .digest('hex');
}

/**
 * Satu tindakan, satu transaksi, paling banyak satu kali per kunci. Request dengan kunci yang sama menunggu
 * (advisory lock) sampai yang pertama selesai, lalu menerima jawabannya tanpa menulis apa pun lagi.
 * Kunci dicatat di transaksi yang sama, jadi hanya ada kalau tindakannya tersimpan.
 */
export async function runOnce<T>(
  db: Database,
  ctx: TxContext,
  once: { key: string | null; hash: string; status: number },
  fn: (trx: Tx) => Promise<T>,
): Promise<Once<T>> {
  if (!once.key) return { body: await db.withTx(ctx, fn), replayed: false };
  const key = once.key;
  const userId = ctx.userId!;
  return db.withTx(ctx, async (trx) => {
    await sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${userId}:${key}`}, 7))`.execute(trx);
    const prior = await trx
      .selectFrom('idempotency_keys')
      .select(['request_hash', 'response_body'])
      .where('user_id', '=', userId)
      .where('key', '=', key)
      .executeTakeFirst();
    if (prior) {
      if (prior.request_hash !== once.hash)
        throw new AppError(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'Kunci pengulangan ini sudah dipakai untuk isian lain. Muat ulang form, lalu simpan lagi.',
        );
      return { body: prior.response_body as T, replayed: true };
    }
    const body = await fn(trx);
    await trx
      .insertInto('idempotency_keys')
      .values({
        user_id: userId,
        key,
        request_hash: once.hash,
        response_status: once.status,
        response_body: JSON.stringify(body),
      })
      .execute();
    return { body, replayed: false };
  });
}
