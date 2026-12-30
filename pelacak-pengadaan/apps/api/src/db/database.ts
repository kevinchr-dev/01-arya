import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import type pg from 'pg';
import type { DB } from './types.js';

export type Tx = Transaction<DB>;

export interface TxContext {
  /** Kosong untuk request tanpa login (mis. login, /dev). */
  userId: string | null;
  /** UUID. Bukan ID tabel, jadi boleh versi 4. */
  requestId: string;
}

const RETRYABLE = new Set(['40001', '40P01']);
const MAX_RETRIES = 3;

/**
 * Satu-satunya jalan ke database. Objek Kysely disimpan privat, jadi tidak ada query yang bisa berjalan
 * tanpa withTx dan tanpa app.user_id / app.request_id.
 */
export class Database {
  readonly #db: Kysely<DB>;
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
    this.#db = new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
  }

  /**
   * Satu tindakan pengguna = satu withTx. Kalau callback gagal, semuanya batal.
   * Diulang otomatis hanya untuk serialization failure dan deadlock, paling banyak tiga kali.
   * Hasil dikembalikan setelah COMMIT berhasil.
   */
  async withTx<T>(ctx: TxContext, fn: (trx: Tx) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.#db.transaction().execute(async (trx) => {
          // Parameter ketiga true: hanya berlaku di transaksi ini, tidak bocor lewat connection pool.
          await sql`SELECT set_config('app.user_id', ${ctx.userId ?? ''}, true),
                           set_config('app.request_id', ${ctx.requestId}, true)`.execute(trx);
          return fn(trx);
        });
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (attempt < MAX_RETRIES && code && RETRYABLE.has(code)) continue;
        throw err;
      }
    }
  }

  /**
   * Worker memegang advisory lock di koneksi tersendiri selama hidup, supaya hanya satu worker yang bekerja.
   * Mengembalikan fungsi untuk melepas lock, atau null kalau lock sedang dipegang proses lain.
   */
  async tryHoldLock(key: number, onLost: (err: Error) => void): Promise<(() => Promise<void>) | null> {
    const client = await this.#pool.connect();
    try {
      const r = await client.query<{ ok: boolean }>('SELECT pg_try_advisory_lock($1) AS ok', [key]);
      if (!r.rows[0]?.ok) {
        client.release();
        return null;
      }
    } catch (err) {
      client.release(err as Error);
      throw err;
    }
    client.on('error', onLost);
    return async () => {
      client.off('error', onLost);
      try {
        await client.query('SELECT pg_advisory_unlock($1)', [key]);
      } finally {
        client.release();
      }
    };
  }

  async close(): Promise<void> {
    await this.#db.destroy();
  }
}
