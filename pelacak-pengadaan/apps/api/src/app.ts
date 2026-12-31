import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule, type AppOptions } from './app.module.js';
import type { Config } from './config.js';
import type { Database } from './db/database.js';

export async function createApp(
  cfg: Config,
  db: Database,
  opts: AppOptions = {},
): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(cfg, db, opts), {
    logger: ['error', 'warn'],
    bodyParser: true,
  });
  app.setGlobalPrefix('api');
  app.disable('x-powered-by');
  // Percayai X-Forwarded-For hanya dari proxy sendiri: TRUST_PROXY berisi jumlah hop atau alamat/subnet proxy.
  app.set('trust proxy', cfg.trustProxy);
  app.use((req: Request, res: Response, next: NextFunction) => {
    req.ctx = { requestId: randomUUID(), session: null };
    res.setHeader('X-Request-Id', req.ctx.requestId);
    res.setHeader('X-App-Version', cfg.build.version);
    if (cfg.slot) res.setHeader('X-App-Slot', cfg.slot);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.enableShutdownHooks();
  return app;
}
