import { HttpStatus, Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ACCESS_KEY, type Access } from './access.decorator.js';
import { AccessDeniedError } from '../common/errors.js';
import { CONFIG, DATABASE } from '../common/context.js';
import { originAllowed, type Config } from '../config.js';
import type { Database } from '../db/database.js';
import { readSessionToken, resolveSession } from './sessions.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Global. Endpoint tanpa pernyataan akses selalu ditolak. */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CONFIG) private readonly cfg: Config,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const token = readSessionToken(req);
    req.ctx.session = token ? await resolveSession(this.db, req.ctx.requestId, token) : null;

    const access = this.reflector.getAllAndOverride<Access | undefined>(ACCESS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!access) {
      throw new AccessDeniedError(
        HttpStatus.FORBIDDEN,
        'Akses ke alamat ini belum diatur.',
        'no_declaration',
      );
    }

    // Request yang mengubah data harus datang dari halaman aplikasi sendiri.
    if (!SAFE_METHODS.has(req.method) && !originAllowed(this.cfg.appOrigins, req.get('origin'))) {
      throw new AccessDeniedError(
        HttpStatus.FORBIDDEN,
        'Permintaan ditolak karena asalnya tidak dikenal.',
        'bad_origin',
      );
    }

    if (access.kind === 'public') return true;
    const session = req.ctx.session;
    if (!session) throw new AccessDeniedError(HttpStatus.UNAUTHORIZED, 'Silakan login dulu.', 'no_session');
    if (access.kind === 'login') return true;

    if (session.mustChangePassword) {
      throw new AccessDeniedError(
        HttpStatus.FORBIDDEN,
        'Ganti password awal Anda dulu.',
        'password_change_required',
      );
    }
    if (!access.anyOf.some((code) => session.permissions.has(code))) {
      throw new AccessDeniedError(
        HttpStatus.FORBIDDEN,
        'Anda tidak punya izin untuk tindakan ini.',
        'no_permission',
      );
    }
    return true;
  }
}
