import { HttpException, HttpStatus } from '@nestjs/common';
import type { ZodError } from 'zod';

/** Error dengan pesan yang aman ditampilkan ke pengguna. */
export class AppError extends HttpException {
  constructor(
    status: number,
    message: string,
    readonly extra: { code?: string; fields?: Record<string, string>; detail?: unknown } = {},
  ) {
    super(message, status);
  }
}

/** Ditolak oleh pemeriksaan izin. Dicatat ke log sistem sebagai "denied". */
export class AccessDeniedError extends AppError {
  constructor(
    status: HttpStatus.UNAUTHORIZED | HttpStatus.FORBIDDEN,
    message: string,
    readonly reason: string,
  ) {
    super(status, message, { code: reason });
  }
}

export function validationError(err: ZodError): AppError {
  const fields: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join('.') || '_';
    fields[key] ??= issue.message;
  }
  return new AppError(HttpStatus.UNPROCESSABLE_ENTITY, 'Periksa lagi isian yang ditandai.', { fields });
}
