import { Controller, Get, HttpCode, Inject, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import {
  calendarSave,
  masterSave,
  PERMISSIONS,
  prioritySave,
  roleSave,
  settingsSave,
  slaSave,
  stageSave,
  userSave,
  vendorSave,
  type BackupStatus,
  type CalendarPage,
  type GeneralPage,
  type MasterPage,
  type PriorityRow,
  type RolePage,
  type SaveResult,
  type SlaPage,
  type StagePage,
  type UserPage,
  type VendorPage,
} from '@pelacak/shared';
import { LogResource, Permission } from '../auth/access.decorator.js';
import { DATABASE, txContext } from '../common/context.js';
import { parseInput } from '../common/parse.js';
import type { Database, Tx } from '../db/database.js';
import { ActionRunner } from '../packages/action-runner.js';
import { AccessService } from './access.service.js';
import { GeneralService } from './general.service.js';
import { MasterService } from './master.service.js';
import { StructureService } from './structure.service.js';

const workflowQuery = z.object({ workflowId: z.uuid().optional() });
const ADMIN = PERMISSIONS.adminManage;
const USERS = PERMISSIONS.userManage;

@Controller('admin')
export class ManageController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(ActionRunner) private readonly run: ActionRunner,
    @Inject(StructureService) private readonly structure: StructureService,
    @Inject(MasterService) private readonly master: MasterService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(GeneralService) private readonly general: GeneralService,
  ) {}

  /** Satu Simpan = satu transaksi; jawabannya halaman yang sudah diperbarui dari transaksi yang sama. */
  private save<S extends z.ZodType, P>(
    req: Request,
    schema: S,
    apply: (trx: Tx, input: z.output<S>) => Promise<number>,
    page: (trx: Tx, input: z.output<S>) => Promise<P>,
  ): Promise<SaveResult<P>> {
    return this.run.run(
      req,
      schema,
      async (trx, input) => {
        const changed = await apply(trx, input);
        return { changed, page: await page(trx, input) };
      },
      { status: 200 },
    );
  }

  private read<T>(req: Request, fn: (trx: Tx) => Promise<T>): Promise<T> {
    return this.db.withTx(txContext(req), fn);
  }

  @Get('sla')
  @Permission(ADMIN)
  @LogResource('admin.sla')
  sla(@Req() req: Request, @Query() q: unknown): Promise<SlaPage> {
    const { workflowId } = parseInput(workflowQuery, q);
    return this.read(req, (trx) => this.structure.sla(trx, workflowId));
  }

  @HttpCode(200)
  @Post('sla')
  @Permission(ADMIN)
  saveSla(@Req() req: Request): Promise<SaveResult<SlaPage>> {
    return this.save(
      req,
      slaSave,
      (trx, input) => this.structure.saveSla(trx, input),
      (trx, input) => this.structure.sla(trx, input.workflowId),
    );
  }

  @Get('priorities')
  @Permission(ADMIN)
  @LogResource('admin.priorities')
  priorities(@Req() req: Request): Promise<PriorityRow[]> {
    return this.read(req, (trx) => this.structure.priorities(trx));
  }

  @HttpCode(200)
  @Post('priorities')
  @Permission(ADMIN)
  savePriorities(@Req() req: Request): Promise<SaveResult<PriorityRow[]>> {
    return this.save(
      req,
      prioritySave,
      (trx, input) => this.structure.savePriorities(trx, input),
      (trx) => this.structure.priorities(trx),
    );
  }

  @Get('stages')
  @Permission(ADMIN)
  @LogResource('admin.stages')
  stages(@Req() req: Request, @Query() q: unknown): Promise<StagePage> {
    const { workflowId } = parseInput(workflowQuery, q);
    return this.read(req, (trx) => this.structure.stages(trx, workflowId));
  }

  @HttpCode(200)
  @Post('stages')
  @Permission(ADMIN)
  saveStages(@Req() req: Request): Promise<SaveResult<StagePage>> {
    return this.save(
      req,
      stageSave,
      (trx, input) => this.structure.saveStages(trx, input),
      (trx, input) => this.structure.stages(trx, input.workflowId),
    );
  }

  @Get('calendar')
  @Permission(ADMIN)
  @LogResource('admin.calendar')
  calendar(@Req() req: Request): Promise<CalendarPage> {
    return this.read(req, (trx) => this.structure.calendar(trx));
  }

  @HttpCode(200)
  @Post('calendar')
  @Permission(ADMIN)
  saveCalendar(@Req() req: Request): Promise<SaveResult<CalendarPage>> {
    return this.save(
      req,
      calendarSave,
      (trx, input) => this.structure.saveCalendar(trx, input),
      (trx) => this.structure.calendar(trx),
    );
  }

  @Get('master')
  @Permission(ADMIN)
  @LogResource('admin.master')
  masterData(@Req() req: Request): Promise<MasterPage> {
    return this.read(req, (trx) => this.master.master(trx));
  }

  @HttpCode(200)
  @Post('master')
  @Permission(ADMIN)
  saveMaster(@Req() req: Request): Promise<SaveResult<MasterPage>> {
    return this.save(
      req,
      masterSave,
      (trx, input) => this.master.saveMaster(trx, input),
      (trx) => this.master.master(trx),
    );
  }

  @Get('vendors')
  @Permission(ADMIN)
  @LogResource('admin.vendors')
  vendors(@Req() req: Request): Promise<VendorPage> {
    return this.read(req, (trx) => this.master.vendors(trx));
  }

  @HttpCode(200)
  @Post('vendors')
  @Permission(ADMIN)
  saveVendors(@Req() req: Request): Promise<SaveResult<VendorPage>> {
    return this.save(
      req,
      vendorSave,
      (trx, input) => this.master.saveVendors(trx, input),
      (trx) => this.master.vendors(trx),
    );
  }

  @Get('users')
  @Permission(USERS)
  @LogResource('admin.users')
  users(@Req() req: Request): Promise<UserPage> {
    return this.read(req, (trx) => this.access.users(trx, req.ctx.session!.userId));
  }

  @HttpCode(200)
  @Post('users')
  @Permission(USERS)
  saveUsers(@Req() req: Request): Promise<SaveResult<UserPage>> {
    const self = req.ctx.session!.userId;
    return this.save(
      req,
      userSave,
      (trx, input) => this.access.saveUsers(trx, self, input),
      (trx) => this.access.users(trx, self),
    );
  }

  @Get('roles')
  @Permission(USERS)
  @LogResource('admin.roles')
  roles(@Req() req: Request): Promise<RolePage> {
    return this.read(req, (trx) => this.access.roles(trx));
  }

  @HttpCode(200)
  @Post('roles')
  @Permission(USERS)
  saveRoles(@Req() req: Request): Promise<SaveResult<RolePage>> {
    return this.save(
      req,
      roleSave,
      (trx, input) => this.access.saveRoles(trx, input),
      (trx) => this.access.roles(trx),
    );
  }

  @Get('general')
  @Permission(ADMIN)
  @LogResource('admin.general')
  generalPage(@Req() req: Request): Promise<GeneralPage> {
    return this.read(req, (trx) => this.general.page(trx));
  }

  @HttpCode(200)
  @Post('settings')
  @Permission(ADMIN)
  saveSettings(@Req() req: Request): Promise<SaveResult<GeneralPage>> {
    return this.save(
      req,
      settingsSave,
      (trx, input) => this.general.saveSettings(trx, input),
      (trx) => this.general.page(trx),
    );
  }

  /** Untuk peringatan backup di semua halaman (hanya pengguna dengan admin.manage). */
  @Get('status')
  @Permission(ADMIN)
  @LogResource('admin.status')
  status(@Req() req: Request): Promise<BackupStatus> {
    return this.read(req, (trx) => this.general.backup(trx));
  }
}
