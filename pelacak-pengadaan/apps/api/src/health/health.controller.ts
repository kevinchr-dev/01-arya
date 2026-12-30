import { Controller, Get, Inject, Req, Res } from '@nestjs/common';
import { access, constants } from 'node:fs/promises';
import type { Request, Response } from 'express';
import { Public, SkipLog } from '../auth/access.decorator.js';
import { CONFIG, DATABASE, txContext } from '../common/context.js';
import { pendingMigrations, ping } from '../common/migrations.js';
import type { Config } from '../config.js';
import type { Database } from '../db/database.js';

@Controller('health')
@Public()
@SkipLog()
export class HealthController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CONFIG) private readonly cfg: Config,
  ) {}

  @Get('live')
  live(): { status: string } {
    return { status: 'hidup' };
  }

  /** Siap menerima pengguna: database terjangkau, semua migrasi yang dibawa image sudah jalan, penyimpanan bisa ditulis. */
  @Get('ready')
  async ready(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<{ status: string }> {
    try {
      const pending = await this.db.withTx(txContext(req), async (trx) => {
        await ping(trx);
        return pendingMigrations(trx, this.cfg.migrationsDir);
      });
      await access(this.cfg.storagePath, constants.W_OK);
      if (pending.length === 0) return { status: 'siap' };
    } catch {
      // Jawaban sengaja tanpa rincian.
    }
    res.status(503);
    return { status: 'tidak siap' };
  }
}
