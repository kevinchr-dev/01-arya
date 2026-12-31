import { Injectable } from '@nestjs/common';
import { sql, type RawBuilder } from 'kysely';
import type {
  ProjectLogPage,
  ProjectLogRow,
  SystemLogPage,
  SystemLogRow,
  projectLogQuery,
  systemLogQuery,
} from '@pelacak/shared';
import type { z } from 'zod';
import { AppError } from '../common/errors.js';
import type { Tx } from '../db/database.js';

export type ProjectLogFilter = z.output<typeof projectLogQuery>;
export type SystemLogFilter = z.output<typeof systemLogQuery>;

/** Batas baris satu ekspor Excel. Lebih dari ini: persempit saringan. */
export const EXPORT_MAX_ROWS = 50_000;

/** Kata pencarian untuk ILIKE: %, _, dan \ dicari apa adanya. */
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Cursor = waktu kejadian (teks, sampai mikrodetik) dan id baris terakhir di halaman sebelumnya. */
interface Cursor {
  at: string;
  id: string;
}
const encodeCursor = (c: Cursor) => Buffer.from(JSON.stringify(c)).toString('base64url');
function decodeCursor(s: string | undefined): Cursor | null {
  if (!s) return null;
  try {
    const c = JSON.parse(Buffer.from(s, 'base64url').toString('utf8')) as Cursor;
    if (typeof c.at === 'string' && /^[0-9a-f-]{36}$/i.test(c.id)) return c;
  } catch {
    // jatuh ke error di bawah
  }
  throw new AppError(422, 'Halaman berikutnya tidak valid. Muat ulang halaman.');
}

/** Untuk ekspor: semua baris sesuai saringan, atau ditolak kalau terlalu banyak. */
export function ensureExportable(page: { nextCursor: string | null }): void {
  if (page.nextCursor)
    throw new AppError(
      422,
      `Hasilnya lebih dari ${EXPORT_MAX_ROWS.toLocaleString('id-ID')} baris. Persempit saringan atau rentang tanggal, lalu ekspor lagi.`,
    );
}

/** Rentang tanggal lokal (zona waktu aplikasi), akhir inklusif. */
function dateRange(column: RawBuilder<unknown>, from?: string, to?: string): RawBuilder<unknown>[] {
  const out: RawBuilder<unknown>[] = [];
  if (from) out.push(sql`${column} >= (${from}::date::timestamp AT TIME ZONE app_timezone())`);
  if (to) out.push(sql`${column} < ((${to}::date + 1)::timestamp AT TIME ZONE app_timezone())`);
  return out;
}
const where = (parts: RawBuilder<unknown>[]) =>
  parts.length ? sql`WHERE ${sql.join(parts, sql` AND `)}` : sql``;

const KIND_TYPES: Record<ProjectLogFilter['kind'], string[] | null> = {
  all: null,
  followup: ['followup'],
  transition: ['transition', 'closed'],
  document: ['document'],
  correction: ['correction'],
};

interface ProjectLogDb {
  id: string;
  seq: number;
  prev_seq: number | null;
  event_type: ProjectLogRow['eventType'];
  occurred_at: Date;
  recorded_at: Date;
  recorded_late: boolean;
  recorded_by_name: string;
  project_id: string;
  project_name: string;
  package_id: string | null;
  package_name: string | null;
  rf_number: string | null;
  summary: string;
  stage_name: string | null;
  party_name: string | null;
  contact_name: string | null;
  channel_name: string | null;
  question: string | null;
  answer: string | null;
  response: ProjectLogRow['response'];
  promised_for: string | null;
  commitment_status: ProjectLogRow['commitmentStatus'];
  files: string | null;
  correction_action: ProjectLogRow['correctionAction'];
  target_seq: number | null;
  is_voided: boolean;
  cursor_at: string;
  total_count: string | null;
  from_party_name: string | null;
  from_stage_name: string | null;
  held_seconds: number | null;
  is_paused: boolean;
  corrected_occurred_at: Date | null;
}

interface SystemLogDb {
  id: string;
  log_class: 'read' | 'write';
  occurred_at: Date;
  source: SystemLogRow['source'];
  action: string;
  outcome: SystemLogRow['outcome'];
  user_id: string | null;
  actor_label: string | null;
  roles: string | null;
  http_method: string | null;
  http_path: string | null;
  http_status: number | null;
  ip_address: string | null;
  user_agent: string | null;
  resource_type: string | null;
  resource_id: string | null;
  resource_name: string | null;
  changes: SystemLogRow['changes'];
  detail: Record<string, unknown> | null;
  cursor_at: string;
}

