import { HttpStatus } from '@nestjs/common';
import { sql } from 'kysely';
import { formatDateTime } from '@pelacak/shared';
import { AppError } from '../common/errors.js';
import type { Tx } from '../db/database.js';
import type { UploadedFile } from '../files/multipart.js';

/** Jam server boleh sedikit berbeda dari jam browser. Sama dengan batas di trigger database. */
export const CLOCK_SKEW_MS = 5 * 60_000;

export const invalid = (field: string, message: string, detail?: unknown) =>
  new AppError(HttpStatus.UNPROCESSABLE_ENTITY, message, { fields: { [field]: message }, detail });
export const notFound = (message: string) => new AppError(HttpStatus.NOT_FOUND, message);
export const conflict = (message: string) => new AppError(HttpStatus.CONFLICT, message);

export interface PackageState {
  packageId: string;
  projectId: string;
  workflowId: string;
  packageName: string;
  outcome: string | null;
  stageId: string;
  stageName: string;
  stagePosition: number;
  partyId: string;
  partyName: string;
  partyIsInternal: boolean;
  reasonId: string | null;
  reasonKind: string | null;
  isPaused: boolean;
  /** Waktu perpindahan terakhir yang berlaku. Perpindahan baru tidak boleh lebih awal. */
  lastStartedAt: Date;
}

/**
 * Paket yang masih berjalan, dikunci sampai transaksi selesai. Kuncinya sama dengan kunci rantai log di trigger,
 * jadi tindakan lain di paket ini menunggu, dan pemeriksaan di bawah tidak basi sebelum COMMIT.
 */
export async function lockPackage(trx: Tx, packageId: string, opts: { allowClosed?: boolean } = {}) {
  await sql`SELECT pg_advisory_xact_lock(hashtextextended(${packageId}::text, 0))`.execute(trx);
  const row = await trx
    .selectFrom('packages as p')
    .innerJoin('projects as j', 'j.id', 'p.project_id')
    .innerJoin(
      (eb) =>
        eb
          .selectFrom('v_transitions')
          .selectAll()
          .where('package_id', '=', packageId)
          .orderBy('seq', 'desc')
          .limit(1)
          .as('t'),
      (j) => j.onRef('t.package_id', '=', 'p.id'),
    )
    .leftJoin('stages as s', 's.id', 't.stage_id')
    .leftJoin('parties as pa', 'pa.id', 't.party_id')
    .leftJoin('reasons as r', 'r.id', 't.reason_id')
    .select([
      'p.id as packageId',
      'p.project_id as projectId',
      'p.workflow_id as workflowId',
      'p.name as packageName',
      't.outcome',
      't.stage_id as stageId',
      's.name as stageName',
      's.position as stagePosition',
      't.party_id as partyId',
      'pa.name as partyName',
      'pa.is_internal as partyIsInternal',
      't.reason_id as reasonId',
      'r.kind as reasonKind',
      't.is_paused as isPaused',
      't.started_at as lastStartedAt',
    ])
    .where('p.id', '=', packageId)
    .where('p.deleted_at', 'is', null)
    .where('j.deleted_at', 'is', null)
    .executeTakeFirst();
  if (!row || !row.stageId || !row.partyId) throw notFound('Paket tidak ditemukan. Mungkin sudah dihapus.');
  if (row.outcome && !opts.allowClosed)
    throw conflict(
      row.outcome === 'completed'
        ? 'Paket ini sudah selesai, jadi tidak bisa diubah lagi.'
        : 'Paket ini sudah dibatalkan, jadi tidak bisa diubah lagi.',
    );
  return row as PackageState;
}

export async function timeZone(trx: Tx): Promise<string> {
  const r = await sql<{ tz: string }>`SELECT app_timezone() AS tz`.execute(trx);
  return r.rows[0]!.tz;
}

/** Waktu kejadian: tidak di masa depan. Untuk perpindahan juga tidak lebih awal dari perpindahan terakhir. */
export async function checkTime(trx: Tx, iso: string, opts: { notBefore?: Date } = {}): Promise<Date> {
  const at = new Date(iso);
  if (at.getTime() > Date.now() + CLOCK_SKEW_MS)
    throw invalid('occurredAt', 'Tanggal dan jam tidak boleh di masa depan.');
  // Database membulatkan ke menit; bandingkan dengan nilai yang sama.
  const rounded = new Date(Math.floor(at.getTime() / 60_000) * 60_000);
  if (opts.notBefore && rounded < opts.notBefore) {
    const tz = await timeZone(trx);
    throw invalid(
      'occurredAt',
      `Waktu ini lebih awal dari perpindahan terakhir (${formatDateTime(opts.notBefore.toISOString(), tz, { year: true })}). Kalau perpindahan itu salah waktu, koreksi dulu dari riwayat.`,
    );
  }
  return at;
}

