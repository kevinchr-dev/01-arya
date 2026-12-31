import { Controller, Get, Inject, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  PERMISSIONS,
  projectLogQuery,
  reportQuery,
  systemLogQuery,
  type ProjectLogPage,
  type ReportPage,
  type SystemLogPage,
} from '@pelacak/shared';
import { LogResource, Permission, SkipLog } from '../auth/access.decorator.js';
import { DATABASE, txContext } from '../common/context.js';
import { parseInput } from '../common/parse.js';
import type { Database, Tx } from '../db/database.js';
import { writeRequestLog } from '../log/system-log.js';
import { projectLogWorkbook, reportWorkbook, systemLogWorkbook } from './excel.js';
import { ensureExportable, LogReader } from './log-reader.service.js';
import { ReportService } from './report.service.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

async function timezone(trx: Tx): Promise<string> {
  const r = await trx
    .selectNoFrom((eb) => eb.fn<string>('app_timezone', []).as('tz'))
    .executeTakeFirstOrThrow();
  return r.tz;
}

/**
 * Log project, log sistem, laporan, dan ekspornya (PRD §7, §8).
 * Ekspor dicatat sebagai write/export (bukan read), di transaksi yang sama dengan pembacaannya,
 * beserta saringan dan jumlah barisnya.
 */
@Controller()
export class ReportsController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(LogReader) private readonly logs: LogReader,
    @Inject(ReportService) private readonly reports: ReportService,
  ) {}

  @Get('logs/project')
  @Permission(PERMISSIONS.projectRead)
  @LogResource('logs.project')
  projectLog(@Req() req: Request, @Query() query: unknown): Promise<ProjectLogPage> {
    const f = parseInput(projectLogQuery, query);
    return this.db.withTx(txContext(req), (trx) => this.logs.projectLog(trx, f));
  }

  @Get('logs/system')
  @Permission(PERMISSIONS.logSystemRead)
  @LogResource('logs.system')
  systemLog(@Req() req: Request, @Query() query: unknown): Promise<SystemLogPage> {
    const f = parseInput(systemLogQuery, query);
    return this.db.withTx(txContext(req), (trx) => this.logs.systemLog(trx, f));
  }

  @Get('reports/sla')
  @Permission(PERMISSIONS.projectRead)
  @LogResource('reports')
  report(@Req() req: Request, @Query() query: unknown): Promise<ReportPage> {
    const f = parseInput(reportQuery, query);
    return this.db.withTx(txContext(req), (trx) => this.reports.report(trx, f));
  }

  @Get('logs/project/export')
  @SkipLog()
  @Permission(PERMISSIONS.projectRead)
  async exportProjectLog(@Req() req: Request, @Res() res: Response, @Query() query: unknown): Promise<void> {
    const { cursor: _c, limit: _l, ...filters } = parseInput(projectLogQuery, query);
    const file = await this.db.withTx(txContext(req), async (trx) => {
      const page = await this.logs.projectLog(trx, filters as typeof filters & { limit: number }, {
        all: true,
      });
      ensureExportable(page);
      await this.logExport(trx, req, 'logs.project', filters, page.rows.length);
      return projectLogWorkbook(page.rows, await timezone(trx));
    });
    send(res, file, 'log-project');
  }

  @Get('logs/system/export')
  @SkipLog()
  @Permission(PERMISSIONS.logSystemRead)
  async exportSystemLog(@Req() req: Request, @Res() res: Response, @Query() query: unknown): Promise<void> {
    const { cursor: _c, limit: _l, ...filters } = parseInput(systemLogQuery, query);
    const file = await this.db.withTx(txContext(req), async (trx) => {
      const page = await this.logs.systemLog(trx, filters as typeof filters & { limit: number }, {
        all: true,
      });
      ensureExportable(page);
      await this.logExport(trx, req, 'logs.system', filters, page.rows.length);
      return systemLogWorkbook(page.rows, await timezone(trx));
    });
    send(res, file, 'log-sistem');
  }

  @Get('reports/sla/export')
  @SkipLog()
  @Permission(PERMISSIONS.projectRead)
  async exportReport(@Req() req: Request, @Res() res: Response, @Query() query: unknown): Promise<void> {
    const f = parseInput(reportQuery, query);
    const file = await this.db.withTx(txContext(req), async (trx) => {
      const page = await this.reports.report(trx, f);
      await this.logExport(trx, req, 'reports', { ...f, workflowId: page.workflowId }, page.stages.length);
      const name = page.workflows.find((w) => w.id === page.workflowId)?.name ?? '';
      return reportWorkbook(page, name);
    });
    send(res, file, `laporan-${f.from}-${f.to}`);
  }

  private logExport(trx: Tx, req: Request, resource: string, filters: object, rows: number) {
    return writeRequestLog(trx, req, {
      logClass: 'write',
      action: 'export',
      status: 200,
      resourceType: resource,
      detail: { filters, rows },
    });
  }
}

function send(res: Response, file: Buffer, base: string) {
  const day = new Date().toISOString().slice(0, 10);
  res.status(200);
  res.setHeader('Content-Type', XLSX);
  res.setHeader('Content-Length', String(file.length));
  res.setHeader('Content-Disposition', `attachment; filename="${base}-${day}.xlsx"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(file);
}
