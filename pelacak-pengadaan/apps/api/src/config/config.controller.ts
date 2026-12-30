import { Controller, Get, Inject, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { PublicConfig } from '@pelacak/shared';
import { Public } from '../auth/access.decorator.js';
import { CONFIG, DATABASE, txContext } from '../common/context.js';
import { readTextSetting } from '../common/settings.js';
import type { Config } from '../config.js';
import type { Database } from '../db/database.js';

@Controller('config')
export class ConfigController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CONFIG) private readonly cfg: Config,
  ) {}

  /** Bagian publik: nama aplikasi, mode, versi, zona waktu. Data master untuk form ditambahkan di tahap 3. */
  @Get()
  @Public()
  async get(@Req() req: Request): Promise<PublicConfig> {
    return this.db.withTx(txContext(req), async (trx) => ({
      appName: await readTextSetting(trx, 'app.name', 'Pelacak Pengadaan'),
      appEnv: this.cfg.appEnv,
      version: this.cfg.build.version,
      timezone: await readTextSetting(trx, 'app.timezone', 'Asia/Jakarta'),
    }));
  }
}
