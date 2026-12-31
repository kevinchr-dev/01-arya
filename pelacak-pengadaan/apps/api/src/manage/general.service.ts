// Pengaturan umum (gambar 16), versi aplikasi, dan keadaan backup.
// Pemulihan tidak bisa dijalankan dari web: halaman ini hanya membaca catatan backup di system_logs
// (ditulis db/backup/backup.sh) dan pg_stat_archiver.
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import type { z } from 'zod';
import {
  SETTING_RULES,
  type BackupStatus,
  type GeneralPage,
  type SettingRule,
  type settingsSave,
} from '@pelacak/shared';
import type { Config } from '../config.js';
import { CONFIG } from '../common/context.js';
import type { Tx } from '../db/database.js';
import { invalid, lockVersioned } from './rows.js';

/** Backup berhasil terakhir lebih tua dari ini = peringatan di semua halaman untuk admin (PRD §9). */
const BACKUP_STALE_HOURS = 26;

@Injectable()
export class GeneralService {
  constructor(@Inject(CONFIG) private readonly cfg: Config) {}

  async page(trx: Tx): Promise<GeneralPage> {
    const settings = await sql<GeneralPage['settings'][number]>`
      SELECT id, updated_at::text AS version, key, description, value
      FROM settings WHERE deleted_at IS NULL ORDER BY key`.execute(trx);
    const b = this.cfg.build;
    return {
      settings: settings.rows,
      version: {
        version: b.version,
        commit: b.commit,
        branch: b.branch,
        builtAt: b.builtAt,
        slot: this.cfg.slot,
        appEnv: this.cfg.appEnv,
      },
      backup: await this.backup(trx),
    };
  }

  async backup(trx: Tx): Promise<BackupStatus> {
    const logs = await sql<{
      ok_at: Date | null;
      ok_name: string | null;
      earliest: string | null;
      fail_at: Date | null;
      fail_note: string | null;
    }>`
      WITH b AS (
        SELECT occurred_at, outcome, detail FROM system_logs
        WHERE log_class = 'write' AND action = 'job' AND detail->>'job' = 'backup'
      ), ok AS (SELECT * FROM b WHERE outcome = 'success' ORDER BY occurred_at DESC LIMIT 1),
         fail AS (SELECT * FROM b WHERE outcome = 'failed' ORDER BY occurred_at DESC LIMIT 1)
      SELECT (SELECT occurred_at FROM ok) AS ok_at, (SELECT detail->>'name' FROM ok) AS ok_name,
             (SELECT detail->>'earliest' FROM ok) AS earliest,
             (SELECT occurred_at FROM fail) AS fail_at, (SELECT detail->>'note' FROM fail) AS fail_note`.execute(
      trx,
    );
    const arch = await sql<{ last_archived_time: Date | null; last_failed_time: Date | null }>`
      SELECT last_archived_time, last_failed_time FROM pg_stat_archiver`.execute(trx);
    const l = logs.rows[0]!;
    const a = arch.rows[0];
    const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
    const archiveFailing =
      !!a?.last_failed_time && (!a.last_archived_time || a.last_failed_time > a.last_archived_time);
    return {
      lastSuccessAt: iso(l.ok_at),
      lastSuccessName: l.ok_name,
      earliest: l.earliest ?? l.ok_name,
      lastArchivedAt: iso(a?.last_archived_time),
      lastFailureAt: iso(l.fail_at),
      lastFailureNote: l.fail_note,
      archiveFailedAt: iso(a?.last_failed_time),
      backupStale: !l.ok_at || Date.now() - l.ok_at.getTime() > BACKUP_STALE_HOURS * 3600_000,
      archiveFailing,
    };
  }

  async saveSettings(trx: Tx, input: z.output<typeof settingsSave>): Promise<number> {
    let changed = 0;
    for (const [i, row] of input.rows.entries()) {
      const f = `rows.${i}.value`;
      const cur = await lockVersioned(trx, 'settings', row.id, row.version, ['key', 'value'], `rows.${i}`);
      if (cur.deleted_at !== null) throw invalid(f, 'Pengaturan ini sudah tidak ada. Muat ulang halaman.');
      const key = String(cur.key);
      const value = await coerce(trx, SETTING_RULES[key] ?? inferRule(cur.value), row.value, f);
      if (JSON.stringify(value) === JSON.stringify(cur.value)) continue;
      await sql`UPDATE settings SET value = ${JSON.stringify(value)}::jsonb WHERE id = ${row.id}`.execute(
        trx,
      );
      changed++;
    }
    return changed;
  }
}

function inferRule(current: unknown): SettingRule {
  if (typeof current === 'boolean') return { kind: 'bool' };
  if (typeof current === 'number') return { kind: 'int', min: 0, max: Number.MAX_SAFE_INTEGER };
  return { kind: 'text', max: 500 };
}

async function coerce(trx: Tx, rule: SettingRule, raw: unknown, field: string): Promise<unknown> {
  switch (rule.kind) {
    case 'bool':
      if (typeof raw !== 'boolean') throw invalid(field, 'Pilih ya atau tidak.');
      return raw;
    case 'int': {
      const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
      if (!Number.isInteger(n)) throw invalid(field, 'Isi angka bulat.');
      if (n < rule.min || n > rule.max) throw invalid(field, `Isi angka ${rule.min} sampai ${rule.max}.`);
      return n;
    }
    case 'text': {
      const s = String(raw).trim();
      if (!s) throw invalid(field, 'Wajib diisi.');
      if (rule.pattern && !rule.pattern.test(s))
        throw invalid(field, rule.patternMessage ?? 'Format tidak sesuai.');
      if (s.length > rule.max) throw invalid(field, `Paling panjang ${rule.max} huruf.`);
      return s;
    }
    case 'timezone': {
      const s = String(raw).trim();
      const r = await sql<{
        ok: boolean;
      }>`SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = ${s}) AS ok`.execute(trx);
      if (!r.rows[0]?.ok) throw invalid(field, 'Zona waktu tidak dikenal. Contoh: Asia/Jakarta.');
      return s;
    }
  }
}
