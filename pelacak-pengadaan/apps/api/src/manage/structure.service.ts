// SLA, prioritas, alur kerja, dan kalender kerja (gambar 10 sampai 13).
import { HttpStatus, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import type { z } from 'zod';
import type {
  calendarSave,
  CalendarPage,
  prioritySave,
  PriorityRow,
  slaSave,
  SlaPage,
  SlaRow,
  stageSave,
  StagePage,
} from '@pelacak/shared';
import { AppError } from '../common/errors.js';
import type { Tx } from '../db/database.js';
import {
  applyRow,
  count,
  invalid,
  lockVersioned,
  referenced,
  rejectDuplicates,
  USED_MESSAGE,
  type RowOutcome,
} from './rows.js';

const notFound = (what: string) =>
  new AppError(HttpStatus.NOT_FOUND, `${what} tidak ditemukan. Muat ulang halaman.`);

@Injectable()
export class StructureService {
  // ---------------------------------------------------------------- prioritas

  async priorities(trx: Tx): Promise<PriorityRow[]> {
    const r = await sql<PriorityRow>`
      SELECT p.id, p.updated_at::text AS version, p.deleted_at IS NOT NULL AS deleted, p.code, p.name, p.level,
             p.guide_question AS "guideQuestion", p.guide_example AS "guideExample",
             p.requires_reason AS "requiresReason", p.is_active AS "isActive",
             (SELECT count(*)::int FROM v_board b JOIN projects pr ON pr.id = b.project_id
               WHERE b.outcome IS NULL AND pr.priority_id = p.id) AS "activeUse",
             EXISTS (SELECT 1 FROM projects pr WHERE pr.priority_id = p.id) AS "everUsed"
      FROM priorities p
      ORDER BY p.deleted_at IS NOT NULL, p.level`.execute(trx);
    return r.rows;
  }

  async savePriorities(trx: Tx, input: z.output<typeof prioritySave>): Promise<number> {
    rejectDuplicates(
      input.rows,
      (r) => r.code,
      (i) => `rows.${i}.code`,
      'Kode ini dipakai dua kali.',
    );
    const out: { outcome: RowOutcome }[] = [];
    for (const [i, row] of input.rows.entries()) {
      out.push(
        await applyRow(
          trx,
          {
            table: 'priorities',
            columns: {
              code: 'code',
              name: 'name',
              guideQuestion: 'guide_question',
              guideExample: 'guide_example',
              requiresReason: 'requires_reason',
              isActive: 'is_active',
            },
            // Tingkat baru = paling tidak mendesak. Urutan prioritas lama tidak berubah.
            insertExtra: async (t) => {
              const r = await sql<{ level: number }>`
                SELECT coalesce(max(level), 0) + 1 AS level FROM priorities WHERE deleted_at IS NULL`.execute(
                t,
              );
              return { level: r.rows[0]!.level };
            },
            blockDelete: async (t, id) =>
              (await referenced(t, [
                sql`SELECT 1 FROM projects WHERE priority_id = ${id}`,
                sql`SELECT 1 FROM sla_policies WHERE priority_id = ${id} AND deleted_at IS NULL`,
              ]))
                ? USED_MESSAGE
                : null,
          },
          { ...row, code: row.code.toUpperCase() },
          `rows.${i}`,
        ),
      );
    }
    return count(out);
  }

  // ---------------------------------------------------------------- alur kerja dan tahap

  async stages(trx: Tx, workflowId: string | undefined): Promise<StagePage> {
    const workflows = await this.workflows(trx);
    const wf = workflows.find((w) => w.id === workflowId) ?? workflows[0];
    if (!wf) throw notFound('Alur kerja');
    const r = await sql<StagePage['rows'][number]>`
      SELECT s.id, s.updated_at::text AS version, s.deleted_at IS NOT NULL AS deleted, s.name, s.position,
             s.default_party_id AS "defaultPartyId", s.evidence_required AS "evidenceRequired",
             s.requires_document AS "requiresDocument", s.is_active AS "isActive",
             (SELECT count(*)::int FROM v_board b WHERE b.outcome IS NULL AND b.stage_id = s.id) AS "activeUse",
             EXISTS (SELECT 1 FROM project_events e WHERE e.stage_id = s.id) AS "everUsed"
      FROM stages s WHERE s.workflow_id = ${wf.id}
      ORDER BY s.deleted_at IS NOT NULL, s.position, s.name`.execute(trx);
    return { workflowId: wf.id, workflowName: wf.name, workflows, rows: r.rows };
  }

  async saveStages(trx: Tx, input: z.output<typeof stageSave>): Promise<number> {
    const wf = await trx
      .selectFrom('workflows')
      .select('id')
      .where('id', '=', input.workflowId)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
    if (!wf) throw notFound('Alur kerja');
    rejectDuplicates(
      input.rows,
      (r) => r.name,
      (i) => `rows.${i}.name`,
      'Nama tahap ini dipakai dua kali.',
    );
    rejectDuplicates(
      input.rows,
      (r) => String(r.position),
      (i) => `rows.${i}.position`,
      'Nomor urut ini dipakai dua kali.',
    );
    const out: { outcome: RowOutcome }[] = [];
    for (const [i, row] of input.rows.entries()) {
      if (!row.deleted && row.isActive) {
        const party = await trx
          .selectFrom('parties')
          .select('id')
          .where('id', '=', row.defaultPartyId)
          .where('is_active', '=', true)
          .where('deleted_at', 'is', null)
          .executeTakeFirst();
        if (!party) throw invalid(`rows.${i}.defaultPartyId`, 'Pemegang ini tidak aktif. Pilih yang lain.');
      }
      if (row.id) {
        const owner = await trx
          .selectFrom('stages')
          .select('workflow_id')
          .where('id', '=', row.id)
          .executeTakeFirst();
        if (owner?.workflow_id !== wf.id) throw notFound('Tahap');
      }
      out.push(
        await applyRow(
          trx,
          {
            table: 'stages',
            columns: {
              name: 'name',
              position: 'position',
              defaultPartyId: 'default_party_id',
              evidenceRequired: 'evidence_required',
              requiresDocument: 'requires_document',
              isActive: 'is_active',
            },
            insertExtra: async () => ({ workflow_id: wf.id }),
            blockDelete: async (t, id) =>
              (await referenced(t, [sql`SELECT 1 FROM project_events WHERE stage_id = ${id}`]))
                ? USED_MESSAGE
                : null,
          },
          row,
          `rows.${i}`,
        ),
      );
    }
    // Tahap yang tidak ikut dikirim juga dihitung: nomor urut tetap harus unik di satu alur kerja.
    const dup = await sql<{ position: number }>`
      SELECT position FROM stages WHERE workflow_id = ${wf.id} AND deleted_at IS NULL
      GROUP BY position HAVING count(*) > 1 LIMIT 1`.execute(trx);
    if (dup.rows[0]) {
      const i = input.rows.findIndex((r) => r.position === dup.rows[0]!.position && !r.deleted);
      throw invalid(`rows.${Math.max(i, 0)}.position`, 'Nomor urut ini sudah dipakai tahap lain.');
    }
    return count(out);
  }

  private async workflows(trx: Tx) {
    return trx
      .selectFrom('workflows')
      .select(['id', 'name'])
      .where('deleted_at', 'is', null)
      .orderBy('is_active', 'desc')
      .orderBy('name')
      .execute();
  }

  // ---------------------------------------------------------------- SLA

  async sla(trx: Tx, workflowId: string | undefined): Promise<SlaPage> {
    const workflows = await this.workflows(trx);
    const wf = workflows.find((w) => w.id === workflowId) ?? workflows[0];
    if (!wf) throw notFound('Alur kerja');
    const priorities = await trx
      .selectFrom('priorities')
      .select(['id', 'code', 'name'])
      .where('is_active', '=', true)
      .where('deleted_at', 'is', null)
      .orderBy('level')
      .execute();
    const stages = await trx
      .selectFrom('stages as s')
      .innerJoin('parties as p', 'p.id', 's.default_party_id')
      .select(['s.id', 's.name', 's.position', 's.is_active', 's.default_party_id', 'p.name as party_name'])
      .where('s.workflow_id', '=', wf.id)
      .where('s.deleted_at', 'is', null)
      .orderBy('s.position')
      .execute();
    const policies = await sql<{
      id: string;
      version: string;
      stage_id: string;
      party_id: string;
      party_name: string;
      priority_id: string;
      target_days: number;
      warning_pct: number;
      is_active: boolean;
    }>`
      SELECT sp.id, sp.updated_at::text AS version, sp.stage_id, sp.party_id, p.name AS party_name, sp.priority_id,
             sp.target_days, sp.warning_pct, sp.is_active
      FROM sla_policies sp JOIN stages s ON s.id = sp.stage_id JOIN parties p ON p.id = sp.party_id
      WHERE s.workflow_id = ${wf.id} AND sp.deleted_at IS NULL AND s.deleted_at IS NULL
      ORDER BY sp.id`.execute(trx);

    const rows = new Map<string, SlaRow>();
    const key = (s: string, p: string) => `${s}|${p}`;
    for (const s of stages) {
      rows.set(key(s.id, s.default_party_id), {
        stageId: s.id,
        stageName: s.name,
        stagePosition: s.position,
        stageActive: s.is_active,
        partyId: s.default_party_id,
        partyName: s.party_name,
        isDefault: true,
        warningPct: 80,
        isActive: true,
        cells: {},
      });
    }
    const seen = new Set<string>();
    for (const p of policies.rows) {
      const k = key(p.stage_id, p.party_id);
      let row = rows.get(k);
      if (!row) {
        const s = stages.find((x) => x.id === p.stage_id)!;
        row = {
          stageId: s.id,
          stageName: s.name,
          stagePosition: s.position,
          stageActive: s.is_active,
          partyId: p.party_id,
          partyName: p.party_name,
          isDefault: false,
          warningPct: p.warning_pct,
          isActive: p.is_active,
          cells: {},
        };
        rows.set(k, row);
      }
      // Satu baris = satu pasangan tahap dan pemegang: angka peringatan dan status mengikuti target pertamanya.
      if (!seen.has(k)) {
        row.warningPct = p.warning_pct;
        row.isActive = p.is_active;
        seen.add(k);
      }
      row.cells[p.priority_id] = { id: p.id, version: p.version, targetDays: p.target_days };
    }
    const list = [...rows.values()].sort(
      (a, b) =>
        a.stagePosition - b.stagePosition ||
        Number(b.isDefault) - Number(a.isDefault) ||
        a.partyName.localeCompare(b.partyName),
    );
    let gaps = 0;
    for (const r of list) {
      if (!r.isDefault || !r.stageActive) continue;
      for (const pr of priorities) if (!r.cells[pr.id] || !r.isActive) gaps++;
    }
    return { workflowId: wf.id, workflows, priorities, rows: list, gaps };
  }

  async saveSla(trx: Tx, input: z.output<typeof slaSave>): Promise<number> {
    let changed = 0;
    for (const [i, row] of input.rows.entries()) {
      const stage = await trx
        .selectFrom('stages')
        .select('id')
        .where('id', '=', row.stageId)
        .where('workflow_id', '=', input.workflowId)
        .where('deleted_at', 'is', null)
        .executeTakeFirst();
      if (!stage) throw notFound('Tahap');
      const party = await trx
        .selectFrom('parties')
        .select('id')
        .where('id', '=', row.partyId)
        .where('deleted_at', 'is', null)
        .executeTakeFirst();
      if (!party) throw invalid(`rows.${i}.partyId`, 'Pemegang ini tidak ada. Pilih yang lain.');

      for (const [j, cell] of row.cells.entries()) {
        const field = `rows.${i}.cells.${j}`;
        if (cell.id) {
          const cur = await lockVersioned(
            trx,
            'sla_policies',
            cell.id,
            cell.version,
            ['target_days', 'warning_pct', 'is_active', 'stage_id', 'party_id', 'priority_id'],
            field,
          );
          if (
            cur.stage_id !== row.stageId ||
            cur.party_id !== row.partyId ||
            cur.priority_id !== cell.priorityId
          )
            throw invalid(field, 'Target ini bukan milik baris ini. Muat ulang halaman.');
          if (cur.deleted_at !== null) continue;
          if (cell.targetDays === null) {
            await trx
              .updateTable('sla_policies')
              .set({ deleted_at: sql`now()` })
              .where('id', '=', cell.id)
              .execute();
            changed++;
          } else if (
            cur.target_days !== cell.targetDays ||
            cur.warning_pct !== row.warningPct ||
            cur.is_active !== row.isActive
          ) {
            // Hanya tahap yang dimulai setelah ini yang memakai angka baru: target disalin saat tahap dimulai.
            await trx
              .updateTable('sla_policies')
              .set({ target_days: cell.targetDays, warning_pct: row.warningPct, is_active: row.isActive })
              .where('id', '=', cell.id)
              .execute();
            changed++;
          }
        } else if (cell.targetDays !== null) {
          const pr = await trx
            .selectFrom('priorities')
            .select('id')
            .where('id', '=', cell.priorityId)
            .where('deleted_at', 'is', null)
            .executeTakeFirst();
          if (!pr) throw invalid(field, 'Prioritas ini tidak ada. Muat ulang halaman.');
          await trx
            .insertInto('sla_policies')
            .values({
              stage_id: row.stageId,
              party_id: row.partyId,
              priority_id: cell.priorityId,
              target_days: cell.targetDays,
              warning_pct: row.warningPct,
              is_active: row.isActive,
            })
            .execute();
          changed++;
        }
      }
    }
    return changed;
  }

  // ---------------------------------------------------------------- kalender

  async calendar(trx: Tx): Promise<CalendarPage> {
    // Hari libur setahun ke belakang dan semua yang akan datang, termasuk yang dihapus (untuk dipulihkan).
    const holidays = await sql<CalendarPage['holidays'][number]>`
      SELECT id, updated_at::text AS version, deleted_at IS NOT NULL AS deleted, day::text AS day, name, kind
      FROM holidays WHERE day >= current_date - 366
      ORDER BY day, deleted_at NULLS FIRST`.execute(trx);
    const workDays = await sql<CalendarPage['workDays'][number]>`
      SELECT id, updated_at::text AS version, iso_day AS "isoDay", is_working AS "isWorking"
      FROM work_days WHERE deleted_at IS NULL ORDER BY iso_day`.execute(trx);
    return { holidays: holidays.rows, workDays: workDays.rows };
  }

  async saveCalendar(trx: Tx, input: z.output<typeof calendarSave>): Promise<number> {
    rejectDuplicates(
      input.holidays,
      (r) => r.day,
      (i) => `holidays.${i}.day`,
      'Tanggal ini dipakai dua kali.',
    );
    const out: { outcome: RowOutcome }[] = [];
    for (const [i, row] of input.holidays.entries()) {
      out.push(
        await applyRow(
          trx,
          { table: 'holidays', columns: { day: 'day', name: 'name', kind: 'kind' } },
          row,
          `holidays.${i}`,
        ),
      );
    }
    for (const [i, d] of input.workDays.entries()) {
      const cur = await lockVersioned(
        trx,
        'work_days',
        d.id,
        d.version,
        ['is_working', 'iso_day'],
        `workDays.${i}`,
      );
      if (cur.iso_day !== d.isoDay)
        throw invalid(`workDays.${i}`, 'Hari ini tidak cocok. Muat ulang halaman.');
      if (cur.is_working !== d.isWorking) {
        await trx.updateTable('work_days').set({ is_working: d.isWorking }).where('id', '=', d.id).execute();
        out.push({ outcome: 'updated' });
      }
    }
    const working = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM work_days WHERE deleted_at IS NULL AND is_working`.execute(trx);
    if ((working.rows[0]?.n ?? 0) === 0)
      throw invalid('workDays', 'Harus ada minimal satu hari kerja dalam seminggu.');
    return count(out);
  }
}
