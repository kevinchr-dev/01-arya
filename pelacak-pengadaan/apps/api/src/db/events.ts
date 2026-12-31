import type { Insertable } from 'kysely';
import type { Tx } from './database.js';
import type { ProjectEvents } from './types.js';

/** Kolom yang diisi trigger database. Jangan diisi aplikasi. */
type FilledByDatabase =
  | 'seq'
  | 'prev_event_id'
  | 'recorded_at'
  | 'recorded_by'
  | 'is_paused'
  | 'sla_target_days'
  | 'sla_warning_pct';

export type NewEvent = Omit<Insertable<ProjectEvents>, FilledByDatabase>;

/**
 * Menambah satu kejadian ke log project. seq, recorded_at, dan recorded_by bertipe NOT NULL tanpa default,
 * jadi codegen menganggapnya wajib; nilainya selalu diisi trigger, sehingga di sini dibiarkan kosong.
 */
export function insertEvent(trx: Tx, values: NewEvent) {
  return trx
    .insertInto('project_events')
    .values(values as Insertable<ProjectEvents>)
    .returning('id')
    .executeTakeFirstOrThrow();
}
