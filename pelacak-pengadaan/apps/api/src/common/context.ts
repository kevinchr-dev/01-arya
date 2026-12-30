import type { Request } from 'express';
import type { TxContext } from '../db/database.js';

export interface SessionUser {
  sessionId: string;
  userId: string;
  name: string;
  username: string;
  mustChangePassword: boolean;
  roles: string[];
  permissions: Set<string>;
}

export interface RequestContext {
  requestId: string;
  session: SessionUser | null;
}

declare module 'express-serve-static-core' {
  interface Request {
    ctx: RequestContext;
  }
}

export function txContext(req: Request): TxContext {
  return { userId: req.ctx.session?.userId ?? null, requestId: req.ctx.requestId };
}

export const DATABASE = Symbol('DATABASE');
export const CONFIG = Symbol('CONFIG');
