import { useState, type ReactNode } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router';
import {
  EVENT_TYPE_LABEL,
  formatDateTime,
  isoToLocalParts,
  PERMISSIONS,
  PROJECT_LOG_KINDS,
  projectLogChain,
  projectLogPackage,
  projectLogParty,
  projectLogText,
  SYSTEM_LOG_KINDS,
  systemLogKind,
  systemLogRequest,
  systemLogResult,
  systemLogText,
  systemLogUser,
  type Me,
  type ProjectLogRow,
  type PublicConfig,
  type SystemLogRow,
} from '@pelacak/shared';
import { ApiFailure, download } from '../../lib/api.ts';
import { toQuery, useDebounced, useProjectLog, useSystemLog } from '../../lib/logs.ts';
import { Button, EmptyState, SegmentedControl, useToast } from '../../ui/index.ts';
import { SearchIcon } from '../../ui/icons.tsx';
import './LogPage.css';

type Tab = 'project' | 'sistem';

const PROJECT_KIND_LABEL: Record<(typeof PROJECT_LOG_KINDS)[number], string> = {
  all: 'Semua',
  followup: 'Follow up',
  transition: 'Perpindahan',
  document: 'Dokumen',
  correction: 'Koreksi',
};
const SYSTEM_KIND_LABEL: Record<(typeof SYSTEM_LOG_KINDS)[number], string> = {
  all: 'Semua',
  read: 'Read',
  write: 'Write',
  login: 'Login',
  job: 'Otomatis',
};
const OUTCOME_OPTIONS = [
  { value: 'success', label: 'Berhasil' },
  { value: 'failed', label: 'Gagal' },
  { value: 'denied', label: 'Ditolak' },
] as const;

/** Warna titik jenis kejadian (token di tokens.css). */
const PROJECT_DOT: Partial<Record<ProjectLogRow['eventType'], string>> = {
  followup: 'var(--kind-followup)',
  transition: 'var(--kind-transition)',
  closed: 'var(--kind-transition)',
  document: 'var(--kind-document)',
  correction: 'var(--kind-correction)',
};
const SYSTEM_DOT = {
  read: 'var(--kind-read)',
  write: 'var(--kind-write)',
  login: 'var(--kind-login)',
  job: 'var(--kind-job)',
} as const;

function shiftDay(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "23 Des 10.15". Tahun ditulis kalau bukan tahun ini. */
function when(iso: string, tz: string, thisYear: string, seconds = false): string {
  const year = isoToLocalParts(iso, tz).date.slice(0, 4) !== thisYear;
  return formatDateTime(iso, tz, { year, seconds, comma: false });
}

export function LogPage() {
  const { me, config } = useOutletContext<{ me: Me; config: PublicConfig }>();
  const canProject = me.permissions.includes(PERMISSIONS.projectRead);
  const canSystem = me.permissions.includes(PERMISSIONS.logSystemRead);
  const [params, setParams] = useSearchParams();
  const tab: Tab = canSystem && (params.get('log') === 'sistem' || !canProject) ? 'sistem' : 'project';
  return (
    <div className="log-page">
      <div className="page-head log-head">
        <h1 className="page-title">Log</h1>
        {canProject && canSystem && (
          <SegmentedControl<Tab>
            label="Jenis log"
            value={tab}
            options={[
              { value: 'project', label: 'Project' },
              { value: 'sistem', label: 'Sistem' },
            ]}
            onChange={(v) => setParams(v === 'sistem' ? { log: 'sistem' } : {}, { replace: true })}
          />
        )}
      </div>
      {tab === 'project' ? <ProjectLog config={config} /> : <SystemLog config={config} />}
    </div>
  );
}

function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <label className="log-search">
      <SearchIcon />
      <span className="visually-hidden">Cari</span>
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        maxLength={200}
      />
    </label>
  );
}

