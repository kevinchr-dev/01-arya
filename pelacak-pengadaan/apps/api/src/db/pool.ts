import pg from 'pg';
import type { Config } from '../config.js';

// Kolom date tetap string "YYYY-MM-DD". int8 (detik kerja, ukuran) menjadi number; nilainya jauh di bawah 2^53.
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v));

export function createPool(cfg: Config['db'], applicationName: string): pg.Pool {
  return new pg.Pool({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    max: cfg.poolMax,
    application_name: applicationName,
  });
}
