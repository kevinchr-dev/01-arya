import { Controller, Get, Inject, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { boardQuery, PERMISSIONS, type Board, type BoardItem, type SlaStatus } from '@pelacak/shared';
import { LogResource, Permission } from '../auth/access.decorator.js';
import { DATABASE, txContext } from '../common/context.js';
import { parseInput } from '../common/parse.js';
import type { Database } from '../db/database.js';

const iso = (d: Date | null) => (d ? d.toISOString() : null);

@Controller('board')
export class BoardController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /**
   * Satu baris per paket, langsung dari v_board. Durasi dan status SLA dihitung database.
   * Urutan paket yang berjalan: sla_rank, priority_level, remaining_seconds. Yang sudah ditutup: terbaru dulu.
   */
  @Get()
  @Permission(PERMISSIONS.projectRead)
  @LogResource('packages')
  async get(@Req() req: Request, @Query() query: unknown): Promise<Board> {
    const { status } = parseInput(boardQuery, query);
    const rows = await this.db.withTx(txContext(req), (trx) => {
      let q = trx
        .selectFrom('v_board as b')
        .innerJoin('packages as p', 'p.id', 'b.package_id')
        .innerJoin('package_types as t', 't.id', 'p.package_type_id')
        .leftJoin('v_followup_due as f', (j) =>
          j
            .onRef('f.package_id', '=', 'b.package_id')
            .on((eb) => eb.or([eb('f.is_scheduled', '=', true), eb('f.is_stale', '=', true)])),
        )
        .selectAll('b')
        .select([
          't.name as package_type_name',
          'p.workflow_id',
          'f.package_id as due_package_id',
          'f.is_scheduled',
          'f.is_stale',
        ]);
      q =
        status === 'open'
          ? q
              .where('b.outcome', 'is', null)
              .orderBy('b.sla_rank')
              .orderBy('b.priority_level')
              .orderBy('b.remaining_seconds')
          : q.where('b.outcome', '=', status).orderBy('b.started_at', 'desc');
      return q.orderBy('b.package_id').execute();
    });
    const items = rows.map((r): BoardItem => ({
      packageId: r.package_id!,
      projectId: r.project_id!,
      projectName: r.project_name!,
      packageName: r.package_name!,
      packageTypeName: r.package_type_name,
      workflowId: r.workflow_id,
      rfNumbers: r.rf_numbers ?? [],
      poNumbers: r.po_numbers ?? [],
      priorityCode: r.priority_code!,
      priorityLevel: r.priority_level!,
      stageId: r.stage_id,
      stageName: r.stage_name,
      partyId: r.party_id,
      partyName: r.party_name,
      outcome: r.outcome as BoardItem['outcome'],
      isPaused: Boolean(r.is_paused),
      pauseReason: r.pause_reason,
      startedAt: iso(r.started_at),
      targetDays: r.target_days,
      usedSeconds: r.used_seconds,
      remainingSeconds: r.remaining_seconds,
      dueAt: iso(r.due_at),
      slaStatus: r.sla_status as SlaStatus,
      nextFollowupOn: r.next_followup_on,
      nextAction: r.next_action,
      followupDue: r.due_package_id
        ? { isScheduled: Boolean(r.is_scheduled), isStale: Boolean(r.is_stale) }
        : null,
    }));
    return { status, items };
  }
}
