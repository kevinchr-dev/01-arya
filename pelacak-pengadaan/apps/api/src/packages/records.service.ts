import { HttpStatus, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import type { z } from 'zod';
import {
  PERMISSIONS,
  type ActionResult,
  type correctionInput,
  type updateProjectInput,
} from '@pelacak/shared';
import type { SessionUser } from '../common/context.js';
import { AccessDeniedError, AppError } from '../common/errors.js';
import type { Tx } from '../db/database.js';
import { insertEvent } from '../db/events.js';
import {
  activeParty,
  activeUser,
  checkTime,
  conflict,
  dbNow,
  invalid,
  notFound,
  targetStage,
} from './state.js';

type Out<T extends z.ZodType> = z.output<T>;

/** Koreksi, penghapusan isi bukti, dan perubahan project. */
@Injectable()
export class RecordActions {
  /**
   * Koreksi tidak mengubah entri asli: ia menambah kejadian correction yang menunjuk ke entri itu.
   * event.correct_own hanya untuk entri yang dicatat sendiri; event.correct_any untuk semua.
   */
  async correct(
    trx: Tx,
    user: SessionUser,
    eventId: string,
    input: Out<typeof correctionInput>,
  ): Promise<ActionResult> {
    const target = await trx
      .selectFrom('project_events as e')
      .innerJoin('projects as j', 'j.id', 'e.project_id')
      .leftJoin('packages as p', 'p.id', 'e.package_id')
      .select([
        'e.id',
        'e.project_id',
        'e.package_id',
        'e.event_type',
        'e.recorded_by',
        'p.workflow_id',
        'p.deleted_at as package_deleted_at',
        'j.deleted_at as project_deleted_at',
      ])
      .where('e.id', '=', eventId)
      .executeTakeFirst();
    if (!target || target.project_deleted_at || target.package_deleted_at)
      throw notFound('Entri tidak ditemukan. Muat ulang halaman.');
    const canAny = user.permissions.has(PERMISSIONS.eventCorrectAny);
    if (!canAny && target.recorded_by !== user.userId)
      throw new AccessDeniedError(
        HttpStatus.FORBIDDEN,
        'Anda hanya boleh mengoreksi entri yang Anda catat sendiri.',
        'correct_other',
      );
    if (target.event_type === 'correction')
      throw invalid('action', 'Koreksi entri aslinya, bukan koreksinya.');
    if (target.package_id)
      await sql`SELECT pg_advisory_xact_lock(hashtextextended(${target.package_id}::text, 0))`.execute(trx);

    const isMove = target.event_type === 'transition';
    if (input.action === 'void') {
      if (target.event_type === 'created')
        throw invalid('action', 'Entri pembuatan paket tidak bisa dibatalkan.');
      const existing = await trx
        .selectFrom('project_events')
        .select('id')
        .where('corrects_event_id', '=', target.id)
        .where('correction_action', '=', 'void')
        .executeTakeFirst();
      if (existing) throw conflict('Entri ini sudah dibatalkan.');
    } else {
      if (!input.occurredAt && !input.stageId && !input.partyId && !input.text)
        throw invalid('text', 'Isi nilai yang benar: waktu, tahap, pemegang, atau teks.');
      if ((input.stageId || input.partyId) && !isMove)
        throw invalid('stageId', 'Tahap dan pemegang hanya bisa dikoreksi pada entri perpindahan.');
      if (input.stageId) await targetStage(trx, target.workflow_id!, input.stageId);
      if (input.partyId) await activeParty(trx, input.partyId);
      if (input.occurredAt) await checkTime(trx, input.occurredAt);
    }

    const event = await insertEvent(trx, {
      project_id: target.project_id,
      package_id: target.package_id,
      event_type: 'correction',
      corrects_event_id: target.id,
      correction_action: input.action,
      occurred_at: await dbNow(trx),
      corrected_occurred_at: input.action === 'amend' && input.occurredAt ? new Date(input.occurredAt) : null,
      stage_id: input.action === 'amend' ? (input.stageId ?? null) : null,
      party_id: input.action === 'amend' ? (input.partyId ?? null) : null,
      summary: input.explanation,
      new_data: input.action === 'amend' && input.text ? JSON.stringify({ text: input.text }) : null,
    });
    return { eventId: event.id, id: null };
  }

  /** Catatan file dan sidik jarinya tetap ada. File dihapus dari penyimpanan oleh pemanggil SETELAH COMMIT. */
  async redact(trx: Tx, attachmentId: string, reason: string): Promise<{ storageKey: string }> {
    const a = await trx
      .selectFrom('attachments')
      .leftJoin('attachment_redactions as r', 'r.attachment_id', 'attachments.id')
      .select(['attachments.id', 'attachments.storage_key', 'r.id as redactionId'])
      .where('attachments.id', '=', attachmentId)
      .executeTakeFirst();
    if (!a) throw notFound('File tidak ditemukan. Muat ulang halaman.');
    if (a.redactionId) throw conflict('Isi file ini sudah dihapus.');
    await trx
      .insertInto('attachment_redactions')
      .values({ attachment_id: a.id, reason } as never)
      .execute();
    return { storageKey: a.storage_key };
  }

  /**
   * Perubahan project tercatat sebagai kejadian change. Kalau prioritas berubah, setiap paket aktif mendapat
   * transition di tahap dan pemegang yang sama, supaya target SLA baru berlaku tanpa mengulang hitungan.
   */
  async updateProject(
    trx: Tx,
    projectId: string,
    input: Out<typeof updateProjectInput>,
  ): Promise<ActionResult> {
    const before = await trx
      .selectFrom('projects')
      .select([
        'id',
        'name',
        'description',
        'priority_id',
        'priority_reason',
        'due_date',
        'pic_id',
        'updated_at',
      ])
      .where('id', '=', projectId)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
    if (!before) throw notFound('Project tidak ditemukan. Mungkin sudah dihapus.');
    // Semua paket project dikunci dulu, berurutan, supaya tidak ada tindakan paket yang menyelip.
    const packages = await trx
      .selectFrom('packages')
      .select('id')
      .where('project_id', '=', projectId)
      .where('deleted_at', 'is', null)
      .orderBy('id')
      .execute();
    for (const p of packages)
      await sql`SELECT pg_advisory_xact_lock(hashtextextended(${p.id}::text, 0))`.execute(trx);
    await sql`SELECT pg_advisory_xact_lock(hashtextextended(${projectId}::text, 0))`.execute(trx);
    if (before.updated_at.toISOString() !== new Date(input.updatedAt).toISOString())
      throw conflict('Project ini baru saja diubah orang lain. Muat ulang halaman, lalu ulangi.');

    const next = {
      name: input.name ?? before.name,
      description: input.description !== undefined ? input.description : before.description,
      priority_id: input.priorityId ?? before.priority_id,
      priority_reason: input.priorityReason !== undefined ? input.priorityReason : before.priority_reason,
      due_date: input.dueDate !== undefined ? input.dueDate : before.due_date,
      pic_id: input.picId ?? before.pic_id,
    };
    const changed = (Object.keys(next) as (keyof typeof next)[]).filter((k) => next[k] !== before[k]);
    if (changed.length === 0) throw invalid('name', 'Tidak ada yang berubah.');

    const priorityChanged = next.priority_id !== before.priority_id;
    if (priorityChanged || changed.includes('priority_reason')) {
      const pr = await trx
        .selectFrom('priorities')
        .select(['code', 'requires_reason'])
        .where('id', '=', next.priority_id)
        .where('is_active', '=', true)
        .where('deleted_at', 'is', null)
        .executeTakeFirst();
      if (!pr) throw invalid('priorityId', 'Prioritas ini tidak tersedia. Pilih yang lain.');
      if (pr.requires_reason && !next.priority_reason)
        throw invalid('priorityReason', 'Prioritas ini wajib disertai alasan. Isi alasannya.');
    }
    if (changed.includes('pic_id')) await activeUser(trx, next.pic_id, 'picId');

    await trx.updateTable('projects').set(next).where('id', '=', projectId).execute();
    const pick = (o: typeof next) => Object.fromEntries(changed.map((k) => [k, o[k]]));
    const codes = await trx
      .selectFrom('priorities')
      .select(['id', 'code'])
      .where('id', 'in', [before.priority_id, next.priority_id])
      .execute();
    const code = (id: string) => codes.find((c) => c.id === id)?.code ?? '';
    const summary = priorityChanged
      ? `Prioritas diubah dari ${code(before.priority_id)} ke ${code(next.priority_id)}`
      : `Project diubah`;
    const event = await insertEvent(trx, {
      project_id: projectId,
      event_type: 'change',
      occurred_at: await dbNow(trx),
      summary,
      old_data: JSON.stringify(pick(before)),
      new_data: JSON.stringify(pick(next)),
    });

    if (priorityChanged) {
      const active = await trx
        .selectFrom('v_board')
        .select(['package_id', 'stage_id', 'party_id', 'is_paused'])
        .where('project_id', '=', projectId)
        .where('outcome', 'is', null)
        .execute();
      for (const p of active) {
        const last = await trx
          .selectFrom('v_transitions')
          .select('reason_id')
          .where('package_id', '=', p.package_id!)
          .orderBy('seq', 'desc')
          .limit(1)
          .executeTakeFirstOrThrow();
        await insertEvent(trx, {
          project_id: projectId,
          package_id: p.package_id!,
          event_type: 'transition',
          occurred_at: await dbNow(trx),
          summary,
          stage_id: p.stage_id!,
          party_id: p.party_id!,
          // Alasan tunda ikut, supaya paket yang ditunda tetap ditunda.
          reason_id: last.reason_id,
          source_event_id: event.id,
        });
      }
    }
    return { eventId: event.id, id: projectId };
  }

  /** Hapus = isi deleted_at. Database menolak kalau project sudah punya RF. */
  async deleteProject(trx: Tx, projectId: string): Promise<ActionResult> {
    const p = await trx
      .selectFrom('projects')
      .select('id')
      .where('id', '=', projectId)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
    if (!p) throw notFound('Project tidak ditemukan. Mungkin sudah dihapus.');
    const rf = await trx
      .selectFrom('requisitions as r')
      .innerJoin('packages as k', 'k.id', 'r.package_id')
      .select('r.id')
      .where('k.project_id', '=', projectId)
      .executeTakeFirst();
    if (rf)
      throw new AppError(
        HttpStatus.CONFLICT,
        'Project ini sudah punya RF, jadi tidak bisa dihapus. Batalkan paketnya.',
      );
    await trx
      .updateTable('projects')
      .set({ deleted_at: sql<Date>`now()`, deleted_by: sql<string>`app_user_id()` })
      .where('id', '=', projectId)
      .execute();
    return { eventId: null, id: projectId };
  }
}
