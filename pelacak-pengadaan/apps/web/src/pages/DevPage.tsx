import { useQuery } from '@tanstack/react-query';
import {
  formatBytes,
  formatDate,
  formatDateTime,
  formatWorkDays,
  type DevInfo,
  type PublicConfig,
} from '@pelacak/shared';
import { api } from '../lib/api.ts';
import { EnvBadge } from '../ui/AppShell.tsx';
import { Button, GroupedList, Row, useToast } from '../ui/index.ts';
import { ErrorPage, LoadingPage } from './StatusPages.tsx';
import './DevPage.css';

type Section<T> = { ok: true; data: T } | { ok: false; error: string };
const FAILED = (s: { ok: false; error: string }) => `Gagal diperiksa: ${s.error}`;

function zoneAbbr(iso: string, tz: string): string {
  const part = new Intl.DateTimeFormat('id-ID', { timeZone: tz, timeZoneName: 'short' })
    .formatToParts(new Date(iso))
    .find((p) => p.type === 'timeZoneName');
  return part?.value ?? tz;
}
const migrationNo = (name: string | null) => (name ? (name.match(/^\d+/)?.[0] ?? name) : '-');

interface Line {
  label: string;
  value: string;
  late?: boolean;
}

function lines<T>(s: Section<T>, label: string, build: (d: T) => Line[]): Line[] {
  return s.ok ? build(s.data) : [{ label, value: FAILED(s), late: true }];
}

/** Semua isi halaman sebagai baris, dipakai untuk tampilan dan untuk "Salin info". */
function describe(info: DevInfo, tz: string) {
  const dt = (iso: string) => formatDateTime(iso, tz, { year: false });
  const app = lines(info.app, 'Aplikasi', (a) => [
    { label: 'Mode', value: a.mode },
    { label: 'Commit', value: `${a.commit.slice(0, 7)}, cabang ${a.branch}` },
    {
      label: 'API dan web',
      value:
        a.version === __APP_VERSION__ ? 'Versi sama' : `Berbeda: API ${a.version}, web ${__APP_VERSION__}`,
      late: a.version !== __APP_VERSION__,
    },
    { label: 'Node.js', value: a.nodeVersion.replace(/^v/, '') },
    { label: 'Menyala sejak', value: dt(a.startedAt) },
  ]);
  const database = lines(info.database, 'Status', (d) => [
    { label: 'Status', value: `Terhubung, ${d.latencyMs} ms` },
    { label: 'PostgreSQL', value: d.postgresVersion },
    {
      label: 'Migrasi terakhir',
      value: d.lastMigration ? `${migrationNo(d.lastMigration)}, ${dt(d.lastMigrationAt!)}` : 'Belum ada',
    },
    {
      label: 'Migrasi tertinggal',
      value: d.pendingMigrations.length ? d.pendingMigrations.map(migrationNo).join(', ') : 'Tidak ada',
      late: d.pendingMigrations.length > 0,
    },
    { label: 'Ukuran', value: formatBytes(d.sizeBytes) },
  ]);
  const s = info.support;
  const support: Line[] = [
    ...lines(s.worker, 'Worker', (w) => [
      { label: 'Worker', value: w.active ? 'Aktif' : 'Tidak aktif', late: !w.active },
    ]),
    ...lines(s.storage, 'Penyimpanan file', (f) => [
      { label: 'Penyimpanan file', value: `Bisa ditulis, sisa ${formatBytes(f.freeBytes)}` },
    ]),
    ...lines(s.backup, 'Backup terakhir', (b) => [
      b === null
        ? { label: 'Backup terakhir', value: 'Belum pernah', late: true }
        : {
            label: 'Backup terakhir',
            value: `${b.outcome === 'success' ? 'Berhasil' : 'Gagal'}, ${dt(b.at)}`,
            late: b.outcome !== 'success',
          },
    ]),
  ];
  const calendar = lines(info.calendar, 'Kalender', (c) => [
    { label: 'Zona waktu', value: c.timezone },
    { label: 'Hari kerja', value: formatWorkDays(c.workDays) },
    { label: 'Libur berikutnya', value: c.nextHoliday ? formatDate(c.nextHoliday.day) : 'Belum diatur' },
  ]);
  return { app, database, support, calendar };
}

