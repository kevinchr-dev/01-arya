import { useState } from 'react';
import { useOutletContext } from 'react-router';
import { formatDuration, isoToLocalParts, type PublicConfig } from '@pelacak/shared';
import { ApiFailure, download } from '../../lib/api.ts';
import { toQuery, useReport } from '../../lib/logs.ts';
import { Button, EmptyState, PartyDot, useToast } from '../../ui/index.ts';
import './LogPage.css';

// Laporan (PRD §8). Tidak ada di mockup: memakai panel, tabel, dan isian tanggal yang sama dengan halaman Log.

const pct = (met: number, counted: number) =>
  counted ? `${Math.round((met / counted) * 100).toLocaleString('id-ID')}%` : '—';
const dur = (s: number, packages: number) => (packages > 0 ? formatDuration(s, 'full') : '—');

export function ReportPage() {
  const { config } = useOutletContext<{ config: PublicConfig }>();
  const master = config.master!;
  const today = isoToLocalParts(new Date().toISOString(), config.timezone).date;
  const [range, setRange] = useState({ from: `${today.slice(0, 8)}01`, to: today });
  const [workflowId, setWorkflowId] = useState<string | undefined>(undefined);
  const valid = range.from !== '' && range.to !== '' && range.from <= range.to;
  const filters = { ...range, workflowId };
  const report = useReport(valid ? filters : { ...filters, to: range.from });
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  const color = (partyId: string) => master.parties.find((p) => p.id === partyId)?.color;

  const exportFile = async () => {
    setExporting(true);
    try {
      await download(
        `/reports/sla/export${toQuery({ ...range, workflowId: report.data?.workflowId })}`,
        'laporan.xlsx',
      );
      toast('File Excel diunduh');
    } catch (e) {
      toast(e instanceof ApiFailure ? e.message : 'Ekspor gagal. Coba lagi.');
    } finally {
      setExporting(false);
    }
  };

  const r = report.data;
  return (
    <div className="log-page report-page">
      <div className="page-head log-head">
        <div>
          <h1 className="page-title">Laporan</h1>
          <p className="page-subtitle">Waktu kerja per pihak dan per tahap, dalam hari kerja</p>
        </div>
      </div>

      <div className="log-filters">
        <div className="log-filters-right">
          {r && r.workflows.length > 1 && (
            <label className="log-select">
              <span className="visually-hidden">Alur kerja</span>
              <select className="select" value={r.workflowId} onChange={(e) => setWorkflowId(e.target.value)}>
                {r.workflows.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="log-dates">
            <label>
              <span className="visually-hidden">Dari tanggal</span>
              <input
                type="date"
                className="log-date"
                value={range.from}
                max={range.to}
                onChange={(e) => setRange({ ...range, from: e.target.value })}
              />
            </label>
            <span className="log-dates-sep">sampai</span>
            <label>
              <span className="visually-hidden">Sampai tanggal</span>
              <input
                type="date"
                className="log-date"
                value={range.to}
                min={range.from}
                onChange={(e) => setRange({ ...range, to: e.target.value })}
              />
            </label>
          </div>
        </div>
        {r && (
          <button
            type="button"
            className="link-btn"
            onClick={() => void exportFile()}
            disabled={exporting || !valid}
          >
            {exporting ? 'Menyiapkan file…' : 'Ekspor ke Excel'}
          </button>
        )}
      </div>
      {!valid && <p className="notice">Tanggal awal harus sebelum tanggal akhir.</p>}

      {report.isPending ? (
        <section className="log-panel">
          <p className="log-muted" role="status">
            Memuat laporan…
          </p>
        </section>
      ) : report.isError ? (
        <EmptyState
          title="Laporan tidak bisa dimuat"
          text={report.error.message}
          action={
            <Button variant="primary" onClick={() => void report.refetch()}>
              Coba lagi
            </Button>
          }
        />
      ) : (
        r && (
          <div className="report-sections" aria-busy={report.isFetching}>
            <div className="report-tiles">
              <div className="report-tile">
                <span className="report-tile-label">Paket berjalan di rentang ini</span>
                <span className="report-tile-value">{r.packages.toLocaleString('id-ID')}</span>
              </div>
              <div className="report-tile">
                <span className="report-tile-label">Tahap selesai yang memenuhi SLA</span>
                <span className="report-tile-value">{pct(r.sla.met, r.sla.counted)}</span>
                <span className="report-tile-note">
                  {r.sla.met} dari {r.sla.counted} tahap yang punya target
                </span>
              </div>
              <div className="report-tile">
                <span className="report-tile-label">Janji yang meleset</span>
                <span className="report-tile-value">
                  {r.parties.reduce((n, p) => n + p.missedCommitments, 0).toLocaleString('id-ID')}
                </span>
                <span className="report-tile-note">
                  dari {r.parties.reduce((n, p) => n + p.commitments, 0)} janji bertanggal di rentang ini
                </span>
              </div>
            </div>

            <section className="log-panel" aria-labelledby="report-party">
              <h2 id="report-party" className="section-title report-title">
                Per pihak
              </h2>
              <div
                className="log-table"
                role="table"
                style={{
                  ['--cols' as string]:
                    'minmax(140px, 1.4fr) minmax(110px, 1fr) minmax(70px, 0.6fr) minmax(130px, 1fr) minmax(70px, 0.6fr) minmax(90px, 0.7fr)',
                }}
              >
                <div className="log-tr log-thead" role="row">
                  {[
                    'Pihak',
                    'Total waktu kerja',
                    'Paket',
                    'Rata-rata per paket',
                    'Janji',
                    'Janji meleset',
                  ].map((h) => (
                    <span key={h} role="columnheader">
                      {h}
                    </span>
                  ))}
                </div>
                {r.parties.map((p) => (
                  <div key={p.partyId} className="log-tr" role="row">
                    <div className="log-td" role="cell" data-label="Pihak">
                      <span className="log-kind is-strong">
                        <PartyDot color={color(p.partyId)} />
                        {p.partyName}
                      </span>
                    </div>
                    <div className="log-td" role="cell" data-label="Total">
                      <span className="log-td-title">{dur(p.totalSeconds, p.packages)}</span>
                    </div>
                    <div className="log-td" role="cell" data-label="Paket">
                      <span className="log-td-title">{p.packages}</span>
                    </div>
                    <div className="log-td" role="cell" data-label="Rata-rata">
                      <span className="log-td-title">{dur(p.averageSeconds, p.packages)}</span>
                    </div>
                    <div className="log-td" role="cell" data-label="Janji">
                      <span className="log-td-title">{p.commitments}</span>
                    </div>
                    <div className="log-td" role="cell" data-label="Meleset">
                      <span className={p.missedCommitments ? 'log-td-title report-late' : 'log-td-title'}>
                        {p.missedCommitments}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="log-panel" aria-labelledby="report-stage">
              <h2 id="report-stage" className="section-title report-title">
                Per tahap
              </h2>
              <div
                className="log-table"
                role="table"
                style={{
                  ['--cols' as string]:
                    'minmax(160px, 1.5fr) minmax(110px, 1fr) minmax(70px, 0.6fr) minmax(130px, 1fr) minmax(130px, 1fr)',
                }}
              >
                <div className="log-tr log-thead" role="row">
                  {['Tahap', 'Total waktu kerja', 'Paket', 'Rata-rata per paket', 'Memenuhi SLA'].map((h) => (
                    <span key={h} role="columnheader">
                      {h}
                    </span>
                  ))}
                </div>
                {r.stages.map((s) => (
                  <div key={s.stageId} className="log-tr" role="row">
                    <div className="log-td" role="cell" data-label="Tahap">
                      <span className="log-td-title is-strong">{s.stageName}</span>
                    </div>
                    <div className="log-td" role="cell" data-label="Total">
                      <span className="log-td-title">{dur(s.totalSeconds, s.packages)}</span>
                    </div>
                    <div className="log-td" role="cell" data-label="Paket">
                      <span className="log-td-title">{s.packages}</span>
                    </div>
                    <div className="log-td" role="cell" data-label="Rata-rata">
                      <span className="log-td-title">{dur(s.averageSeconds, s.packages)}</span>
                    </div>
                    <div className="log-td" role="cell" data-label="SLA">
                      <span className="log-td-title">{pct(s.slaMet, s.slaCounted)}</span>
                      <span className="log-td-detail">
                        {s.slaCounted ? `${s.slaMet} dari ${s.slaCounted} selesai` : 'belum ada yang selesai'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
            <p className="log-muted report-note">
              Waktu jeda tidak dihitung. Tahap yang masih berjalan dihitung sampai sekarang. SLA dihitung
              untuk tahap yang selesai di rentang ini.
            </p>
          </div>
        )
      )}
    </div>
  );
}
