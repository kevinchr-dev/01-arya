import { Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import type { ReportPage, ReportPartyRow, ReportStageRow, reportQuery } from '@pelacak/shared';
import type { z } from 'zod';
import { notFound } from '../packages/state.js';
import type { Tx } from '../db/database.js';

export type ReportFilter = z.output<typeof reportQuery>;

/**
 * Laporan untuk rentang tanggal (zona waktu aplikasi, akhir inklusif), per alur kerja:
 * - Waktu per pihak dan per tahap: bagian setiap rentang pegang (v_segments) yang jatuh di dalam rentang,
 *   dihitung ulang dengan working_seconds pada potongannya. Waktu jeda tidak dihitung. Rentang yang masih
 *   berjalan dihitung sampai sekarang. Rata-rata = total dibagi jumlah paket yang dipegang di rentang itu.
 * - SLA: setiap tahap yang selesai di dalam rentang dan punya target. Jeda lalu lanjut di tahap dan pihak yang
 *   sama dihitung satu tahap (seperti board). Memenuhi = waktu kerja tanpa jeda <= target.
 * - Janji: janji yang tanggalnya di dalam rentang, tanpa follow up yang dibatalkan lewat koreksi.
 */
@Injectable()
export class ReportService {
  async report(trx: Tx, f: ReportFilter): Promise<ReportPage> {
    const workflows = await trx
      .selectFrom('workflows')
      .select(['id', 'name', 'is_active'])
      .where('deleted_at', 'is', null)
      .orderBy('is_active', 'desc')
      .orderBy('name')
      .execute();
    const workflowId = f.workflowId ?? workflows[0]?.id;
    if (!workflowId || !workflows.some((w) => w.id === workflowId))
      throw notFound('Alur kerja tidak ditemukan.');

    const range = sql`(SELECT (${f.from}::date::timestamp AT TIME ZONE app_timezone()) AS r0,
                              least((${f.to}::date + 1)::timestamp AT TIME ZONE app_timezone(), now()) AS r1)`;
    const clipped = sql`
      SELECT s.package_id, s.stage_id, s.party_id,
             working_seconds(greatest(s.started_at, rg.r0), least(coalesce(s.ended_at, now()), rg.r1)) AS secs
      FROM v_segments s
      JOIN packages p ON p.id = s.package_id AND p.deleted_at IS NULL AND p.workflow_id = ${workflowId}::uuid
      JOIN projects j ON j.id = p.project_id AND j.deleted_at IS NULL
      CROSS JOIN ${range} rg
      WHERE NOT s.is_paused AND s.started_at < rg.r1 AND coalesce(s.ended_at, now()) > rg.r0`;

    const parties = await sql<{
      party_id: string;
      party_name: string;
      is_internal: boolean;
      total: string;
      packages: number;
      commitments: number;
      missed: number;
    }>`
      WITH c AS (${clipped}),
      t AS (SELECT party_id, sum(secs)::bigint AS total, count(DISTINCT package_id)::int AS packages
            FROM c GROUP BY party_id),
      k AS (
        SELECT vc.party_id, count(*)::int AS commitments, count(*) FILTER (WHERE vc.status = 'missed')::int AS missed
        FROM v_commitments vc
        JOIN commitments cm ON cm.id = vc.id
        JOIN followups fu ON fu.id = cm.followup_id
        JOIN packages p ON p.id = vc.package_id AND p.deleted_at IS NULL AND p.workflow_id = ${workflowId}::uuid
        JOIN projects j ON j.id = p.project_id AND j.deleted_at IS NULL
        WHERE vc.promised_for BETWEEN ${f.from}::date AND ${f.to}::date
          AND NOT EXISTS (SELECT 1 FROM project_events x WHERE x.corrects_event_id = fu.event_id
                          AND x.correction_action = 'void')
        GROUP BY vc.party_id)
      SELECT pa.id AS party_id, pa.name AS party_name, pa.is_internal,
             coalesce(t.total, 0) AS total, coalesce(t.packages, 0) AS packages,
             coalesce(k.commitments, 0) AS commitments, coalesce(k.missed, 0) AS missed
      FROM parties pa LEFT JOIN t ON t.party_id = pa.id LEFT JOIN k ON k.party_id = pa.id
      WHERE t.party_id IS NOT NULL OR k.party_id IS NOT NULL OR (pa.is_active AND pa.deleted_at IS NULL)
      ORDER BY pa.position, pa.name`.execute(trx);

    const stages = await sql<{
      stage_id: string;
      stage_name: string;
      position: number;
      total: string;
      packages: number;
      sla_counted: number;
      sla_met: number;
    }>`
      WITH c AS (${clipped}),
      t AS (SELECT stage_id, sum(secs)::bigint AS total, count(DISTINCT package_id)::int AS packages
            FROM c GROUP BY stage_id),
      seg AS (
        SELECT s.*, CASE WHEN (s.stage_id, s.party_id) IS DISTINCT FROM
                    (lag(s.stage_id) OVER w, lag(s.party_id) OVER w) THEN 1 ELSE 0 END AS is_new
        FROM v_segments s
        JOIN packages p ON p.id = s.package_id AND p.deleted_at IS NULL AND p.workflow_id = ${workflowId}::uuid
        JOIN projects j ON j.id = p.project_id AND j.deleted_at IS NULL
        WINDOW w AS (PARTITION BY s.package_id ORDER BY s.seq)),
      runs AS (SELECT seg.*, sum(is_new) OVER (PARTITION BY package_id ORDER BY seq) AS run_no FROM seg),
      done AS (
        SELECT package_id, run_no, (array_agg(stage_id ORDER BY seq))[1] AS stage_id,
               (array_agg(sla_target_days ORDER BY seq))[1] AS target_days,
               sum(CASE WHEN is_paused THEN 0 ELSE work_seconds END)::bigint AS used,
               bool_and(ended_at IS NOT NULL) AS finished, max(ended_at) AS ended_at
        FROM runs GROUP BY package_id, run_no),
      sla AS (
        SELECT d.stage_id, count(*)::int AS counted,
               count(*) FILTER (WHERE d.used <= d.target_days * 86400::bigint)::int AS met
        FROM done d CROSS JOIN ${range} rg
        WHERE d.finished AND d.target_days IS NOT NULL AND d.ended_at >= rg.r0 AND d.ended_at < rg.r1
        GROUP BY d.stage_id)
      SELECT st.id AS stage_id, st.name AS stage_name, st.position,
             coalesce(t.total, 0) AS total, coalesce(t.packages, 0) AS packages,
             coalesce(sla.counted, 0) AS sla_counted, coalesce(sla.met, 0) AS sla_met
      FROM stages st LEFT JOIN t ON t.stage_id = st.id LEFT JOIN sla ON sla.stage_id = st.id
      WHERE st.workflow_id = ${workflowId}::uuid
        AND (t.stage_id IS NOT NULL OR sla.stage_id IS NOT NULL OR (st.is_active AND st.deleted_at IS NULL))
      ORDER BY st.position, st.name`.execute(trx);

    const total = await sql<{ n: number }>`
      WITH c AS (${clipped}) SELECT count(DISTINCT package_id)::int AS n FROM c`.execute(trx);

    const partyRows: ReportPartyRow[] = parties.rows.map((r) => {
      const totalSeconds = Number(r.total);
      return {
        partyId: r.party_id,
        partyName: r.party_name,
        isInternal: r.is_internal,
        totalSeconds,
        packages: r.packages,
        averageSeconds: r.packages ? Math.floor(totalSeconds / r.packages) : 0,
        commitments: r.commitments,
        missedCommitments: r.missed,
      };
    });
    const stageRows: ReportStageRow[] = stages.rows.map((r) => {
      const totalSeconds = Number(r.total);
      return {
        stageId: r.stage_id,
        stageName: r.stage_name,
        position: r.position,
        totalSeconds,
        packages: r.packages,
        averageSeconds: r.packages ? Math.floor(totalSeconds / r.packages) : 0,
        slaCounted: r.sla_counted,
        slaMet: r.sla_met,
      };
    });
    return {
      from: f.from,
      to: f.to,
      workflowId,
      workflows: workflows.map((w) => ({ id: w.id, name: w.name })),
      parties: partyRows,
      stages: stageRows,
      sla: {
        counted: stageRows.reduce((n, s) => n + s.slaCounted, 0),
        met: stageRows.reduce((n, s) => n + s.slaMet, 0),
      },
      packages: total.rows[0]!.n,
    };
  }
}