/**
 * Log project dari v_project_log dan log sistem dari system_logs. Urutan terbaru dulu, dimuat bertahap.
 * Pencarian bebas memakai search_text (PRD §7), jadi mencari nomor PO menemukan semua kejadian paketnya.
 */
@Injectable()
export class LogReader {
  private projectWhere(f: ProjectLogFilter): RawBuilder<unknown>[] {
    const parts = dateRange(sql`l.occurred_at`, f.from, f.to);
    if (f.q) parts.push(sql`l.search_text ILIKE ${likePattern(f.q)} ESCAPE '\\'`);
    const types = KIND_TYPES[f.kind];
    if (types) parts.push(sql`l.event_type = ANY(${types}::text[])`);
    if (f.partyId) parts.push(sql`coalesce(fu.party_id, e.party_id) = ${f.partyId}::uuid`);
    if (f.recordedBy) parts.push(sql`e.recorded_by = ${f.recordedBy}::uuid`);
    return parts;
  }

  private projectFrom() {
    return sql`FROM v_project_log l
      JOIN project_events e ON e.id = l.id
      LEFT JOIN followups fu ON fu.event_id = l.id`;
  }

  async projectLog(trx: Tx, f: ProjectLogFilter, opts: { all?: boolean } = {}): Promise<ProjectLogPage> {
    const parts = this.projectWhere(f);
    const cursor = decodeCursor(f.cursor);
    const after = cursor
      ? sql`(m.occurred_at, m.id) < (${cursor.at}::timestamptz, ${cursor.id}::uuid)`
      : sql`true`;
    const pageSize = opts.all ? EXPORT_MAX_ROWS : f.limit;
    const limit = pageSize + 1;
    // Langkah 1: id yang cocok. Dengan kata pencarian, search_text harus dihitung untuk setiap kejadian, jadi
    // hasilnya disimpan sekali (MATERIALIZED) lalu dipakai untuk total dan halaman. Tanpa kata pencarian,
    // halaman diambil lewat indeks occurred_at dan total dihitung terpisah (murah).
    // Langkah 2: rincian (janji, status dibatalkan, entri yang dikoreksi) hanya untuk baris di halaman ini.
    const matched = sql`SELECT l.id, l.occurred_at ${this.projectFrom()} ${where(parts)}`;
    const head = f.q
      ? sql`WITH m AS MATERIALIZED (${matched}),
             pg AS (SELECT m.id, m.occurred_at FROM m WHERE ${after} ORDER BY m.occurred_at DESC, m.id DESC LIMIT ${limit})`
      : sql`WITH pg AS (SELECT m.id, m.occurred_at FROM (${matched}) m WHERE ${after}
                        ORDER BY m.occurred_at DESC, m.id DESC LIMIT ${limit})`;
    const rows = await sql<ProjectLogDb>`
      ${head}
      SELECT l.id, l.seq, l.prev_seq, l.event_type, l.occurred_at, l.recorded_at, l.recorded_late, l.recorded_by_name,
             l.project_id, l.project_name, l.package_id, l.package_name, l.rf_number, l.summary, l.stage_name,
             l.party_name, l.contact_name, l.channel_name, l.question, l.answer, fu.response,
             cm.promised_for::text AS promised_for, cm.status AS commitment_status, l.files, l.correction_action,
             tg.seq AS target_seq,
             EXISTS (SELECT 1 FROM project_events v WHERE v.corrects_event_id = l.id AND v.correction_action = 'void')
               AS is_voided,
             ps.party_name AS from_party_name, ps.stage_name AS from_stage_name, ps.work_seconds AS held_seconds,
             coalesce(e.is_paused, false) AS is_paused, e.corrected_occurred_at,
             l.occurred_at::text AS cursor_at,
             ${f.q && !cursor ? sql`(SELECT count(*) FROM m)` : sql`NULL::bigint`} AS total_count
      FROM pg
      JOIN v_project_log l ON l.id = pg.id
      JOIN project_events e ON e.id = l.id
      LEFT JOIN followups fu ON fu.event_id = l.id
      LEFT JOIN LATERAL (
        SELECT pa2.name AS party_name, st2.name AS stage_name, s.work_seconds
        FROM v_segments s JOIN parties pa2 ON pa2.id = s.party_id JOIN stages st2 ON st2.id = s.stage_id
        WHERE l.event_type IN ('transition', 'closed') AND s.package_id = l.package_id AND s.seq < l.seq
        ORDER BY s.seq DESC LIMIT 1
      ) ps ON true
      LEFT JOIN project_events tg ON tg.id = l.corrects_event_id
      LEFT JOIN LATERAL (
        SELECT vc.promised_for, vc.status FROM commitments c JOIN v_commitments vc ON vc.id = c.id
        WHERE c.followup_id = fu.id ORDER BY c.promised_for LIMIT 1
      ) cm ON true
      ORDER BY l.occurred_at DESC, l.id DESC`.execute(trx);
    let total = -1;
    // Tanpa cursor, halaman kosong berarti tidak ada hasil sama sekali.
    if (!cursor && f.q) total = Number(rows.rows[0]?.total_count ?? 0);
    else if (!cursor) {
      total = Number(
        (await sql<{ n: string }>`SELECT count(*) AS n ${this.projectFrom()} ${where(parts)}`.execute(trx))
          .rows[0]!.n,
      );
    }
    const more = rows.rows.length > pageSize;
    const list = more ? rows.rows.slice(0, pageSize) : rows.rows;
    const last = list.at(-1);
    return {
      total,
      rows: list.map(toProjectRow),
      nextCursor: more && last ? encodeCursor({ at: last.cursor_at, id: last.id }) : null,
    };
  }

