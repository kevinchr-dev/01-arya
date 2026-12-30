import {
  Inject,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { from, mergeMap, type Observable } from 'rxjs';
import { RESOURCE_KEY, SKIP_LOG_KEY, type ResourceMeta } from '../auth/access.decorator.js';
import { DATABASE } from '../common/context.js';
import type { Database } from '../db/database.js';
import { logRequest } from './system-log.js';

/**
 * Setiap GET yang berhasil dicatat sebagai log read, SEBELUM respons dikirim.
 * Kalau pencatatan gagal, request ikut gagal.
 */
@Injectable()
export class ReadLogInterceptor implements NestInterceptor {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const targets = [context.getHandler(), context.getClass()];
    if (req.method !== 'GET' || this.reflector.getAllAndOverride<boolean>(SKIP_LOG_KEY, targets)) {
      return next.handle();
    }
    const resource = this.reflector.getAllAndOverride<ResourceMeta | undefined>(RESOURCE_KEY, targets);
    return next.handle().pipe(
      mergeMap((value) =>
        from(
          (async () => {
            const status = http.getResponse<Response>().statusCode;
            if (status < 400) {
              await logRequest(this.db, req, {
                logClass: 'read',
                action: 'read',
                status,
                resourceType: resource?.type ?? null,
                resourceId: resource?.idParam ? (req.params[resource.idParam] as string | undefined) : null,
              });
            }
            return value;
          })(),
        ),
      ),
    );
  }
}
