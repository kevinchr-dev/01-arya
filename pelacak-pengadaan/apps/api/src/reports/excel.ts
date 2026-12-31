import ExcelJS from 'exceljs';
import {
  EVENT_TYPE_LABEL,
  formatDuration,
  projectLogChain,
  projectLogText,
  systemLogKind,
  systemLogRequest,
  systemLogResult,
  systemLogText,
  systemLogUser,
  type ProjectLogRow,
  type ReportPage,
  type SystemLogRow,
} from '@pelacak/shared';

/**
 * Excel tidak mengenal zona waktu. Waktu ditulis sebagai jam lokal aplikasi: tanggal dan jamnya dibaca di zona
 * app.timezone, lalu disimpan sebagai Date UTC dengan angka yang sama, supaya Excel menampilkan jam yang benar.
 */
function localDate(iso: string, timeZone: string): Date {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const p = Object.fromEntries(f.formatToParts(new Date(iso)).map((x) => [x.type, Number(x.value)]));
  return new Date(Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!));
}

const TIME_FORMAT = 'dd/mm/yyyy hh:mm';

function sheet(
  wb: ExcelJS.Workbook,
  name: string,
  columns: { header: string; key: string; width: number; time?: boolean }[],
) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width,
    style: c.time ? { numFmt: TIME_FORMAT } : {},
  }));
  ws.getRow(1).font = { bold: true };
  return ws;
}

function workbook(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Pelacak Pengadaan';
  wb.created = new Date();
  return wb;
}