  private systemWhere(f: SystemLogFilter): RawBuilder<unknown>[] {
    const parts = dateRange(sql`s.occurred_at`, f.from, f.to);
    if (f.q) {
      const p = likePattern(f.q);
      parts.push(sql`(coalesce(u.name, '') ILIKE ${p} ESCAPE '\\' OR coalesce(s.actor_label, '') ILIKE ${p} ESCAPE '\\'
        OR coalesce(host(s.ip_address), '') ILIKE ${p} ESCAPE '\\' OR coalesce(s.user_agent, '') ILIKE ${p} ESCAPE '\\'
        OR coalesce(s.http_path, '') ILIKE ${p} ESCAPE '\\' OR coalesce(s.resource_type, '') ILIKE ${p} ESCAPE '\\'
        OR coalesce(s.detail::text, '') ILIKE ${p} ESCAPE '\\'
        OR coalesce(s.new_data->>'name', s.new_data->>'file_name', s.new_data->>'number', '') ILIKE ${p} ESCAPE '\\')`);
    }
    switch (f.kind) {
      case 'read':
        parts.push(sql`s.log_class = 'read'`);
        break;
      case 'write':
        parts.push(sql`s.log_class = 'write' AND s.action NOT IN ('login', 'job') AND s.source <> 'worker'`);
        break;
      case 'login':
        parts.push(sql`s.action = 'login'`);
        break;
      case 'job':
        parts.push(sql`(s.source = 'worker' OR s.action = 'job')`);
        break;
    }
    if (f.outcome) parts.push(sql`s.outcome = ${f.outcome}`);
    if (f.userId) parts.push(sql`s.user_id = ${f.userId}::uuid`);
    return parts;
  }

