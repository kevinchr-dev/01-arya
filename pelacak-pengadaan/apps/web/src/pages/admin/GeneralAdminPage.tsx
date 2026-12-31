import {
  formatDateTime,
  SETTING_RULES,
  type BackupStatus,
  type GeneralPage,
  type SettingRow,
  type SettingsSave,
} from '@pelacak/shared';
import { useOutletContext } from 'react-router';
import type { PublicConfig } from '@pelacak/shared';
import { useAdminPage, useAdminSave, useDraft } from '../../lib/admin.ts';
import { AdminFrame, AdminRow, AdminTable, Cell, NumberCell, SwitchCell, TextCell } from './AdminFrame.tsx';

/** Label dan satuan per kunci pengaturan (gambar 16). Kunci yang belum dikenal memakai keterangan dari database. */
const LABELS: Record<string, [string, string]> = {
  'app.name': ['Nama aplikasi', 'Teks'],
  'app.timezone': ['Zona waktu', 'Nama zona, contoh Asia/Jakarta'],
  'attachment.max_mb': ['Batas ukuran lampiran', 'MB per file'],
  'followup.stale_days': ['Tandai perlu dikonfirmasi setelah', 'Hari kerja tanpa update'],
  'reminder.time': ['Jam pengingat harian', 'Jam, zona waktu aplikasi'],
  'log.read_retention_months': ['Simpan log read', 'Bulan'],
  'evidence.required': ['Bukti wajib di follow up', 'Ya atau tidak'],
  'auth.session_hours': ['Lama sesi login', 'Jam'],
  'auth.login_max_failures': ['Batas gagal login per username', 'Kali'],
  'auth.login_max_failures_ip': ['Batas gagal login per alamat IP', 'Kali'],
  'auth.login_window_minutes': ['Jendela hitungan gagal login', 'Menit'],
  'auth.password_min_length': ['Panjang password minimal', 'Huruf'],
};
const ORDER = Object.keys(LABELS);

type Row = SettingRow & { orig: SettingRow['value'] };
const toDraft = (p: GeneralPage): Row[] =>
  [...p.settings]
    .sort((a, b) => (ORDER.indexOf(a.key) + 1 || 99) - (ORDER.indexOf(b.key) + 1 || 99))
    .map((s) => ({ ...s, orig: s.value }));

export const when = (iso: string | null, tz: string) => (iso ? formatDateTime(iso, tz) : 'Belum pernah');
/** Nama folder backup (UTC, 20261231T030000Z) ke tanggal yang mudah dibaca. */
const folderTime = (name: string | null, tz: string) => {
  const m = name?.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
  return m ? formatDateTime(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`, tz) : (name ?? 'Belum ada');
};
const useTz = () => useOutletContext<{ config: PublicConfig }>().config.timezone;

export function GeneralAdminPage() {
  const q = useAdminPage<GeneralPage>('/general');
  const { draft, setDraft, dirty } = useDraft(q.data, toDraft);
  const { save, saving, errors, message } = useAdminSave<GeneralPage>('/general');
  const rows = draft ?? [];
  const set = (id: string, value: SettingRow['value']) =>
    setDraft((d) => d && d.map((r) => (r.id === id ? { ...r, value } : r)));

  const submit = async () => {
    if (!draft) return;
    const changed = draft.filter((r) => r.value !== r.orig);
    const body: SettingsSave = {
      rows: changed.map((r) => ({ id: r.id, version: r.version, value: r.value })),
    };
    await save('/settings', body);
  };
  // Error dikunci dengan nomor baris yang dikirim (hanya yang berubah).
  const sentIndex = new Map(rows.filter((r) => r.value !== r.orig).map((r, i) => [r.id, i]));

  return (
    <AdminFrame
      title="Pengaturan umum"
      onSave={() => void submit()}
      saving={saving}
      dirty={dirty}
      message={message}
      loading={q.isPending}
      failed={q.isError}
      notes={['Berlaku untuk seluruh aplikasi.']}
    >
      <AdminTable
        label="Pengaturan umum"
        columns="minmax(220px, 1.4fr) minmax(200px, 1.6fr) minmax(160px, 1.2fr)"
        minWidth={640}
        heads={['Pengaturan', 'Nilai', 'Satuan']}
      >
        {rows.map((r) => {
          const [label, unit] = LABELS[r.key] ?? [r.description, ''];
          const i = sentIndex.get(r.id);
          const error = i === undefined ? undefined : errors[`rows.${i}.value`];
          const rule = SETTING_RULES[r.key];
          const kind =
            rule?.kind ??
            (typeof r.value === 'number' ? 'int' : typeof r.value === 'boolean' ? 'bool' : 'text');
          return (
            <AdminRow key={r.id}>
              <Cell>{label}</Cell>
              {kind === 'int' ? (
                <NumberCell
                  label={label}
                  value={typeof r.value === 'number' ? r.value : null}
                  onChange={(v) => set(r.id, v ?? 0)}
                  error={error}
                />
              ) : kind === 'bool' ? (
                <SwitchCell
                  label={label}
                  checked={r.value === true}
                  onChange={(v) => set(r.id, v)}
                  error={error}
                />
              ) : (
                <TextCell
                  label={label}
                  value={String(r.value)}
                  onChange={(v) => set(r.id, v)}
                  error={error}
                />
              )}
              <Cell>{unit}</Cell>
            </AdminRow>
          );
        })}
      </AdminTable>

      {q.data && <VersionAndBackup page={q.data} />}
    </AdminFrame>
  );
}

function VersionAndBackup({ page }: { page: GeneralPage }) {
  const v = page.version;
  const b = page.backup;
  const tz = useTz();
  return (
    <section className="admin-section" aria-labelledby="versi-backup">
      <h2 id="versi-backup" className="admin-section-title">
        Versi dan backup
      </h2>
      <div className="admin-card">
        <dl className="admin-status-grid">
          <dt>Versi aplikasi</dt>
          <dd>
            {v.version} ({v.commit.slice(0, 7)}, {v.branch})
          </dd>
          <dt>Dibuat</dt>
          <dd>{v.builtAt ? formatDateTime(v.builtAt, tz) : 'Tidak diketahui'}</dd>
          {v.slot && (
            <>
              <dt>Slot</dt>
              <dd>{v.slot}</dd>
            </>
          )}
          <BackupLines b={b} />
        </dl>
      </div>
      <p className="admin-notes">
        Pemulihan tidak bisa dijalankan dari web. Ikuti langkah di dokumen operasi, dari server.
      </p>
    </section>
  );
}

function BackupLines({ b }: { b: BackupStatus }) {
  const tz = useTz();
  return (
    <>
      <dt>Backup berhasil terakhir</dt>
      <dd className={b.backupStale ? 'admin-bad' : 'admin-ok'}>
        {when(b.lastSuccessAt, tz)}
        {b.backupStale && ' (lebih dari 26 jam yang lalu)'}
      </dd>
      <dt>Bisa dipulihkan sejak</dt>
      <dd>{folderTime(b.earliest, tz)}</dd>
      <dt>Arsip WAL terakhir</dt>
      <dd className={b.archiveFailing ? 'admin-bad' : undefined}>
        {when(b.lastArchivedAt, tz)}
        {b.archiveFailing && `, gagal sejak ${when(b.archiveFailedAt, tz)}`}
      </dd>
      <dt>Backup gagal terakhir</dt>
      <dd>
        {b.lastFailureAt
          ? `${when(b.lastFailureAt, tz)}${b.lastFailureNote ? `: ${b.lastFailureNote}` : ''}`
          : 'Tidak ada'}
      </dd>
    </>
  );
}