function DateRange({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (v: { from: string; to: string }) => void;
}) {
  return (
    <div className="log-dates">
      <label>
        <span className="visually-hidden">Dari tanggal</span>
        <input
          type="date"
          className="log-date"
          value={from}
          max={to || undefined}
          onChange={(e) => onChange({ from: e.target.value, to })}
        />
      </label>
      <span className="log-dates-sep">sampai</span>
      <label>
        <span className="visually-hidden">Sampai tanggal</span>
        <input
          type="date"
          className="log-date"
          value={to}
          min={from || undefined}
          onChange={(e) => onChange({ from, to: e.target.value })}
        />
      </label>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly { value: string; label: string }[];
}) {
  return (
    <label className="log-select">
      <span className="visually-hidden">{label}</span>
      <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{label}: semua</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function useExport(path: string, filters: Record<string, string | undefined>, name: string) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await download(`${path}${toQuery(filters)}`, name);
      toast('File Excel diunduh');
    } catch (e) {
      toast(e instanceof ApiFailure ? e.message : 'Ekspor gagal. Coba lagi.');
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

interface ListState {
  isPending: boolean;
  isError: boolean;
  error: Error | null;
  refetch: () => unknown;
  hasNextPage: boolean;
  fetchNextPage: () => unknown;
  isFetchingNextPage: boolean;
  isFetching: boolean;
}

function LogPanel({
  list,
  total,
  shown,
  onExport,
  exporting,
  head,
  children,
  cols,
  emptyText,
}: {
  list: ListState;
  total: number;
  shown: number;
  onExport: () => void;
  exporting: boolean;
  head: string[];
  children: ReactNode;
  cols: string;
  emptyText: string;
}) {
  if (list.isPending)
    return (
      <section className="log-panel">
        <p className="log-muted" role="status">
          Memuat log…
        </p>
      </section>
    );
  if (list.isError)
    return (
      <EmptyState
        title="Log tidak bisa dimuat"
        text={list.error?.message ?? ''}
        action={
          <Button variant="primary" onClick={() => void list.refetch()}>
            Coba lagi
          </Button>
        }
      />
    );
  return (
    <section className="log-panel" aria-busy={list.isFetching}>
      <div className="log-panel-head">
        <p className="log-count" role="status">
          {total.toLocaleString('id-ID')} kejadian
        </p>
        {total > 0 && (
          <button type="button" className="link-btn log-export" onClick={onExport} disabled={exporting}>
            {exporting ? 'Menyiapkan file…' : 'Ekspor ke Excel'}
          </button>
        )}
      </div>
      {total === 0 ? (
        <p className="log-muted">{emptyText}</p>
      ) : (
        <div className="log-table" role="table" style={{ ['--cols' as string]: cols }}>
          <div className="log-tr log-thead" role="row">
            {head.map((h) => (
              <span key={h} role="columnheader">
                {h}
              </span>
            ))}
          </div>
          {children}
        </div>
      )}
      {list.hasNextPage && (
        <div className="log-more">
          <span className="log-muted">
            {shown.toLocaleString('id-ID')} dari {total.toLocaleString('id-ID')} ditampilkan
          </span>
          <Button onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage}>
            {list.isFetchingNextPage ? 'Memuat…' : 'Muat lagi'}
          </Button>
        </div>
      )}
    </section>
  );
}

function Cell({
  label,
  title,
  detail,
  strong,
  children,
}: {
  label: string;
  title?: ReactNode;
  detail?: ReactNode;
  strong?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="log-td" role="cell" data-label={label}>
      {children ?? (
        <>
          <span className={strong ? 'log-td-title is-strong' : 'log-td-title'}>{title}</span>
          {detail ? <span className="log-td-detail">{detail}</span> : null}
        </>
      )}
    </div>
  );
}

function Kind({ color, label }: { color: string | undefined; label: string }) {
  return (
    <span className="log-kind">
      <span className="log-dot" style={{ background: color ?? 'var(--dot-neutral)' }} aria-hidden />
      {label}
    </span>
  );
}

// ---------------------------------------------------------------- log project (gambar 08)

function ProjectLog({ config }: { config: PublicConfig }) {
  const master = config.master!;
  const tz = config.timezone;
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<(typeof PROJECT_LOG_KINDS)[number]>('all');
  const [range, setRange] = useState({ from: '', to: '' });
  const [partyId, setPartyId] = useState('');
  const [recordedBy, setRecordedBy] = useState('');
  const search = useDebounced(q.trim());
  const filters = { q: search, kind: kind === 'all' ? undefined : kind, ...range, partyId, recordedBy };
  const log = useProjectLog(filters);
  const exp = useExport('/logs/project/export', filters, 'log-project.xlsx');
  const rows = log.data?.pages.flatMap((p) => p.rows) ?? [];
  const thisYear = isoToLocalParts(new Date().toISOString(), tz).date.slice(0, 4);

  return (
    <>
      <SearchBox
        value={q}
        onChange={setQ}
        placeholder="Cari project, nomor RF atau PO, vendor, kontak, atau file"
      />
      <div className="log-filters">
        <SegmentedControl
          label="Jenis kejadian"
          value={kind}
          options={PROJECT_LOG_KINDS.map((k) => ({ value: k, label: PROJECT_KIND_LABEL[k] }))}
          onChange={setKind}
        />
        <div className="log-filters-right">
          <FilterSelect
            label="Pihak"
            value={partyId}
            onChange={setPartyId}
            options={master.parties.map((p) => ({ value: p.id, label: p.name }))}
          />
          <FilterSelect
            label="Pencatat"
            value={recordedBy}
            onChange={setRecordedBy}
            options={master.users.map((u) => ({ value: u.id, label: u.name }))}
          />
          <DateRange from={range.from} to={range.to} onChange={setRange} />
        </div>
      </div>
      <LogPanel
        list={log}
        total={log.data?.pages[0]?.total ?? 0}
        shown={rows.length}
        onExport={() => void exp.run()}
        exporting={exp.busy}
        cols="minmax(120px, 0.9fr) minmax(112px, 0.8fr) minmax(150px, 1.3fr) minmax(200px, 2.2fr) minmax(120px, 1.2fr) minmax(90px, 0.7fr)"
        head={['Waktu kejadian', 'Jenis', 'Project dan paket', 'Isi', 'Pihak', 'Pencatat']}
        emptyText="Tidak ada kejadian yang cocok dengan saringan ini."
      >
        {rows.map((r) => {
          const t = projectLogText(r, tz);
          return (
            <div key={r.id} className={['log-tr', r.isVoided ? 'is-voided' : ''].join(' ')} role="row">
              <Cell
                label="Waktu"
                title={when(r.occurredAt, tz, thisYear)}
                detail={`input ${when(r.recordedAt, tz, thisYear)}${r.recordedLate ? ', terlambat' : ''}`}
              />
              <Cell label="Jenis">
                <Kind color={PROJECT_DOT[r.eventType]} label={EVENT_TYPE_LABEL[r.eventType]} />
              </Cell>
              <Cell
                label="Project"
                strong
                title={
                  r.packageId ? (
                    <Link className="log-link" to={`/paket/${r.packageId}`}>
                      {r.projectName}
                    </Link>
                  ) : (
                    r.projectName
                  )
                }
                detail={projectLogPackage(r)}
              />
              <Cell label="Isi" title={t.title} detail={t.detail} />
              <Cell label="Pihak" title={projectLogParty(r) || '—'} />
              <Cell label="Pencatat" title={r.recordedByName} detail={projectLogChain(r)} />
            </div>
          );
        })}
      </LogPanel>
    </>
  );
}

// ---------------------------------------------------------------- log sistem (gambar 09)

function SystemLog({ config }: { config: PublicConfig }) {
  const tz = config.timezone;
  const today = isoToLocalParts(new Date().toISOString(), tz).date;
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<(typeof SYSTEM_LOG_KINDS)[number]>('all');
  // Log sistem tumbuh cepat: bawaannya 30 hari terakhir.
  const [range, setRange] = useState({ from: shiftDay(today, -29), to: today });
  const [outcome, setOutcome] = useState('');
  const [userId, setUserId] = useState('');
  const search = useDebounced(q.trim());
  const filters = { q: search, kind: kind === 'all' ? undefined : kind, ...range, outcome, userId };
  const log = useSystemLog(filters);
  const exp = useExport('/logs/system/export', filters, 'log-sistem.xlsx');
  const rows = log.data?.pages.flatMap((p) => p.rows) ?? [];
  const users = log.data?.pages[0]?.users ?? [];
  const thisYear = today.slice(0, 4);

  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="Cari pengguna, IP, data, atau perangkat" />
      <div className="log-filters">
        <SegmentedControl
          label="Jenis aksi"
          value={kind}
          options={SYSTEM_LOG_KINDS.map((k) => ({ value: k, label: SYSTEM_KIND_LABEL[k] }))}
          onChange={setKind}
        />
        <div className="log-filters-right">
          <FilterSelect label="Hasil" value={outcome} onChange={setOutcome} options={OUTCOME_OPTIONS} />
          <FilterSelect
            label="Pengguna"
            value={userId}
            onChange={setUserId}
            options={users.map((u) => ({ value: u.id, label: u.name }))}
          />
          <DateRange from={range.from} to={range.to} onChange={setRange} />
        </div>
      </div>
      <LogPanel
        list={log}
        total={log.data?.pages[0]?.total ?? 0}
        shown={rows.length}
        onExport={() => void exp.run()}
        exporting={exp.busy}
        cols="minmax(130px, 1fr) minmax(100px, 0.75fr) minmax(200px, 2fr) minmax(120px, 1.1fr) minmax(140px, 1.3fr) minmax(90px, 0.7fr)"
        head={['Waktu dan IP', 'Aksi', 'Data yang diakses', 'Hasil', 'Permintaan', 'Pengguna']}
        emptyText="Tidak ada catatan yang cocok dengan saringan ini."
      >
        {rows.map((r: SystemLogRow) => {
          const k = systemLogKind(r);
          const t = systemLogText(r);
          const res = systemLogResult(r);
          const u = systemLogUser(r);
          return (
            <div key={r.id} className="log-tr" role="row">
              <Cell
                label="Waktu"
                title={when(r.occurredAt, tz, thisYear, true)}
                detail={r.ipAddress ?? (r.source === 'api' ? '' : 'server')}
              />
              <Cell label="Aksi">
                <Kind color={SYSTEM_DOT[k.key]} label={k.label} />
              </Cell>
              <Cell label="Data" strong title={t.title || '—'} detail={t.detail} />
              <Cell label="Hasil" title={res.title} detail={res.detail} />
              <Cell label="Permintaan" title={systemLogRequest(r) || '—'} />
              <Cell label="Pengguna" title={u.title} detail={u.detail} />
            </div>
          );
        })}
      </LogPanel>
    </>
  );
}