function asText(info: DevInfo, tz: string): string {
  const d = describe(info, tz);
  const block = (title: string, ls: Line[]) =>
    [title, ...ls.map((l) => `  ${l.label}: ${l.value}`)].join('\n');
  const builds = info.builds.ok
    ? info.builds.data
        .map(
          (b) =>
            `  ${formatDateTime(b.deployedAt, tz)}  ${b.version}  ${b.commit.slice(0, 7)}  ${migrationNo(b.lastMigration)}  ${b.note ?? ''}`,
        )
        .join('\n')
    : `  ${FAILED(info.builds)}`;
  const head = info.app.ok
    ? `Versi ${info.app.data.version}, dibuat ${formatDateTime(info.app.data.builtAt, tz)}`
    : 'Versi tidak diketahui';
  return [
    head,
    block('Aplikasi', d.app),
    block('Database', d.database),
    block('Pendukung', d.support),
    block('Kalender SLA', d.calendar),
    `Riwayat build\n${builds || '  Belum ada'}`,
  ].join('\n\n');
}

export function DevPage({ config }: { config: PublicConfig }) {
  const toast = useToast();
  const q = useQuery({ queryKey: ['dev-info'], queryFn: () => api<DevInfo>('/dev/info') });
  if (q.isPending) return <LoadingPage />;
  if (q.isError) return <ErrorPage message={q.error.message} onRetry={() => void q.refetch()} />;
  const info = q.data;
  // Zona untuk tampilan diambil dari kalender SLA kalau terbaca, supaya sama dengan hitungan di database.
  const tz = info.calendar.ok ? info.calendar.data.timezone : config.timezone;
  const d = describe(info, tz);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(asText(info, tz));
      toast('Info disalin');
    } catch {
      toast('Tidak bisa menyalin. Pilih teksnya secara manual.');
    }
  };

  const group = (title: string, ls: Line[]) => (
    <GroupedList title={title}>
      {ls.map((l) => (
        <Row key={l.label} label={l.label} value={l.value} tone={l.late ? 'late' : undefined} />
      ))}
    </GroupedList>
  );

  return (
    <main className="dev">
      <div className="dev-head">
        <div>
          <EnvBadge appEnv={config.appEnv} />
          <h1 className="page-title">
            {info.app.ok ? `Versi ${info.app.data.version}` : 'Versi tidak diketahui'}
          </h1>
          {info.app.ok && (
            <p className="page-subtitle">
              Dibuat {formatDateTime(info.app.data.builtAt, tz)} {zoneAbbr(info.app.data.builtAt, tz)}
            </p>
          )}
        </div>
        <Button onClick={copy}>Salin info</Button>
      </div>
      <div className="dev-grid">
        {group('Aplikasi', d.app)}
        {group('Database', d.database)}
        {group('Pendukung', d.support)}
        {group('Kalender SLA', d.calendar)}
      </div>
      <section>
        <h2 className="group-title">Riwayat build</h2>
        <div className="table-box">
          {info.builds.ok ? (
            <table className="table">
              <colgroup>
                <col style={{ width: '24%' }} />
                <col style={{ width: '16%' }} />
                <col style={{ width: '16%' }} />
                <col style={{ width: '16%' }} />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Waktu</th>
                  <th scope="col">Versi</th>
                  <th scope="col">Commit</th>
                  <th scope="col">Migrasi</th>
                  <th scope="col">Catatan</th>
                </tr>
              </thead>
              <tbody>
                {info.builds.data.length === 0 && (
                  <tr>
                    <td colSpan={5}>Belum ada build tercatat</td>
                  </tr>
                )}
                {info.builds.data.map((b) => (
                  <tr key={b.deployedAt + b.commit}>
                    <td>{formatDateTime(b.deployedAt, tz, { year: false })}</td>
                    <td>{b.version}</td>
                    <td>{b.commit.slice(0, 7)}</td>
                    <td>{migrationNo(b.lastMigration)}</td>
                    <td className="wrap">
                      {b.outcome === 'success' ? (b.note ?? '') : `Gagal${b.note ? `: ${b.note}` : ''}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="row-value is-late" style={{ padding: 'var(--space-3) 0' }}>
              {FAILED(info.builds)}
            </p>
          )}
        </div>
      </section>
    </main>
  );
}
