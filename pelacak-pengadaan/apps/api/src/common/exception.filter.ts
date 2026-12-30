import { Catch, HttpException, Inject, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { ApiError } from '@pelacak/shared';
import { AccessDeniedError, AppError } from './errors.js';
import { CONFIG, DATABASE } from './context.js';
import type { Config } from '../config.js';
import type { Database } from '../db/database.js';
import { isPgError, mapDbError } from '../db/errors.js';
import { logRequest } from '../log/system-log.js';

export const NOT_FOUND_MESSAGE = 'Alamat tidak ditemukan.';

/** Semua error berakhir di sini: dipetakan ke pesan yang jelas, dan penolakan akses dicatat. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CONFIG) private readonly cfg: Config,
  ) {}

  async catch(err: unknown, host: ArgumentsHost): Promise<void> {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const { status, body, logAsBug } = this.describe(err);

    if (err instanceof AccessDeniedError) {
      try {
        // Ditolak dicatat sebagai write supaya tidak ikut kedaluwarsa bersama log read.
        await logRequest(this.db, req, {
          logClass: 'write',
          action: 'denied',
          outcome: 'denied',
          status,
          detail: { reason: err.reason },
        });
      } catch (logErr) {
        this.report(req, logErr);
        this.send(res, 500, { message: 'Terjadi kesalahan di server.' });
        return;
      }
    }
    if (logAsBug) this.report(req, err);
    if (this.cfg.isDevelopment && logAsBug) body.detail = describeForDeveloper(err);
    this.send(res, status, body);
  }

  private describe(err: unknown): { status: number; body: ApiError; logAsBug: boolean } {
    if (err instanceof AppError) {
      return { status: err.getStatus(), body: { message: err.message, ...err.extra }, logAsBug: false };
    }
    if (err instanceof HttpException) {
      const status = err.getStatus();
      if (status === 404) return { status, body: { message: NOT_FOUND_MESSAGE }, logAsBug: false };
      if (status === 413) return { status, body: { message: 'Isi request terlalu besar.' }, logAsBug: false };
      if (status < 500) return { status, body: { message: 'Isi request tidak valid.' }, logAsBug: false };
      return { status, body: { message: 'Terjadi kesalahan di server.' }, logAsBug: true };
    }
    if (isPgError(err)) {
      const m = mapDbError(err);
      return { status: m.status, body: { message: m.message }, logAsBug: m.isBug };
    }
    return { status: 500, body: { message: 'Terjadi kesalahan di server.' }, logAsBug: true };
  }

  private send(res: Response, status: number, body: ApiError): void {
    if (res.headersSent) return;
    res.status(status).json(body);
  }

  private report(req: Request, err: unknown): void {
    console.error(`[${req.ctx?.requestId ?? '-'}] ${req.method} ${req.originalUrl.split('?')[0]}`, err);
  }
}

function describeForDeveloper(err: unknown): unknown {
  if (err instanceof Error) {
    const e = err as Error & { code?: string; constraint?: string };
    return { name: e.name, message: e.message, code: e.code, constraint: e.constraint };
  }
  return String(err);
}
