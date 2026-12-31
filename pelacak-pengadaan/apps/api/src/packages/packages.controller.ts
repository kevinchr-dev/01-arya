import {
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  HttpCode,
  Delete,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import {
  cancelDocumentInput,
  closeInput,
  commitmentResultInput,
  correctionInput,
  eventsQuery,
  followupInput,
  handoverInput,
  inviteVendorInput,
  PERMISSIONS,
  purchaseOrderInput,
  requisitionInput,
  transitionInput,
  updatePackageVendorInput,
  updateProjectInput,
  type ActionResult,
  type PackageDetail,
  type PackageEvents,
} from '@pelacak/shared';
import { LogResource, Permission } from '../auth/access.decorator.js';
import { DATABASE, txContext } from '../common/context.js';
import { parseInput } from '../common/parse.js';
import type { Database } from '../db/database.js';
import { PackageActions } from './actions.service.js';
import { ActionRunner } from './action-runner.js';
import { PackageReader } from './read.service.js';
import { RecordActions } from './records.service.js';

const uuid = () => new ParseUUIDPipe({ errorHttpStatusCode: 404 });

@Controller('packages')
export class PackagesController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(ActionRunner) private readonly run: ActionRunner,
    @Inject(PackageActions) private readonly actions: PackageActions,
    @Inject(PackageReader) private readonly reader: PackageReader,
  ) {}

  @Get(':id')
  @Permission(PERMISSIONS.projectRead)
  @LogResource('packages', 'id')
  detail(@Req() req: Request, @Param('id', uuid()) id: string): Promise<PackageDetail> {
    return this.db.withTx(txContext(req), (trx) => this.reader.detail(trx, id));
  }

  @Get(':id/events')
  @Permission(PERMISSIONS.projectRead)
  @LogResource('packages', 'id')
  events(
    @Req() req: Request,
    @Param('id', uuid()) id: string,
    @Query() query: unknown,
  ): Promise<PackageEvents> {
    const q = parseInput(eventsQuery, query);
    return this.db.withTx(txContext(req), (trx) => this.reader.events(trx, id, q));
  }

  @Post(':id/followups')
  @Permission(PERMISSIONS.followupWrite)
  followup(@Req() req: Request, @Param('id', uuid()) id: string): Promise<ActionResult> {
    return this.run.run(req, followupInput, (trx, input, files) =>
      this.actions.followup(trx, id, input, files),
    );
  }

  @Post(':id/transitions')
  @Permission(PERMISSIONS.projectWrite)
  transition(@Req() req: Request, @Param('id', uuid()) id: string): Promise<ActionResult> {
    return this.run.run(req, transitionInput, (trx, input, files) =>
      this.actions.transition(trx, id, input, files),
    );
  }

  @Post(':id/close')
  @Permission(PERMISSIONS.projectWrite)
  close(@Req() req: Request, @Param('id', uuid()) id: string): Promise<ActionResult> {
    return this.run.run(req, closeInput, (trx, input, files) => this.actions.close(trx, id, input, files));
  }

  @Post(':id/requisitions')
  @Permission(PERMISSIONS.projectWrite)
  requisition(@Req() req: Request, @Param('id', uuid()) id: string): Promise<ActionResult> {
    return this.run.run(req, requisitionInput, (trx, input, files) =>
      this.actions.requisition(trx, id, input, files),
    );
  }

  @Post(':id/purchase-orders')
  @Permission(PERMISSIONS.projectWrite)
  purchaseOrder(@Req() req: Request, @Param('id', uuid()) id: string): Promise<ActionResult> {
    return this.run.run(req, purchaseOrderInput, (trx, input, files) =>
      this.actions.purchaseOrder(trx, id, input, files),
    );
  }

  @Post(':id/handovers')
  @Permission(PERMISSIONS.projectWrite)
  handover(@Req() req: Request, @Param('id', uuid()) id: string): Promise<ActionResult> {
    return this.run.run(req, handoverInput, (trx, input, files) =>
      this.actions.handover(trx, id, input, files),
    );
  }

  @Post(':id/document-cancellations')
  @Permission(PERMISSIONS.projectWrite)
  cancelDocument(@Req() req: Request, @Param('id', uuid()) id: string): Promise<ActionResult> {
    return this.run.run(req, cancelDocumentInput, (trx, input, files) =>
      this.actions.cancelDocument(trx, id, input, files),
    );
  }

  @Post(':id/vendors')
  @Permission(PERMISSIONS.projectWrite)
  inviteVendor(@Req() req: Request, @Param('id', uuid()) id: string): Promise<ActionResult> {
    return this.run.run(req, inviteVendorInput, (trx, input) => this.actions.inviteVendor(trx, id, input));
  }
}

@Controller('package-vendors')
export class PackageVendorsController {
  constructor(
    @Inject(ActionRunner) private readonly run: ActionRunner,
    @Inject(PackageActions) private readonly actions: PackageActions,
  ) {}

  @Patch(':id')
  @Permission(PERMISSIONS.projectWrite)
  update(@Req() req: Request, @Param('id', uuid()) id: string): Promise<ActionResult> {
    return this.run.run(
      req,
      updatePackageVendorInput,
      (trx, input) => this.actions.updatePackageVendor(trx, id, input),
      {
        status: 200,
      },
    );
  }
}

@Controller('commitments')
export class CommitmentsController {
  constructor(
    @Inject(ActionRunner) private readonly run: ActionRunner,
    @Inject(PackageActions) private readonly actions: PackageActions,
  ) {}

  @Post(':id/result')
  @Permission(PERMISSIONS.followupWrite)
  result(@Req() req: Request, @Param('id', uuid()) id: string): Promise<ActionResult> {
    return this.run.run(req, commitmentResultInput, (trx, input) =>
      this.actions.commitmentResult(trx, id, input),
    );
  }
}

@Controller('events')
export class EventsController {
  constructor(
    @Inject(ActionRunner) private readonly run: ActionRunner,
    @Inject(RecordActions) private readonly records: RecordActions,
  ) {}

  @Post(':id/corrections')
  @Permission(PERMISSIONS.eventCorrectOwn, PERMISSIONS.eventCorrectAny)
  correct(@Req() req: Request, @Param('id', uuid()) id: string): Promise<ActionResult> {
    return this.run.run(req, correctionInput, (trx, input) =>
      this.records.correct(trx, req.ctx.session!, id, input),
    );
  }
}

@Controller('projects')
export class ProjectChangesController {
  constructor(
    @Inject(ActionRunner) private readonly run: ActionRunner,
    @Inject(RecordActions) private readonly records: RecordActions,
  ) {}

  @Patch(':id')
  @Permission(PERMISSIONS.projectWrite)
  update(@Req() req: Request, @Param('id', uuid()) id: string): Promise<ActionResult> {
    return this.run.run(req, updateProjectInput, (trx, input) => this.records.updateProject(trx, id, input), {
      status: 200,
    });
  }

  @Delete(':id')
  @HttpCode(200)
  @Permission(PERMISSIONS.projectDelete)
  remove(@Req() req: Request, @Param('id', uuid()) id: string): Promise<ActionResult> {
    return this.run.run(req, emptyInput, (trx) => this.records.deleteProject(trx, id), { status: 200 });
  }
}

const emptyInput = z.object({}).passthrough();
