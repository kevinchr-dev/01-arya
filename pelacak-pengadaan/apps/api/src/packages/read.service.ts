import { Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import type {
  CommitmentRow,
  EventFilter,
  PackageDetail,
  PackageEvent,
  PackageEvents,
  PackageVendorRow,
  PartyTotal,
  RequisitionRow,
  Segment,
  SiblingPackage,
} from '@pelacak/shared';
import type { Tx } from '../db/database.js';
import { notFound } from './state.js';

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

@Injectable()
export class PackageReader {
  async detail(trx: Tx, packageId: string): Promise<PackageDetail> {
    const b = await trx
      .selectFrom('v_board as b')
      .innerJoin('packages as p', 'p.id', 'b.package_id')
      .innerJoin('projects as j', 'j.id', 'p.project_id')
      .innerJoin('users as u', 'u.id', 'j.pic_id')
      .selectAll('b')
      .select([
        'p.workflow_id',
        'j.description',
        'j.updated_at as project_updated_at',
        'j.priority_id',
        'j.priority_reason',
        'j.estimated_value',
        'u.name as pic_name',
      ])
      .where('b.package_id', '=', packageId)
      .executeTakeFirst();
    if (!b) throw notFound('Paket tidak ditemukan. Mungkin sudah dihapus.');

    const [last, segments, totals, commitments, requisitions, vendors, siblings, lastFollowup, rfCount] =
      await Promise.all([
        trx
          .selectFrom('v_transitions')
          .select('reason_id')
          .where('package_id', '=', packageId)
          .orderBy('seq', 'desc')
          .limit(1)
          .executeTakeFirst(),
        trx
          .selectFrom('v_segments as s')
          .innerJoin('stages as st', 'st.id', 's.stage_id')
          .innerJoin('parties as pa', 'pa.id', 's.party_id')
          .select([
            's.event_id',
            's.seq',
            'st.name as stage_name',
            's.party_id',
            'pa.name as party_name',
            's.is_paused',
            's.started_at',
            's.ended_at',
            's.work_seconds',
          ])
          .where('s.package_id', '=', packageId)
          .orderBy('s.seq')
          .execute(),
        trx
          .selectFrom('v_party_time as t')
          .innerJoin('parties as pa', 'pa.id', 't.party_id')
          .selectAll('t')
          .where('t.package_id', '=', packageId)
          .orderBy('pa.position')
          .execute(),
        trx
          .selectFrom('v_commitments as c')
          .innerJoin('parties as pa', 'pa.id', 'c.party_id')
          .select([
            'c.id',
            'pa.name as party_name',
            'c.contact_name',
            'c.what',
            'c.promised_for',
            'c.fulfilled_on',
            'c.status',
          ])
          .where('c.package_id', '=', packageId)
          .orderBy('c.promised_for', 'desc')
          .execute(),
        trx
          .selectFrom('v_requisitions as v')
          .innerJoin('requisitions as r', 'r.id', 'v.requisition_id')
          .leftJoin('vendors as vn', 'vn.id', 'v.vendor_id')
          .selectAll('v')
          .select(['vn.name as vendor_name', 'r.cancel_reason'])
          .where('v.package_id', '=', packageId)
          .orderBy('v.submitted_on')
          .orderBy('v.requisition_id')
          .execute(),
        trx
          .selectFrom('package_vendors as pv')
          .innerJoin('vendors as v', 'v.id', 'pv.vendor_id')
          .select([
            'pv.id',
            'pv.vendor_id',
            'v.name as vendor_name',
            'pv.invited_on',
            'pv.responded_on',
            'pv.quoted_amount',
            'pv.is_winner',
            'pv.note',
            'pv.updated_at',
          ])
          .where('pv.package_id', '=', packageId)
          .where('pv.deleted_at', 'is', null)
          .orderBy('pv.invited_on')
          .orderBy('v.name')
          .execute(),
        trx
          .selectFrom('v_board')
          .select([
            'package_id',
            'package_name',
            'rf_numbers',
            'po_numbers',
            'stage_name',
            'outcome',
            'is_paused',
            'pause_reason',
          ])
          .where('project_id', '=', b.project_id)
          .where('package_id', '<>', packageId)
          .orderBy('package_name')
          .execute(),
        sql<{
          occurred_at: Date;
          channel_name: string;
          question: string;
          answer: string | null;
          promised_for: string | null;
          what: string | null;
        }>`
        SELECT e.occurred_at, ch.name AS channel_name, f.question, f.answer, c.what, c.promised_for::text AS promised_for
        FROM followups f
        JOIN project_events e ON e.id = f.event_id
        JOIN channels ch ON ch.id = f.channel_id
        LEFT JOIN commitments c ON c.followup_id = f.id
        WHERE f.package_id = ${packageId}
          AND NOT EXISTS (SELECT 1 FROM project_events x WHERE x.corrects_event_id = e.id AND x.correction_action = 'void')
        ORDER BY e.occurred_at DESC, e.seq DESC LIMIT 1`.execute(trx),
        sql<{ n: number }>`
        SELECT count(*)::int AS n FROM requisitions r JOIN packages k ON k.id = r.package_id
        WHERE k.project_id = ${b.project_id}`.execute(trx),
      ]);

    const segs: Segment[] = segments.map((s) => ({
      eventId: s.event_id!,
      seq: s.seq!,
      stageName: s.stage_name,
      partyId: s.party_id!,
      partyName: s.party_name,
      isPaused: s.is_paused!,
      startedAt: iso(s.started_at)!,
      endedAt: iso(s.ended_at),
      workSeconds: Number(s.work_seconds),
    }));
    const partyTotals: PartyTotal[] = totals.map((t) => ({
      partyId: t.party_id!,
      partyName: t.party_name!,
      activeSeconds: Number(t.active_seconds),
      pausedSeconds: Number(t.paused_seconds),
      followupCount: Number(t.followup_count),
      missedCommitments: Number(t.missed_commitments),
      stageNames: [
        ...new Set(segs.filter((s) => s.partyId === t.party_id && !s.isPaused).map((s) => s.stageName)),
      ],
    }));
    const lf = lastFollowup.rows[0];
    return {
      packageId,
      projectId: b.project_id!,
      projectName: b.project_name!,
      projectDescription: b.description,
      projectUpdatedAt: b.project_updated_at.toISOString(),
      packageName: b.package_name!,
      workflowId: b.workflow_id,
      priorityId: b.priority_id,
      priorityCode: b.priority_code!,
      priorityLevel: b.priority_level!,
      priorityReason: b.priority_reason,
      dueDate: b.due_date,
      picId: b.pic_id!,
      picName: b.pic_name,
      estimatedValue: b.estimated_value,
      stageId: b.stage_id,
      stageName: b.stage_name,
      partyId: b.party_id,
      partyName: b.party_name,
      reasonId: last?.reason_id ?? null,
      outcome: b.outcome as PackageDetail['outcome'],
      isPaused: b.is_paused ?? false,
      pauseReason: b.pause_reason,
      startedAt: iso(b.started_at),
      targetDays: b.target_days,
      usedSeconds: b.used_seconds === null ? null : Number(b.used_seconds),
      remainingSeconds: b.remaining_seconds === null ? null : Number(b.remaining_seconds),
      dueAt: iso(b.due_at),
      slaStatus: b.sla_status as PackageDetail['slaStatus'],
      rfNumbers: b.rf_numbers ?? [],
      poNumbers: b.po_numbers ?? [],
      segments: segs,
      partyTotals,
      commitments: commitments.map((c): CommitmentRow => ({
        id: c.id!,
        partyName: c.party_name,
        contactName: c.contact_name!,
        what: c.what!,
        promisedFor: c.promised_for!,
        fulfilledOn: c.fulfilled_on,
        status: c.status as CommitmentRow['status'],
      })),
      requisitions: requisitions.map((r): RequisitionRow => ({
        requisitionId: r.requisition_id!,
        rfNumber: r.rf_number!,
        submittedOn: r.submitted_on!,
        rfAmount: r.rf_amount,
        purchaseOrderId: r.purchase_order_id,
        poKind: r.po_kind,
        poNumber: r.po_number,
        vendorName: r.vendor_name,
        handoverId: r.handover_id,
        handoverNumber: r.handover_number,
        status: r.status as RequisitionRow['status'],
        cancelReason: r.cancel_reason,
      })),
      vendors: vendors.map((v): PackageVendorRow => ({
        id: v.id,
        vendorId: v.vendor_id,
        vendorName: v.vendor_name,
        invitedOn: v.invited_on,
        respondedOn: v.responded_on,
        quotedAmount: v.quoted_amount,
        isWinner: v.is_winner,
        note: v.note,
        updatedAt: v.updated_at.toISOString(),
      })),
      siblings: siblings.map((s): SiblingPackage => ({
        packageId: s.package_id!,
        packageName: s.package_name!,
        document: { rfNumbers: s.rf_numbers ?? [], poNumbers: s.po_numbers ?? [] },
        stageName: s.stage_name,
        outcome: s.outcome,
        isPaused: s.is_paused ?? false,
        pauseReason: s.pause_reason,
      })),
      lastFollowup: lf
        ? {
            occurredAt: lf.occurred_at.toISOString(),
            channelName: lf.channel_name,
            summary: lf.answer ?? lf.question,
            promiseWhat: lf.what,
            promisedFor: lf.promised_for,
          }
        : null,
      canDeleteProject: rfCount.rows[0]!.n === 0,
    };
  }

  async events(
    trx: Tx,
    packageId: string,
    q: { type: EventFilter; limit: number; offset: number },
  ): Promise<PackageEvents> {
    const exists = await trx
      .selectFrom('v_board')
      .select('package_id')
      .where('package_id', '=', packageId)
      .executeTakeFirst();
    if (!exists) throw notFound('Paket tidak ditemukan. Mungkin sudah dihapus.');
    const types =
      q.type === 'followup' ? ['followup'] : q.type === 'transition' ? ['transition', 'closed'] : null;

    const rows = await sql<EventRow>`
      WITH ev AS (
        SELECT e.*,
               lc.correction_action AS last_action,
               coalesce(vt.started_at, la.corrected_occurred_at, e.occurred_at) AS effective_at,
               coalesce(vt.stage_id, e.stage_id) AS eff_stage_id,
               coalesce(vt.party_id, e.party_id) AS eff_party_id,
               coalesce(vt.reason_id, e.reason_id) AS eff_reason_id,
               coalesce(vt.is_paused, e.is_paused) AS eff_is_paused
        FROM project_events e
        LEFT JOIN LATERAL (SELECT x.correction_action FROM project_events x
                           WHERE x.corrects_event_id = e.id ORDER BY x.seq DESC LIMIT 1) lc ON true
        LEFT JOIN LATERAL (SELECT x.corrected_occurred_at FROM project_events x
                           WHERE x.corrects_event_id = e.id AND x.corrected_occurred_at IS NOT NULL
                           ORDER BY x.seq DESC LIMIT 1) la ON true
        LEFT JOIN v_transitions vt ON vt.event_id = e.id
        WHERE e.package_id = ${packageId}
          AND (${types}::text[] IS NULL OR e.event_type = ANY(${types}::text[]))
      )
      SELECT ev.id, ev.seq, prev.seq AS prev_seq, ev.event_type, ev.effective_at, ev.occurred_at, ev.recorded_at,
             local_date(ev.recorded_at) > local_date(ev.effective_at) AS recorded_late,
             ev.recorded_by, u.name AS recorded_by_name, ev.summary,
             ev.eff_stage_id AS stage_id, st.name AS stage_name, ev.eff_party_id AS party_id, pa.name AS party_name,
             rs.name AS reason_name, ev.eff_is_paused AS is_paused, ev.outcome,
             ps.party_name AS from_party_name, ps.stage_name AS from_stage_name, ps.work_seconds AS held_seconds,
             rq.number AS rf_number, src.seq AS source_seq,
             tgt.seq AS target_seq, ev.correction_action, ev.corrected_occurred_at, ev.new_data,
             ev.last_action = 'void' AS is_voided,
             count(*) OVER () AS total
      FROM ev
      JOIN users u ON u.id = ev.recorded_by
      LEFT JOIN project_events prev ON prev.id = ev.prev_event_id
      LEFT JOIN project_events src ON src.id = ev.source_event_id
      LEFT JOIN project_events tgt ON tgt.id = ev.corrects_event_id
      LEFT JOIN stages st ON st.id = ev.eff_stage_id
      LEFT JOIN parties pa ON pa.id = ev.eff_party_id
      LEFT JOIN reasons rs ON rs.id = ev.eff_reason_id
      LEFT JOIN requisitions rq ON rq.id = ev.requisition_id
      LEFT JOIN LATERAL (
        SELECT pa2.name AS party_name, st2.name AS stage_name, s.work_seconds
        FROM v_segments s JOIN parties pa2 ON pa2.id = s.party_id JOIN stages st2 ON st2.id = s.stage_id
        WHERE ev.event_type IN ('transition', 'closed') AND s.package_id = ev.package_id AND s.seq < ev.seq
        ORDER BY s.seq DESC LIMIT 1
      ) ps ON true
      ORDER BY ev.effective_at DESC, ev.seq DESC
      LIMIT ${q.limit} OFFSET ${q.offset}`.execute(trx);

    const ids = rows.rows.map((r) => r.id);
    if (ids.length === 0) return { items: [], total: 0 };
    const [followups, attachments, corrections] = await Promise.all([
      sql<FollowupRow>`
        SELECT f.event_id, f.contact_name, ch.name AS channel_name, f.question, f.response, f.answer, f.next_action,
               u.name AS next_action_by_name, f.next_followup_on::text AS next_followup_on, f.no_evidence_reason,
               f.witness, c.id AS commitment_id, c.what, c.promised_for, c.fulfilled_on, c.status
        FROM followups f
        JOIN channels ch ON ch.id = f.channel_id
        JOIN users u ON u.id = f.next_action_by
        LEFT JOIN v_commitments c ON c.id = (SELECT id FROM commitments WHERE followup_id = f.id)
        WHERE f.event_id = ANY(${ids}::uuid[])`.execute(trx),
      sql<AttachmentRow>`
        SELECT a.id, a.event_id, a.file_name, a.mime_type, a.size_bytes, r.id IS NOT NULL AS redacted
        FROM attachments a LEFT JOIN attachment_redactions r ON r.attachment_id = a.id
        WHERE a.event_id = ANY(${ids}::uuid[])
           OR a.event_id IN (SELECT source_event_id FROM project_events WHERE id = ANY(${ids}::uuid[]))
        ORDER BY a.id`.execute(trx),
      sql<CorrectionRow>`
        SELECT x.corrects_event_id, x.seq, x.correction_action, x.summary, x.new_data, x.recorded_at, u.name
        FROM project_events x JOIN users u ON u.id = x.recorded_by
        WHERE x.corrects_event_id = ANY(${ids}::uuid[]) ORDER BY x.seq`.execute(trx),
    ]);
    const sourceOf = new Map<string, string>();
    const srcRows = await sql<{ id: string; source_event_id: string }>`
      SELECT id, source_event_id FROM project_events WHERE id = ANY(${ids}::uuid[]) AND source_event_id IS NOT NULL`.execute(
      trx,
    );
    for (const s of srcRows.rows) sourceOf.set(s.id, s.source_event_id);

    const items = rows.rows.map((r): PackageEvent => {
      const f = followups.rows.find((x) => x.event_id === r.id);
      // Perpindahan akibat follow up memakai bukti follow up itu.
      const own = attachments.rows.filter((a) => a.event_id === r.id || a.event_id === sourceOf.get(r.id));
      const newData = r.new_data as { text?: string } | null;
      return {
        id: r.id,
        seq: r.seq,
        prevSeq: r.prev_seq,
        eventType: r.event_type,
        occurredAt: r.effective_at.toISOString(),
        originalOccurredAt: r.occurred_at.toISOString(),
        recordedAt: r.recorded_at.toISOString(),
        recordedLate: r.recorded_late,
        recordedById: r.recorded_by,
        recordedByName: r.recorded_by_name,
        summary: r.summary,
        stageId: r.stage_id,
        stageName: r.stage_name,
        partyId: r.party_id,
        partyName: r.party_name,
        reasonName: r.reason_name,
        isPaused: r.is_paused,
        outcome: r.outcome,
        fromPartyName: r.from_party_name,
        fromStageName: r.from_stage_name,
        heldSeconds: r.held_seconds === null ? null : Number(r.held_seconds),
        rfNumber: r.rf_number,
        sourceEventSeq: r.source_seq,
        followup: f
          ? {
              contactName: f.contact_name,
              channelName: f.channel_name,
              question: f.question,
              response: f.response,
              answer: f.answer,
              nextAction: f.next_action,
              nextActionByName: f.next_action_by_name,
              nextFollowupOn: f.next_followup_on,
              noEvidenceReason: f.no_evidence_reason,
              witness: f.witness,
              commitment: f.commitment_id
                ? {
                    id: f.commitment_id,
                    what: f.what!,
                    promisedFor: f.promised_for!,
                    status: f.status!,
                    fulfilledOn: f.fulfilled_on,
                  }
                : null,
            }
          : null,
        attachments: own.map((a) => ({
          id: a.id,
          fileName: a.file_name,
          mimeType: a.mime_type,
          sizeBytes: Number(a.size_bytes),
          redacted: a.redacted,
        })),
        correction:
          r.event_type === 'correction'
            ? {
                targetSeq: r.target_seq!,
                action: r.correction_action!,
                newText: newData?.text ?? null,
                newOccurredAt: iso(r.corrected_occurred_at),
              }
            : null,
        corrections: corrections.rows
          .filter((c) => c.corrects_event_id === r.id)
          .map((c) => ({
            seq: c.seq,
            action: c.correction_action,
            explanation: c.summary,
            newText: (c.new_data as { text?: string } | null)?.text ?? null,
            recordedByName: c.name,
            recordedAt: c.recorded_at.toISOString(),
          })),
        isVoided: r.is_voided === true,
      };
    });
    return { items, total: Number(rows.rows[0]!.total) };
  }
}

interface EventRow {
  id: string;
  seq: number;
  prev_seq: number | null;
  event_type: PackageEvent['eventType'];
  effective_at: Date;
  occurred_at: Date;
  recorded_at: Date;
  recorded_late: boolean;
  recorded_by: string;
  recorded_by_name: string;
  summary: string;
  stage_id: string | null;
  stage_name: string | null;
  party_id: string | null;
  party_name: string | null;
  reason_name: string | null;
  is_paused: boolean;
  outcome: string | null;
  from_party_name: string | null;
  from_stage_name: string | null;
  held_seconds: number | null;
  rf_number: string | null;
  source_seq: number | null;
  target_seq: number | null;
  correction_action: 'amend' | 'void' | null;
  corrected_occurred_at: Date | null;
  new_data: unknown;
  is_voided: boolean | null;
  total: number;
}
interface FollowupRow {
  event_id: string;
  contact_name: string;
  channel_name: string;
  question: string;
  response: 'answered' | 'promised' | 'no_response';
  answer: string | null;
  next_action: string;
  next_action_by_name: string;
  next_followup_on: string | null;
  no_evidence_reason: string | null;
  witness: string | null;
  commitment_id: string | null;
  what: string | null;
  promised_for: string | null;
  fulfilled_on: string | null;
  status: 'kept' | 'missed' | 'waiting' | null;
}
interface AttachmentRow {
  id: string;
  event_id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  redacted: boolean;
}
interface CorrectionRow {
  corrects_event_id: string;
  seq: number;
  correction_action: 'amend' | 'void';
  summary: string;
  new_data: unknown;
  recorded_at: Date;
  name: string;
}
