import { Controller, Get, Inject, Req } from '@nestjs/common';
import type { Request } from 'express';
import { sql } from 'kysely';
import { Permission, Public } from '../src/auth/access.decorator.js';
import { DATABASE, txContext } from '../src/common/context.js';
import type { Database } from '../src/db/database.js';

/** Endpoint yang LUPA menyatakan izinnya. Harus selalu ditolak. */
@Controller('uji-tanpa-izin')
export class UndeclaredController {
  @Get()
  get(): { bocor: true } {
    return { bocor: true };
  }
}

@Controller('uji')
export class ProbeController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get('butuh-izin')
  @Permission('log.system.read')
  needsPermission(): { ok: true } {
    return { ok: true };
  }

  /** Isi app.user_id di dalam transaksi request ini, dan koneksi yang dipakai. */
  @Get('konteks')
  @Public()
  context(@Req() req: Request): Promise<{ userId: string; requestId: string; pid: number }> {
    return this.db.withTx(txContext(req), async (trx) => {
      const r = await sql<{ user_id: string; request_id: string; pid: number }>`
        SELECT current_setting('app.user_id', true) AS user_id,
               current_setting('app.request_id', true) AS request_id,
               pg_backend_pid() AS pid`.execute(trx);
      const row = r.rows[0]!;
      return { userId: row.user_id, requestId: row.request_id, pid: row.pid };
    });
  }
}
