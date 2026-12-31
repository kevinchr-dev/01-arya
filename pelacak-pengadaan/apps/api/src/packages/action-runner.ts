import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { sql } from 'kysely';
import type { z } from 'zod';
import { DATABASE, txContext } from '../common/context.js';
import { idempotencyKey, requestHash, runOnce } from '../common/idempotency.js';
import { parseInput } from '../common/parse.js';
import type { Database, Tx } from '../db/database.js';
import { readUpload, removeAll, type UploadedFile } from '../files/multipart.js';
import { STORAGE, type Storage } from '../files/storage.js';

/**
 * Satu tindakan pengguna: baca isian (dan file), lalu SATU transaksi, paling banyak sekali per Idempotency-Key.
 * File sudah tersimpan sebelum transaksi dimulai; kalau transaksi gagal, atau request ini hanya pengulangan,
 * file itu dihapus lagi. Tidak ada file yang dihapus sebelum COMMIT kecuali file yang belum pernah tercatat.
 */
@Injectable()
export class ActionRunner {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(STORAGE) private readonly storage: Storage,
  ) {}

  async run<S extends z.ZodType, T>(
    req: Request,
    schema: S,
    fn: (trx: Tx, input: z.output<S>, files: UploadedFile[]) => Promise<T>,
    opts: { status?: number } = {},
  ): Promise<T> {
    const key = idempotencyKey(req);
    const maxMb = req.is('multipart/form-data') ? await this.maxMb(req) : 0;
    const { data, files } = await readUpload(req, this.storage, maxMb);
    try {
      const input = parseInput(schema, data);
      const hash = requestHash(req, data, files.map((f) => f.sha256).sort());
      const result = await runOnce(
        this.db,
        txContext(req),
        { key, hash, status: opts.status ?? 201 },
        (trx) => fn(trx, input, files),
      );
      if (result.replayed) await removeAll(this.storage, files);
      return result.body;
    } catch (err) {
      await removeAll(this.storage, files);
      throw err;
    }
  }

  private async maxMb(req: Request): Promise<number> {
    return this.db.withTx(txContext(req), async (trx) => {
      const r = await sql<{
        v: number | null;
      }>`SELECT (setting('attachment.max_mb') #>> '{}')::numeric AS v`.execute(trx);
      return Number(r.rows[0]?.v ?? 20);
    });
  }
}
