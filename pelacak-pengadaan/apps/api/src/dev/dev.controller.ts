import { Controller, Get, Inject, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { DevInfo } from '@pelacak/shared';
import { Public } from '../auth/access.decorator.js';
import { DevService } from './dev.service.js';

/**
 * Hanya didaftarkan saat APP_ENV=development (lihat app.module.ts). Di mode lain alamat ini tidak ada,
 * jadi jawabannya 404 yang sama persis dengan alamat lain yang tidak ada.
 * Tanpa login, jadi isinya tidak boleh memuat password, token, isi .env, alamat database, atau data project.
 */
@Controller('dev')
export class DevController {
  constructor(@Inject(DevService) private readonly dev: DevService) {}

  @Get('info')
  @Public()
  info(@Req() req: Request): Promise<DevInfo> {
    return this.dev.info(req.ctx);
  }
}
