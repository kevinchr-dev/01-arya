import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS, type MasterPage, type ReportPage, type SlaPage, type StagePage } from '@pelacak/shared';
import { startApp, uniqueName, type TestApp } from './helpers.js';
import { createProject, prioritiesByLevel, type Staff } from './board-helpers.js';
import { downloadWorkbook, followupBody, PNG, send, worker } from './package-helpers.js';

// Tiga paket contoh dengan waktu pasti, di alur kerja sendiri, lalu laporan dibandingkan dengan hitungan manual.
// Semua waktu pukul lokal Asia/Jakarta (UTC+7). Hari kerja Senin-Jumat, 1 hari kerja = 24 jam; November 2026
// tidak punya hari libur. 1 Nov 2026 hari Minggu.
const H = 3600;
const at = (day: string, hhmm: string) => `${day}T${hhmm}:00+07:00`;

let t: TestApp;
let admin: Staff;
let wf: string;
let st: { s1: string; s2: string; s3: string };
let internal: string;
let outside: string;
let staffMaster: Staff['master'];

beforeAll(async () => {
  t = await startApp();
  admin = await worker(t, Object.values(PERMISSIONS));
  const name = uniqueName('Alur laporan');
  const m = await send(t, admin, 'post', '/admin/master', { workflows: [{ name, isActive: true }] });
  wf = (m.body.page as MasterPage).workflows.find((w) => w.name === name)!.id;
  const parties = (m.body.page as MasterPage).parties.filter((p) => p.isActive && !p.deleted);
  internal = parties.find((p) => p.isInternal)!.id;
  outside = parties.find((p) => !p.isInternal)!.id;
  const row = (n: string, position: number, party: string) => ({
    name: n,
    position,
    defaultPartyId: party,
    evidenceRequired: false,
    requiresDocument: null,
    isActive: true,
  });
  const s = await send(t, admin, 'post', '/admin/stages', {
    workflowId: wf,
    rows: [row('L1', 1, internal), row('L2', 2, outside), row('L3', 3, internal)],
  });
  expect(s.status).toBe(200);
  const rows = (s.body.page as StagePage).rows;
  st = { s1: rows[0]!.id, s2: rows[1]!.id, s3: rows[2]!.id };
  // Target: L1 2 hari, L2 2 hari, L3 10 hari, untuk prioritas yang dipakai.
  const sla = (await t.http.get(`/api/admin/sla?workflowId=${wf}`).set('Cookie', admin.cookie))
    .body as SlaPage;
  const pr = prioritiesByLevel(admin.master)[1]!.id;
  const targets: Record<string, number> = { [st.s1]: 2, [st.s2]: 2, [st.s3]: 10 };
  const saved = await send(t, admin, 'post', '/admin/sla', {
    workflowId: wf,
    rows: sla.rows.map((r) => ({
      stageId: r.stageId,
      partyId: r.partyId,
      warningPct: 80,
      isActive: true,
      cells: [{ priorityId: pr, targetDays: targets[r.stageId]! }],
    })),
  });
  expect(saved.status).toBe(200);
  staffMaster = (await t.http.get('/api/config').set('Cookie', admin.cookie)).body.master;
});
afterAll(async () => {
  await t.owner.query('UPDATE workflows SET is_active = false WHERE id = $1', [wf]);
  await t.close();
});