export async function projectLogWorkbook(rows: ProjectLogRow[], timeZone: string): Promise<Buffer> {
  const wb = workbook();
  const ws = sheet(wb, 'Log project', [
    { header: 'Waktu kejadian', key: 'occurred', width: 18, time: true },
    { header: 'Waktu input', key: 'recorded', width: 18, time: true },
    { header: 'Jenis', key: 'type', width: 14 },
    { header: 'Project', key: 'project', width: 30 },
    { header: 'Paket', key: 'package', width: 18 },
    { header: 'RF', key: 'rf', width: 16 }, // scan-ok: judul kolom nomor RF (tabel requisitions)
    { header: 'Isi', key: 'title', width: 50 },
    { header: 'Keterangan', key: 'detail', width: 40 },
    { header: 'Pihak', key: 'party', width: 16 },
    { header: 'Kontak', key: 'contact', width: 18 },
    { header: 'Kanal', key: 'channel', width: 14 },
    { header: 'Pencatat', key: 'by', width: 18 },
    { header: 'Entri', key: 'chain', width: 14 },
    { header: 'Diinput terlambat', key: 'late', width: 10 },
  ]);
  for (const r of rows) {
    const t = projectLogText(r, timeZone);
    ws.addRow({
      occurred: localDate(r.occurredAt, timeZone),
      recorded: localDate(r.recordedAt, timeZone),
      type: EVENT_TYPE_LABEL[r.eventType],
      project: r.projectName,
      package: r.packageName ?? '',
      rf: r.rfNumber ?? '',
      title: t.title,
      detail: t.detail,
      party: r.partyName ?? '',
      contact: r.contactName ?? '',
      channel: r.channelName ?? '',
      by: r.recordedByName,
      chain: projectLogChain(r),
      late: r.recordedLate ? 'Ya' : '',
    });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function systemLogWorkbook(rows: SystemLogRow[], timeZone: string): Promise<Buffer> {
  const wb = workbook();
  const ws = sheet(wb, 'Log sistem', [
    { header: 'Waktu', key: 'at', width: 18, time: true },
    { header: 'IP', key: 'ip', width: 16 },
    { header: 'Aksi', key: 'kind', width: 10 },
    { header: 'Data yang diakses', key: 'title', width: 40 },
    { header: 'Keterangan', key: 'detail', width: 40 },
    { header: 'Hasil', key: 'result', width: 10 },
    { header: 'Perangkat', key: 'device', width: 18 },
    { header: 'Permintaan', key: 'request', width: 32 },
    { header: 'Status HTTP', key: 'status', width: 10 },
    { header: 'Pengguna', key: 'user', width: 20 },
    { header: 'Role', key: 'roles', width: 18 },
  ]);
  for (const r of rows) {
    const t = systemLogText(r);
    const res = systemLogResult(r);
    const u = systemLogUser(r);
    ws.addRow({
      at: localDate(r.occurredAt, timeZone),
      ip: r.ipAddress ?? '',
      kind: systemLogKind(r).label,
      title: t.title,
      detail: t.detail,
      result: res.title,
      device: res.detail,
      request: systemLogRequest(r),
      status: r.httpStatus ?? '',
      user: u.title,
      roles: u.detail,
    });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Detik waktu kerja ke hari kerja (angka, 2 desimal) untuk dihitung di Excel, ditambah teks seperti di layar. */
const days = (seconds: number) => Math.round((seconds / 86_400) * 100) / 100;
const pct = (met: number, counted: number) => (counted ? Math.round((met / counted) * 1000) / 10 : null);

export async function reportWorkbook(r: ReportPage, workflowName: string): Promise<Buffer> {
  const wb = workbook();
  const summary = sheet(wb, 'Ringkasan', [
    { header: 'Keterangan', key: 'k', width: 34 },
    { header: 'Nilai', key: 'v', width: 30 },
  ]);
  summary.addRows([
    { k: 'Alur kerja', v: workflowName },
    { k: 'Dari tanggal', v: r.from },
    { k: 'Sampai tanggal', v: r.to },
    { k: 'Paket yang berjalan di rentang ini', v: r.packages },
    { k: 'Tahap selesai yang punya target', v: r.sla.counted },
    { k: 'Memenuhi SLA', v: r.sla.met },
    { k: 'Memenuhi SLA (%)', v: pct(r.sla.met, r.sla.counted) ?? '' },
  ]);

  const parties = sheet(wb, 'Per pihak', [
    { header: 'Pihak', key: 'name', width: 20 },
    { header: 'Total (hari kerja)', key: 'total', width: 16 },
    { header: 'Total', key: 'totalText', width: 16 },
    { header: 'Paket', key: 'packages', width: 8 },
    { header: 'Rata-rata per paket (hari kerja)', key: 'avg', width: 18 },
    { header: 'Rata-rata per paket', key: 'avgText', width: 18 },
    { header: 'Janji', key: 'commitments', width: 8 },
    { header: 'Janji meleset', key: 'missed', width: 12 },
  ]);
  for (const p of r.parties)
    parties.addRow({
      name: p.partyName,
      total: days(p.totalSeconds),
      totalText: formatDuration(p.totalSeconds),
      packages: p.packages,
      avg: days(p.averageSeconds),
      avgText: formatDuration(p.averageSeconds),
      commitments: p.commitments,
      missed: p.missedCommitments,
    });

  const stages = sheet(wb, 'Per tahap', [
    { header: 'Urutan', key: 'pos', width: 8 },
    { header: 'Tahap', key: 'name', width: 24 },
    { header: 'Total (hari kerja)', key: 'total', width: 16 },
    { header: 'Paket', key: 'packages', width: 8 },
    { header: 'Rata-rata per paket (hari kerja)', key: 'avg', width: 18 },
    { header: 'Rata-rata per paket', key: 'avgText', width: 18 },
    { header: 'Selesai dengan target', key: 'counted', width: 12 },
    { header: 'Memenuhi SLA', key: 'met', width: 12 },
    { header: 'Memenuhi SLA (%)', key: 'pct', width: 12 },
  ]);
  for (const s of r.stages)
    stages.addRow({
      pos: s.position,
      name: s.stageName,
      total: days(s.totalSeconds),
      packages: s.packages,
      avg: days(s.averageSeconds),
      avgText: formatDuration(s.averageSeconds),
      counted: s.slaCounted,
      met: s.slaMet,
      pct: pct(s.slaMet, s.slaCounted) ?? '',
    });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