  async systemLog(trx: Tx, f: SystemLogFilter, opts: { all?: boolean } = {}): Promise<SystemLogPage> {
    const parts = this.systemWhere(f);
    const cursor = decodeCursor(f.cursor);
    const paged = cursor
      ? [...parts, sql`(s.occurred_at, s.id) < (${cursor.at}::timestamptz, ${cursor.id}::uuid)`]
      : parts;
    const pageSize = opts.all ? EXPORT_MAX_ROWS : f.limit;
    const limit = pageSize + 1;
    const from = sql`FROM system_logs s LEFT JOIN users u ON u.id = s.user_id`;
    const rows = await sql<SystemLogDb>`
      SELECT s.id, s.log_class, s.occurred_at, s.source, s.action, s.outcome, s.user_id,
             coalesce(u.name, s.actor_label) AS actor_label, r.roles,
             s.http_method, s.http_path, s.http_status, host(s.ip_address) AS ip_address, s.user_agent,
             s.resource_type, s.resource_id,
             coalesce(
               CASE s.resource_type
                 WHEN 'packages' THEN (SELECT j.name || ', ' || p.name FROM packages p JOIN projects j ON j.id = p.project_id
                                       WHERE p.id = s.resource_id)
                 WHEN 'projects' THEN (SELECT name FROM projects WHERE id = s.resource_id)
                 WHEN 'attachments' THEN (SELECT file_name FROM attachments WHERE id = s.resource_id)
                 WHEN 'users' THEN (SELECT name FROM users WHERE id = s.resource_id)
               END,
               s.new_data->>'name', s.new_data->>'file_name', s.new_data->>'number', s.new_data->>'key',
               s.new_data->>'summary') AS resource_name,
             CASE WHEN s.action IN ('update', 'restore', 'soft_delete') THEN (
               SELECT jsonb_agg(jsonb_build_object('field', k.key, 'from', left(s.old_data->>k.key, 80),
                                                   'to', left(s.new_data->>k.key, 80)) ORDER BY k.key)
               FROM (SELECT key FROM jsonb_object_keys(s.new_data) AS key
                     WHERE key NOT IN ('updated_at', 'updated_by', 'deleted_by')
                       AND s.new_data->key IS DISTINCT FROM s.old_data->key LIMIT 6) k
             ) END AS changes,
             s.detail, s.occurred_at::text AS cursor_at
      ${from}
      LEFT JOIN LATERAL (
        SELECT string_agg(ro.name, ', ' ORDER BY ro.name) AS roles
        FROM user_roles ur JOIN roles ro ON ro.id = ur.role_id AND ro.deleted_at IS NULL
        WHERE ur.user_id = s.user_id AND ur.deleted_at IS NULL
      ) r ON true
      ${where(paged)}
      ORDER BY s.occurred_at DESC, s.id DESC
      LIMIT ${limit}`.execute(trx);
    const total = cursor
      ? -1
      : Number(
          (await sql<{ n: string }>`SELECT count(*) AS n ${from} ${where(parts)}`.execute(trx)).rows[0]!.n,
        );
    const users = await trx.selectFrom('users').select(['id', 'name']).orderBy('name').execute();
    const more = rows.rows.length > pageSize;
    const list = more ? rows.rows.slice(0, pageSize) : rows.rows;
    const last = list.at(-1);
    return {
      total,
      rows: list.map(toSystemRow),
      nextCursor: more && last ? encodeCursor({ at: last.cursor_at, id: last.id }) : null,
      users,
    };
  }
}

function toProjectRow(r: ProjectLogDb): ProjectLogRow {
  return {
    id: r.id,
    seq: r.seq,
    prevSeq: r.prev_seq,
    eventType: r.event_type,
    occurredAt: r.occurred_at.toISOString(),
    recordedAt: r.recorded_at.toISOString(),
    recordedLate: r.recorded_late,
    recordedByName: r.recorded_by_name,
    projectId: r.project_id,
    projectName: r.project_name,
    packageId: r.package_id,
    packageName: r.package_name,
    rfNumber: r.rf_number,
    summary: r.summary,
    stageName: r.stage_name,
    partyName: r.party_name,
    contactName: r.contact_name,
    channelName: r.channel_name,
    question: r.question,
    answer: r.answer,
    response: r.response,
    promisedFor: r.promised_for,
    commitmentStatus: r.commitment_status,
    files: r.files,
    correctionAction: r.correction_action,
    targetSeq: r.target_seq,
    isVoided: r.is_voided,
    fromPartyName: r.from_party_name,
    fromStageName: r.from_stage_name,
    heldSeconds: r.held_seconds === null ? null : Number(r.held_seconds),
    isPaused: r.is_paused,
    correctedOccurredAt: r.corrected_occurred_at ? r.corrected_occurred_at.toISOString() : null,
  };
}

function toSystemRow(r: SystemLogDb): SystemLogRow {
  return {
    id: r.id,
    logClass: r.log_class,
    occurredAt: r.occurred_at.toISOString(),
    source: r.source,
    action: r.action,
    outcome: r.outcome,
    userId: r.user_id,
    actorLabel: r.actor_label,
    roles: r.roles,
    httpMethod: r.http_method,
    httpPath: r.http_path,
    httpStatus: r.http_status,
    ipAddress: r.ip_address,
    userAgent: r.user_agent,
    resourceType: r.resource_type,
    resourceId: r.resource_id,
    resourceName: r.resource_name,
    changes: r.changes,
    detail: r.detail,
  };
}