const s = () => ({ ...admin, master: staffMaster });
async function start(startedAt: string) {
  return createProject(t, s(), {
    priorityId: prioritiesByLevel(staffMaster)[1]!.id,
    workflowId: wf,
    startedAt,
    name: uniqueName('Laporan'),
  });
}
async function move(pkg: string, stageId: string, partyId: string, occurredAt: string) {
  const r = await send(t, s(), 'post', `/packages/${pkg}/transitions`, {
    kind: 'move',
    stageId,
    partyId,
    occurredAt,
  });
  if (r.status !== 201) throw new Error(`pindah: ${r.status} ${JSON.stringify(r.body)}`);
}
async function transition(pkg: string, body: Record<string, unknown>) {
  const r = await send(t, s(), 'post', `/packages/${pkg}/transitions`, body);
  if (r.status !== 201) throw new Error(`${String(body.kind)}: ${r.status} ${JSON.stringify(r.body)}`);
}
async function promise(pkg: string, occurredAt: string, promisedFor: string) {
  const r = await send(
    t,
    s(),
    'post',
    `/packages/${pkg}/followups`,
    followupBody(s(), {
      occurredAt,
      response: 'promised',
      answer: 'Akan dikirim',
      promise: { what: 'Kirim penawaran', promisedFor },
    }),
    { files: [{ name: 'bukti.png', content: PNG }] },
  );
  if (r.status !== 201) throw new Error(`follow up: ${r.status} ${JSON.stringify(r.body)}`);
}

