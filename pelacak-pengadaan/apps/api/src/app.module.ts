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
import { AttachmentsController } from './files/attachments.controller.js';
import { FolderStorage, STORAGE } from './files/storage.js';
import { PackageActions } from './packages/actions.service.js';
import { ActionRunner } from './packages/action-runner.js';
import {
  CommitmentsController,
  EventsController,
  PackagesController,
  PackageVendorsController,
  ProjectChangesController,
} from './packages/packages.controller.js';
import { PackageReader } from './packages/read.service.js';
import { RecordActions } from './packages/records.service.js';
import { ProjectsController } from './projects/projects.controller.js';
import { ProjectsService } from './projects/projects.service.js';
import { AccessService } from './manage/access.service.js';
import { GeneralService } from './manage/general.service.js';
import { ManageController } from './manage/manage.controller.js';
import { LogReader } from './reports/log-reader.service.js';
import { ReportService } from './reports/report.service.js';
import { ReportsController } from './reports/reports.controller.js';
import { MasterService } from './manage/master.service.js';
import { StructureService } from './manage/structure.service.js';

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
        ProjectChangesController,
        PackagesController,
        PackageVendorsController,
        CommitmentsController,
        EventsController,
        AttachmentsController,
        ManageController,
        ReportsController,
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
        { provide: STORAGE, useValue: new FolderStorage(cfg.storagePath) },
        ActionRunner,
        PackageActions,
        PackageReader,
        RecordActions,
        StructureService,
        MasterService,
        AccessService,
        GeneralService,
        LogReader,
        ReportService,
        ...(cfg.isDevelopment ? [DevService] : []),
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_INTERCEPTOR, useClass: ReadLogInterceptor },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
    };
  }
}
