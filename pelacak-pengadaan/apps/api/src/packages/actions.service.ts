import { HttpStatus, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import type { z } from 'zod';
import type {
  ActionResult,
  cancelDocumentInput,
  closeInput,
  commitmentResultInput,
  followupInput,
  handoverInput,
  inviteVendorInput,
  purchaseOrderInput,
  requisitionInput,
  transitionInput,
  updatePackageVendorInput,
} from '@pelacak/shared';
import { AppError } from '../common/errors.js';
import type { Tx } from '../db/database.js';
import { insertEvent } from '../db/events.js';
import type { UploadedFile } from '../files/multipart.js';
import {
  activeParty,
  activeReason,
  activeUser,
  checkDocuments,
  checkTime,
  conflict,
  evidenceRequired,
  insertAttachments,
  invalid,
  lockPackage,
  money,
  needsEvidence,
  notFound,
  targetStage,
} from './state.js';

type Out<T extends z.ZodType> = z.output<T>;

const clip = (s: string, n = 300) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Tindakan yang mengubah paket. Setiap metode dipanggil di dalam SATU transaksi (lihat ActionRunner), jadi
 * semua yang ditulisnya tersimpan bersama atau tidak sama sekali.
 */
@Injectable()
export class PackageActions {
  // ---------------------------------------------------------------- follow up

  /** Urutan: kejadian followup, followups, commitments, attachments, lalu transition kalau bola berpindah. */
  async followup(
    trx: Tx,
    packageId: string,
    input: Out<typeof followupInput>,
    files: UploadedFile[],
  ): Promise<ActionResult> {
    const state = await lockPackage(trx, packageId);
    const at = await checkTime(trx, input.occurredAt);

    // RF yang dibahas: wajib dipilih kalau RF aktif lebih dari satu, otomatis kalau hanya satu.
    const rfs = await trx
      .selectFrom('requisitions')
      .select(['id', 'number'])
      .where('package_id', '=', packageId)
      .where('cancelled_at', 'is', null)
      .execute();
    let requisitionId: string | null = null;
    if (rfs.length === 1) requisitionId = rfs[0]!.id;
    else if (rfs.length > 1) {
      if (!input.requisitionId) throw invalid('requisitionId', 'Pilih RF yang dibahas, atau Semua RF.');
      if (input.requisitionId !== 'all') {
        if (!rfs.some((r) => r.id === input.requisitionId))
          throw invalid('requisitionId', 'RF ini tidak aktif di paket ini. Pilih yang lain.');
        requisitionId = input.requisitionId;
      }
    }

    const channel = await trx
      .selectFrom('channels')
      .select(['id', 'name'])
      .where('id', '=', input.channelId)
      .where('is_active', '=', true)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
    if (!channel) throw invalid('channelId', 'Kanal ini tidak tersedia. Pilih yang lain.');
    await activeUser(trx, input.nextActionBy, 'nextActionBy');

    if (files.length === 0 && !input.noEvidence && (await evidenceRequired(trx)))
      throw invalid('files', 'Lampirkan bukti, atau nyalakan Tidak ada bukti dan tulis alasannya.');
    if (input.promise && input.response !== 'promised')
      throw invalid('response', 'Janji hanya diisi kalau responsnya Dijanjikan.');

    let move: {
      stage: Awaited<ReturnType<typeof targetStage>>;
      party: Awaited<ReturnType<typeof activeParty>>;
    } | null = null;
    if (input.move) {
      const stage = await targetStage(trx, state.workflowId, input.move.stageId);
      const party = await activeParty(trx, input.move.partyId, 'move.partyId');
      if (stage.id === state.stageId && party.id === state.partyId && !state.isPaused)
        throw invalid('move.partyId', 'Pemegang dan tahap sama dengan sekarang. Matikan Bola berpindah.');
      if (stage.position < state.stagePosition)
        throw invalid(
          'move.stageId',
          'Follow up hanya bisa memindahkan bola ke tahap yang sama atau sesudahnya. Untuk mundur tahap, pakai Pindah tahap dan pilih alasannya.',
        );
      await checkDocuments(trx, packageId, stage, 'move.stageId');
      await checkTime(trx, input.occurredAt, { notBefore: state.lastStartedAt });
      move = { stage, party };
    }

    // Kontak: dari daftar, atau dibuat di tempat untuk pihak yang sedang memegang bola.
    let contact: { id: string; name: string };
    if (input.contactId) {
      const c = await trx
        .selectFrom('contacts')
        .select(['id', 'name'])
        .where('id', '=', input.contactId)
        .where('is_active', '=', true)
        .where('deleted_at', 'is', null)
        .executeTakeFirst();
      if (!c) throw invalid('contactId', 'Kontak ini tidak aktif. Pilih yang lain.');
      contact = c;
    } else {
      contact = await trx
        .insertInto('contacts')
        .values({ party_id: state.partyId, name: input.newContact!.name, phone: input.newContact!.phone })
        .returning(['id', 'name'])
        .executeTakeFirstOrThrow();
    }

    const event = await insertEvent(trx, {
      project_id: state.projectId,
      package_id: packageId,
      requisition_id: requisitionId,
      event_type: 'followup',
      occurred_at: at,
      summary: clip(
        `Follow up ke ${contact.name} (${state.partyName}) lewat ${channel.name}: ${input.question}`,
      ),
    });
    const followup = await trx
      .insertInto('followups')
      .values({
        event_id: event.id,
        package_id: packageId,
        party_id: state.partyId,
        contact_id: contact.id,
        contact_name: contact.name,
        channel_id: channel.id,
        question: input.question,
        response: input.response,
        answer: input.answer,
        next_action: input.nextAction,
        next_action_by: input.nextActionBy,
        next_followup_on: input.nextFollowupOn,
        no_evidence_reason: input.noEvidence?.reason ?? null,
        witness: input.noEvidence?.witness ?? null,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    if (input.response === 'promised') {
      await trx
        .insertInto('commitments')
        .values({
          followup_id: followup.id,
          what: input.promise!.what,
          promised_for: input.promise!.promisedFor,
        })
        .execute();
    }
    await insertAttachments(trx, event.id, files);
    if (move) {
      await insertEvent(trx, {
        project_id: state.projectId,
        package_id: packageId,
        event_type: 'transition',
        occurred_at: at,
        summary: `Bola pindah ke ${move.party.name}, tahap ${move.stage.name}`,
        stage_id: move.stage.id,
        party_id: move.party.id,
        source_event_id: event.id,
      });
    }
    return { eventId: event.id, id: followup.id };
  }

  // ---------------------------------------------------------------- pindah tahap, tunda, lanjutkan

  async transition(
    trx: Tx,
    packageId: string,
    input: Out<typeof transitionInput>,
    files: UploadedFile[],
  ): Promise<ActionResult> {
    const state = await lockPackage(trx, packageId);
    const at = await checkTime(trx, input.occurredAt, { notBefore: state.lastStartedAt });
    let values: { stage_id: string; party_id: string; reason_id: string | null; summary: string };

    if (input.kind === 'hold') {
      if (state.reasonKind === 'hold')
        throw conflict('Paket ini sudah ditunda. Lanjutkan dulu sebelum menunda lagi.');
      const reason = await activeReason(trx, input.reasonId, 'hold');
      values = {
        stage_id: state.stageId,
        party_id: state.partyId,
        reason_id: reason.id,
        summary: input.note ?? `Ditunda: ${reason.name}`,
      };
    } else if (input.kind === 'resume') {
      if (state.reasonKind !== 'hold') throw conflict('Paket ini tidak sedang ditunda.');
      values = {
        stage_id: state.stageId,
        party_id: state.partyId,
        reason_id: null,
        summary: input.note ?? 'Dilanjutkan',
      };
    } else {
      const stage = await targetStage(trx, state.workflowId, input.stageId);
      const party = await activeParty(trx, input.partyId);
      if (stage.id === state.stageId && party.id === state.partyId)
        throw invalid('stageId', 'Tahap dan pemegang sama dengan sekarang. Pilih yang lain.');
      let reasonId: string | null = null;
      let reasonText = '';
      if (stage.position < state.stagePosition) {
        if (!input.reasonId)
          throw invalid('reasonId', 'Mundur tahap wajib disertai alasan. Pilih alasannya.');
        const reason = await activeReason(trx, input.reasonId, 'return');
        reasonId = reason.id;
        reasonText = ` (${reason.name})`;
      } else if (input.reasonId) {
        throw invalid('reasonId', 'Alasan hanya diisi kalau mundur tahap.');
      }
      await checkDocuments(trx, packageId, stage);
      if (
        files.length === 0 &&
        (await needsEvidence(
          trx,
          { partyId: state.partyId, isInternal: state.partyIsInternal },
          { partyId: party.id, isInternal: party.is_internal },
          stage,
        ))
      )
        throw invalid('files', 'Perpindahan bola ke atau dari pihak luar wajib punya bukti. Lampirkan file.');
      values = {
        stage_id: stage.id,
        party_id: party.id,
        reason_id: reasonId,
        summary: input.note ?? `Pindah ke ${stage.name}, ${party.name}${reasonText}`,
      };
    }

    const event = await insertEvent(trx, {
      project_id: state.projectId,
      package_id: packageId,
      event_type: 'transition',
      occurred_at: at,
      ...values,
    });
    await insertAttachments(trx, event.id, files);
    return { eventId: event.id, id: null };
  }

  // ---------------------------------------------------------------- selesai dan batal

  async close(
    trx: Tx,
    packageId: string,
    input: Out<typeof closeInput>,
    files: UploadedFile[],
  ): Promise<ActionResult> {
    const state = await lockPackage(trx, packageId);
    const at = await checkTime(trx, input.occurredAt, { notBefore: state.lastStartedAt });
    let reasonId: string | null = null;
    let summary: string;
    if (input.outcome === 'completed') {
      await checkDocuments(trx, packageId, { name: 'Selesai', requires_document: 'handover' }, 'outcome');
      summary = input.note ?? 'Paket selesai';
    } else {
      const reason = await activeReason(trx, input.reasonId, 'cancel');
      reasonId = reason.id;
      summary = input.note ?? `Paket dibatalkan: ${reason.name}`;
    }
    const event = await insertEvent(trx, {
      project_id: state.projectId,
      package_id: packageId,
      event_type: 'closed',
      outcome: input.outcome,
      occurred_at: at,
      summary,
      // Tahap dan pemegang terakhir ikut dicatat supaya paket yang ditutup masih menunjukkan posisinya.
      stage_id: state.stageId,
      party_id: state.partyId,
      reason_id: reasonId,
    });
    await insertAttachments(trx, event.id, files);
    return { eventId: event.id, id: null };
  }

  // ---------------------------------------------------------------- RF, PO/SPK, BAST

  async requisition(trx: Tx, packageId: string, input: Out<typeof requisitionInput>, files: UploadedFile[]) {
    const state = await lockPackage(trx, packageId);
    const at = await checkTime(trx, input.occurredAt);
    const rf = await trx
      .insertInto('requisitions')
      .values({
        package_id: packageId,
        number: input.number,
        submitted_on: input.submittedOn,
        amount: money(input.amount),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return this.documentEvent(trx, state, rf.id, at, `RF ${input.number} diisi`, files, rf.id);
  }

  async purchaseOrder(
    trx: Tx,
    packageId: string,
    input: Out<typeof purchaseOrderInput>,
    files: UploadedFile[],
  ) {
    const state = await lockPackage(trx, packageId);
    const at = await checkTime(trx, input.occurredAt);
    const rf = await activeRequisition(trx, packageId, input.requisitionId);
    const vendor = await trx
      .selectFrom('vendors')
      .select(['id', 'name'])
      .where('id', '=', input.vendorId)
      .where('is_active', '=', true)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
    if (!vendor) throw invalid('vendorId', 'Vendor ini tidak aktif. Pilih yang lain.');
    const po = await trx
      .insertInto('purchase_orders')
      .values({
        requisition_id: rf.id,
        vendor_id: vendor.id,
        kind: input.kind,
        number: input.number,
        issued_on: input.issuedOn,
        amount: money(input.amount),
        delivery_due: input.deliveryDue,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return this.documentEvent(
      trx,
      state,
      rf.id,
      at,
      `${input.kind} ${input.number} terbit untuk ${rf.number}, ${vendor.name}`,
      files,
      po.id,
    );
  }

  async handover(trx: Tx, packageId: string, input: Out<typeof handoverInput>, files: UploadedFile[]) {
    const state = await lockPackage(trx, packageId);
    const at = await checkTime(trx, input.occurredAt);
    const po = await trx
      .selectFrom('purchase_orders as o')
      .innerJoin('requisitions as r', 'r.id', 'o.requisition_id')
      .select(['o.id', 'o.kind', 'o.number', 'r.id as requisitionId', 'r.number as rfNumber'])
      .where('o.id', '=', input.purchaseOrderId)
      .where('r.package_id', '=', packageId)
      .where('o.cancelled_at', 'is', null)
      .where('r.cancelled_at', 'is', null)
      .executeTakeFirst();
    if (!po) throw invalid('purchaseOrderId', 'PO/SPK ini tidak aktif di paket ini. Muat ulang halaman.');
    const bast = await trx
      .insertInto('handovers')
      .values({ purchase_order_id: po.id, number: input.number, signed_on: input.signedOn })
      .returning('id')
      .executeTakeFirstOrThrow();
    return this.documentEvent(
      trx,
      state,
      po.requisitionId,
      at,
      `BAST ${input.number} untuk ${po.kind} ${po.number}`,
      files,
      bast.id,
    );
  }

  /** Dokumen resmi tidak dihapus: dibatalkan dengan alasan, lalu nomor pengganti boleh diisi. */
  async cancelDocument(
    trx: Tx,
    packageId: string,
    input: Out<typeof cancelDocumentInput>,
    files: UploadedFile[],
  ) {
    const state = await lockPackage(trx, packageId);
    const at = await checkTime(trx, input.occurredAt);
    const now = sql<Date>`now()`;
    let requisitionId: string;
    let label: string;
    if (input.kind === 'requisition') {
      const rf = await activeRequisition(trx, packageId, input.id, 'id');
      const po = await trx
        .selectFrom('purchase_orders')
        .select('number')
        .where('requisition_id', '=', rf.id)
        .where('cancelled_at', 'is', null)
        .executeTakeFirst();
      if (po) throw invalid('id', `RF ini masih punya PO/SPK ${po.number}. Batalkan PO/SPK-nya dulu.`);
      await trx
        .updateTable('requisitions')
        .set({ cancelled_at: now, cancel_reason: input.reason })
        .where('id', '=', rf.id)
        .execute();
      requisitionId = rf.id;
      label = `RF ${rf.number}`;
    } else if (input.kind === 'purchase_order') {
      const po = await trx
        .selectFrom('purchase_orders as o')
        .innerJoin('requisitions as r', 'r.id', 'o.requisition_id')
        .select(['o.id', 'o.kind', 'o.number', 'r.id as requisitionId'])
        .where('o.id', '=', input.id)
        .where('r.package_id', '=', packageId)
        .where('o.cancelled_at', 'is', null)
        .executeTakeFirst();
      if (!po) throw invalid('id', 'PO/SPK ini tidak aktif di paket ini. Muat ulang halaman.');
      const bast = await trx
        .selectFrom('handovers')
        .select('number')
        .where('purchase_order_id', '=', po.id)
        .where('cancelled_at', 'is', null)
        .executeTakeFirst();
      if (bast)
        throw invalid('id', `${po.kind} ini masih punya BAST ${bast.number}. Batalkan BAST-nya dulu.`);
      await trx
        .updateTable('purchase_orders')
        .set({ cancelled_at: now, cancel_reason: input.reason })
        .where('id', '=', po.id)
        .execute();
      requisitionId = po.requisitionId;
      label = `${po.kind} ${po.number}`;
    } else {
      const bast = await trx
        .selectFrom('handovers as h')
        .innerJoin('purchase_orders as o', 'o.id', 'h.purchase_order_id')
        .innerJoin('requisitions as r', 'r.id', 'o.requisition_id')
        .select(['h.id', 'h.number', 'r.id as requisitionId'])
        .where('h.id', '=', input.id)
        .where('r.package_id', '=', packageId)
        .where('h.cancelled_at', 'is', null)
        .executeTakeFirst();
      if (!bast) throw invalid('id', 'BAST ini tidak aktif di paket ini. Muat ulang halaman.');
      await trx
        .updateTable('handovers')
        .set({ cancelled_at: now, cancel_reason: input.reason })
        .where('id', '=', bast.id)
        .execute();
      requisitionId = bast.requisitionId;
      label = `BAST ${bast.number}`;
    }
    return this.documentEvent(
      trx,
      state,
      requisitionId,
      at,
      clip(`${label} dibatalkan: ${input.reason}`),
      files,
      input.id,
    );
  }

  private async documentEvent(
    trx: Tx,
    state: { projectId: string; packageId: string },
    requisitionId: string,
    at: Date,
    summary: string,
    files: UploadedFile[],
    id: string,
  ): Promise<ActionResult> {
    const event = await insertEvent(trx, {
      project_id: state.projectId,
      package_id: state.packageId,
      requisition_id: requisitionId,
      event_type: 'document',
      occurred_at: at,
      summary,
    });
    await insertAttachments(trx, event.id, files);
    return { eventId: event.id, id };
  }

  // ---------------------------------------------------------------- vendor paket dan janji

  async inviteVendor(
    trx: Tx,
    packageId: string,
    input: Out<typeof inviteVendorInput>,
  ): Promise<ActionResult> {
    await lockPackage(trx, packageId);
    let vendorId = input.vendorId ?? null;
    if (vendorId) {
      const v = await trx
        .selectFrom('vendors')
        .select('id')
        .where('id', '=', vendorId)
        .where('is_active', '=', true)
        .where('deleted_at', 'is', null)
        .executeTakeFirst();
      if (!v) throw invalid('vendorId', 'Vendor ini tidak aktif. Pilih yang lain.');
    } else {
      vendorId = (
        await trx
          .insertInto('vendors')
          .values({ name: input.newVendorName! })
          .returning('id')
          .executeTakeFirstOrThrow()
      ).id;
    }
    const row = await trx
      .insertInto('package_vendors')
      .values({ package_id: packageId, vendor_id: vendorId, invited_on: input.invitedOn })
      .returning('id')
      .executeTakeFirstOrThrow();
    return { eventId: null, id: row.id };
  }

  async updatePackageVendor(
    trx: Tx,
    id: string,
    input: Out<typeof updatePackageVendorInput>,
  ): Promise<ActionResult> {
    const pv = await trx
      .selectFrom('package_vendors')
      .select(['id', 'package_id', 'invited_on', 'updated_at'])
      .where('id', '=', id)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
    if (!pv) throw notFound('Vendor paket tidak ditemukan. Muat ulang halaman.');
    await lockPackage(trx, pv.package_id);
    if (pv.updated_at.toISOString() !== new Date(input.updatedAt).toISOString())
      throw conflict('Data vendor ini baru saja diubah orang lain. Muat ulang halaman, lalu ulangi.');
    if (input.respondedOn && input.respondedOn < pv.invited_on)
      throw invalid('respondedOn', 'Tanggal balasan tidak boleh sebelum tanggal undangan.');
    if (input.isWinner) {
      // Pemenang hanya satu: yang lama dilepas dulu di transaksi yang sama.
      await trx
        .updateTable('package_vendors')
        .set({ is_winner: false })
        .where('package_id', '=', pv.package_id)
        .where('id', '<>', pv.id)
        .where('is_winner', '=', true)
        .where('deleted_at', 'is', null)
        .execute();
    }
    await trx
      .updateTable('package_vendors')
      .set({
        responded_on: input.respondedOn,
        quoted_amount: money(input.quotedAmount),
        is_winner: input.isWinner,
        note: input.note,
      })
      .where('id', '=', pv.id)
      .execute();
    return { eventId: null, id: pv.id };
  }

  async commitmentResult(
    trx: Tx,
    commitmentId: string,
    input: Out<typeof commitmentResultInput>,
  ): Promise<ActionResult> {
    const c = await trx
      .selectFrom('commitments as c')
      .innerJoin('followups as f', 'f.id', 'c.followup_id')
      .select(['c.id', 'f.package_id'])
      .where('c.id', '=', commitmentId)
      .executeTakeFirst();
    if (!c) throw notFound('Janji tidak ditemukan. Muat ulang halaman.');
    await lockPackage(trx, c.package_id, { allowClosed: true });
    const today = (await sql<{ d: string }>`SELECT local_date(now())::text AS d`.execute(trx)).rows[0]!.d;
    if (input.fulfilledOn > today)
      throw invalid('fulfilledOn', 'Tanggal dipenuhi tidak boleh di masa depan.');
    const r = await trx
      .insertInto('commitment_results')
      .values({ commitment_id: c.id, fulfilled_on: input.fulfilledOn, note: input.note })
      .returning('id')
      .executeTakeFirstOrThrow();
    return { eventId: null, id: r.id };
  }
}

async function activeRequisition(trx: Tx, packageId: string, id: string, field = 'requisitionId') {
  const rf = await trx
    .selectFrom('requisitions')
    .select(['id', 'number'])
    .where('id', '=', id)
    .where('package_id', '=', packageId)
    .where('cancelled_at', 'is', null)
    .executeTakeFirst();
  if (!rf) throw invalid(field, 'RF ini tidak aktif di paket ini. Muat ulang halaman.');
  return rf;
}

export const forbidden = (message: string) => new AppError(HttpStatus.FORBIDDEN, message);