describe('laporan', () => {
  it('angka laporan sama dengan hitungan manual untuk tiga paket contoh', async () => {
    const hold = staffMaster.reasons.find((r) => r.kind === 'hold' && r.pausesSla && r.isActive)!;

    // Paket A: L1 Internal Sen 2 Nov 08.00 -> L2 Rab 4 Nov 08.00 -> L3 Sen 9 Nov 08.00 (masih berjalan).
    const a = await start(at('2026-11-02', '08:00'));
    await move(a.packageId, st.s2, outside, at('2026-11-04', '08:00'));
    // Janji pihak luar untuk 6 Nov, tidak pernah dicatat hasilnya: meleset.
    await promise(a.packageId, at('2026-11-04', '10:00'), '2026-11-06');
    await move(a.packageId, st.s3, internal, at('2026-11-09', '08:00'));

    // Paket B: L1 Sel 3 Nov 08.00 -> L2 Kam 5 Nov 20.00, ditunda Jum 6 Nov 08.00, lanjut Sen 9 Nov 08.00,
    // -> L3 Sel 10 Nov 08.00 (masih berjalan).
    const b = await start(at('2026-11-03', '08:00'));
    await move(b.packageId, st.s2, outside, at('2026-11-05', '20:00'));
    // Janji untuk 20 Nov: di luar rentang laporan.
    await promise(b.packageId, at('2026-11-05', '21:00'), '2026-11-20');
    await transition(b.packageId, { kind: 'hold', reasonId: hold.id, occurredAt: at('2026-11-06', '08:00') });
    await transition(b.packageId, { kind: 'resume', occurredAt: at('2026-11-09', '08:00') });
    await move(b.packageId, st.s3, internal, at('2026-11-10', '08:00'));

    // Paket C: L1 Jum 13 Nov 08.00 (masih berjalan). Paket D mulai setelah rentang, jadi tidak ikut.
    await start(at('2026-11-13', '08:00'));
    await start(at('2026-11-17', '08:00'));

    const r = await t.http
      .get('/api/reports/sla')
      .query({ from: '2026-11-01', to: '2026-11-15', workflowId: wf })
      .set('Cookie', admin.cookie);
    expect(r.status).toBe(200);
    const rep = r.body as ReportPage;

    // Rentang laporan berakhir Senin 16 Nov 00.00.
    // Internal: A L1 48 j + A L3 (Sen 16 j + Sel-Jum 96 j) 112 j + B L1 (Sel 16 + Rab 24 + Kam 20) 60 j
    //           + B L3 (Sel 16 j + Rab-Jum 72 j) 88 j + C L1 (Jum 16 j) = 324 j, 3 paket.
    // Pihak luar: A L2 (Rab 16 + Kam 24 + Jum 24 + Sen 8) 72 j + B L2 tanpa jeda (Kam 4 + Jum 8 + Sen 16 + Sel 8)
    //           36 j = 108 j, 2 paket.
    const ip = rep.parties.find((p) => p.partyId === internal)!;
    const op = rep.parties.find((p) => p.partyId === outside)!;
    expect(ip).toMatchObject({ totalSeconds: 324 * H, packages: 3, averageSeconds: 108 * H, commitments: 0 });
    expect(op).toMatchObject({
      totalSeconds: 108 * H,
      packages: 2,
      averageSeconds: 54 * H,
      commitments: 1,
      missedCommitments: 1,
    });

    // Per tahap: L1 48 + 60 + 16 = 124 j (3 paket), L2 72 + 36 = 108 j (2), L3 112 + 88 = 200 j (2).
    // SLA, tahap yang selesai di rentang: A L1 48 j <= 48 memenuhi; A L2 72 j > 48 terlewat;
    // B L1 60 j > 48 terlewat; B L2 36 j (jeda tidak dihitung, tetap satu tahap) <= 48 memenuhi.
    const byId = Object.fromEntries(rep.stages.map((x) => [x.stageId, x]));
    expect(byId[st.s1]).toMatchObject({
      totalSeconds: 124 * H,
      packages: 3,
      averageSeconds: (124 * H) / 3,
      slaCounted: 2,
      slaMet: 1,
    });
    expect(byId[st.s2]).toMatchObject({
      totalSeconds: 108 * H,
      packages: 2,
      averageSeconds: 54 * H,
      slaCounted: 2,
      slaMet: 1,
    });
    expect(byId[st.s3]).toMatchObject({
      totalSeconds: 200 * H,
      packages: 2,
      averageSeconds: 100 * H,
      slaCounted: 0,
      slaMet: 0,
    });
    expect(rep.sla).toEqual({ counted: 4, met: 2 });
    expect(rep.packages).toBe(3);

    // Rentang yang hanya memotong sebagian: 4 Nov saja = Rab 4 Nov 00.00 sampai Kam 5 Nov 00.00.
    // A: L1 Rab 00-08 (8 j), L2 Rab 08-24 (16 j). B: L1 24 j.
    const one = (
      await t.http
        .get('/api/reports/sla')
        .query({ from: '2026-11-04', to: '2026-11-04', workflowId: wf })
        .set('Cookie', admin.cookie)
    ).body as ReportPage;
    expect(one.parties.find((p) => p.partyId === internal)!.totalSeconds).toBe(32 * H);
    expect(one.parties.find((p) => p.partyId === outside)!.totalSeconds).toBe(16 * H);
    expect(one.stages.find((x) => x.stageId === st.s1)!).toMatchObject({ slaCounted: 1, slaMet: 1 });

    // Ekspor: angka yang sama, dalam hari kerja.
    const res = await downloadWorkbook(t, s(), '/reports/sla/export', {
      from: '2026-11-01',
      to: '2026-11-15',
      workflowId: wf,
    });
    expect(res.status).toBe(200);
    const wb = res.book;
    const stagesSheet = wb.getWorksheet('Per tahap')!;
    const l1 = stagesSheet.getRows(2, stagesSheet.rowCount - 1)!.find((x) => x.getCell(2).value === 'L1')!;
    expect(l1.getCell(3).value).toBe(5.17); // 124 j / 24
    expect(l1.getCell(9).value).toBe(50);
    const exp = await t.owner.query(
      `SELECT detail FROM system_logs WHERE action = 'export' AND resource_type = 'reports' AND user_id = $1`,
      [admin.id],
    );
    expect(exp.rows).toHaveLength(1);
    expect(exp.rows[0].detail.filters).toMatchObject({
      from: '2026-11-01',
      to: '2026-11-15',
      workflowId: wf,
    });
  });

  it('rentang terbalik ditolak; alur kerja yang tidak ada 404', async () => {
    const bad = await t.http
      .get('/api/reports/sla')
      .query({ from: '2026-11-15', to: '2026-11-01' })
      .set('Cookie', admin.cookie);
    expect(bad.status).toBe(422);
    const none = await t.http
      .get('/api/reports/sla')
      .query({ from: '2026-11-01', to: '2026-11-15', workflowId: '01900000-0000-7000-8000-000000000000' })
      .set('Cookie', admin.cookie);
    expect(none.status).toBe(404);
  });
});
