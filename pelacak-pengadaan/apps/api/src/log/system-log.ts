import type { Request } from 'express';
import type { Database } from '../db/database.js';
import type { Tx } from '../db/database.js';
import { txContext } from '../common/context.js';

export interface LogEntry {
  logClass: 'read' | 'write';
  action: string;
  outcome?: 'success' | 'failed' | 'denied';
  status?: number;
  userId?: string | null;
  actorLabel?: string | null;
  resourceType?: string | null;
  resourceId?: string | null;
  detail?: Record<string, unknown> | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Menulis satu baris system_logs untuk request ini. Password, token, dan cookie tidak pernah ikut. */
export async function writeRequestLog(trx: Tx, req: Request, e: LogEntry): Promise<void> {
  const session = req.ctx.session;
  await trx
    .insertInto('system_logs')
    .values({
      log_class: e.logClass,
      source: 'api',
      action: e.action,
      outcome: e.outcome ?? 'success',
      user_id: e.userId !== undefined ? e.userId : (session?.userId ?? null),
      actor_label: e.actorLabel !== undefined ? e.actorLabel : (session?.name ?? null),
      request_id: req.ctx.requestId,
      http_method: req.method,
      http_path: req.originalUrl.split('?')[0] ?? req.originalUrl,
      http_status: e.status ?? null,
      ip_address: req.ip ?? null,
      user_agent: req.get('user-agent') ?? null,
      resource_type: e.resourceType ?? null,
      resource_id: e.resourceId && UUID.test(e.resourceId) ? e.resourceId : null,
      detail: e.detail ? JSON.stringify(e.detail) : null,
    })
    .execute();
}

/** Log dalam transaksinya sendiri, untuk kejadian yang tidak mengubah data (read, ditolak). */
export function logRequest(db: Database, req: Request, e: LogEntry): Promise<void> {
  return db.withTx(txContext(req), (trx) => writeRequestLog(trx, req, e));
}
