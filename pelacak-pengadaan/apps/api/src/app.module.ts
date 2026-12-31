import { Module, type DynamicModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AccessGuard } from './auth/access.guard.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthService } from './auth/auth.service.js';
import { BoardController } from './board/board.controller.js';
import { CONFIG, DATABASE } from './common/context.js';
import { AllExceptionsFilter } from './common/exception.filter.js';
import { ConfigController } from './config/config.controller.js';
import type { Config } from './config.js';
import type { Database } from './db/database.js';
import { DevController } from './dev/dev.controller.js';
import { DevService } from './dev/dev.service.js';
import { HealthController } from './health/health.controller.js';
import { ReadLogInterceptor } from './log/read-log.interceptor.js';
import { ProjectsController } from './projects/projects.controller.js';
import { ProjectsService } from './projects/projects.service.js';

export interface AppOptions {
  /** Hanya untuk uji: controller tambahan. */
  extraControllers?: DynamicModule['controllers'];
}

@Module({})
export class AppModule {
  static forRoot(cfg: Config, db: Database, opts: AppOptions = {}): DynamicModule {
    return {
      module: AppModule,
      controllers: [
        AuthController,
        BoardController,
        ConfigController,
        ProjectsController,
        HealthController,
        // /dev hanya ada di development. Di mode lain alamatnya memang tidak terdaftar.
        ...(cfg.isDevelopment ? [DevController] : []),
        ...(opts.extraControllers ?? []),
      ],
      providers: [
        { provide: CONFIG, useValue: cfg },
        { provide: DATABASE, useValue: db },
        AuthService,
        ProjectsService,
        ...(cfg.isDevelopment ? [DevService] : []),
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_INTERCEPTOR, useClass: ReadLogInterceptor },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
    };
  }
}