export async function activeReason(
  trx: Tx,
  id: string,
  kind: 'hold' | 'return' | 'cancel',
  field = 'reasonId',
) {
  const r = await trx
    .selectFrom('reasons')
    .select(['id', 'name', 'pauses_sla'])
    .where('id', '=', id)
    .where('kind', '=', kind)
    .where('is_active', '=', true)
    .where('deleted_at', 'is', null)
    .executeTakeFirst();
  if (!r) throw invalid(field, 'Alasan ini tidak tersedia. Pilih yang lain.');
  return r;
}

export async function targetStage(trx: Tx, workflowId: string, stageId: string) {
  const s = await trx
    .selectFrom('stages')
    .select(['id', 'name', 'position', 'evidence_required', 'requires_document'])
    .where('id', '=', stageId)
    .where('workflow_id', '=', workflowId)
    .where('is_active', '=', true)
    .where('deleted_at', 'is', null)
    .executeTakeFirst();
  if (!s) throw invalid('stageId', 'Tahap ini bukan bagian dari alur kerja paket. Pilih tahap lain.');
  return s;
}

export async function activeParty(trx: Tx, id: string, field = 'partyId') {
  const p = await trx
    .selectFrom('parties')
    .select(['id', 'name', 'is_internal'])
    .where('id', '=', id)
    .where('is_active', '=', true)
    .where('deleted_at', 'is', null)
    .executeTakeFirst();
  if (!p) throw invalid(field, 'Pemegang ini tidak tersedia. Pilih yang lain.');
  return p;
}

const DOCUMENT_LABEL = { rf: 'RF', po: 'PO/SPK', handover: 'BAST' } as const; // scan-ok: nama tabel dokumen, bukan data master

/**
 * Bola mengikuti RF yang paling belakang: tahap yang membutuhkan dokumen hanya boleh dimasuki kalau setiap RF
 * aktif sudah punya dokumen itu. RF yang tertinggal disebutkan.
 */
export async function checkDocuments(
  trx: Tx,
  packageId: string,
  stage: { name: string; requires_document: string | null },
  field = 'stageId',
): Promise<void> {
  const need = stage.requires_document as keyof typeof DOCUMENT_LABEL | null;
  if (!need) return;
  const rfs = await trx
    .selectFrom('v_requisitions')
    .select(['rf_number', 'status'])
    .where('package_id', '=', packageId)
    .where('status', '<>', 'cancelled')
    .orderBy('submitted_on')
    .execute();
  if (rfs.length === 0) throw invalid(field, `Tahap ${stage.name} butuh RF. Isi RF paket ini dulu.`);
  const lagging = rfs.filter((r) =>
    need === 'po' ? r.status === 'waiting_po' : need === 'handover' ? r.status !== 'done' : false,
  );
  if (lagging.length) {
    const numbers = lagging.map((r) => r.rf_number!);
    throw invalid(
      field,
      `Belum bisa pindah ke ${stage.name}: ${numbers.join(', ')} belum punya ${DOCUMENT_LABEL[need]}. Bola mengikuti RF yang paling belakang.`,
      { laggingRequisitions: numbers },
    );
  }
}

export async function evidenceRequired(trx: Tx): Promise<boolean> {
  const r = await sql<{ v: boolean | null }>`SELECT setting('evidence.required')::boolean AS v`.execute(trx);
  return r.rows[0]?.v ?? true;
}

/** Sama dengan aturan di trigger check_event_complete, supaya pesan errornya menunjuk ke isian bukti. */
export async function needsEvidence(
  trx: Tx,
  from: { partyId: string; isInternal: boolean },
  to: { partyId: string; isInternal: boolean },
  stage: { evidence_required: boolean },
): Promise<boolean> {
  if (!stage.evidence_required || from.partyId === to.partyId) return false;
  if (from.isInternal && to.isInternal) return false;
  return evidenceRequired(trx);
}

export async function insertAttachments(
  trx: Tx,
  eventId: string,
  files: readonly UploadedFile[],
): Promise<void> {
  if (files.length === 0) return;
  await trx
    .insertInto('attachments')
    .values(
      files.map((f) => ({
        event_id: eventId,
        file_name: f.fileName,
        storage_key: f.storageKey,
        mime_type: f.mimeType,
        size_bytes: f.sizeBytes,
        sha256: f.sha256,
      })),
    )
    .execute();
}

export async function activeUser(trx: Tx, id: string, field: string) {
  const u = await trx
    .selectFrom('users')
    .select(['id', 'name'])
    .where('id', '=', id)
    .where('is_active', '=', true)
    .where('deleted_at', 'is', null)
    .executeTakeFirst();
  if (!u) throw invalid(field, 'Pengguna ini tidak aktif. Pilih yang lain.');
  return u;
}

export function money(v: number | null): string | null {
  return v === null ? null : v.toFixed(2);
}

/** Waktu transaksi di database, supaya tidak bergantung pada jam server aplikasi. */
export async function dbNow(trx: Tx): Promise<Date> {
  return (await sql<{ now: Date }>`SELECT now() AS now`.execute(trx)).rows[0]!.now;
}
