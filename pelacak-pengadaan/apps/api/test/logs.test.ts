import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS, type ProjectLogPage, type SystemLogPage } from '@pelacak/shared';
import { createUser, login, randomIp, startApp, uniqueName, type TestApp } from './helpers.js';
import {
  detail,
  downloadWorkbook,
  followupBody,
  newPackage,
  now,
  PNG,
  send,
  worker,
  WORKER_PERMISSIONS,
} from './package-helpers.js';
import type { Staff } from './board-helpers.js';

let t: TestApp;
let s: Staff;
let auditor: Staff;

beforeAll(async () => {
  t = await startApp();
  s = await worker(t);
  auditor = await worker(t, [...WORKER_PERMISSIONS, PERMISSIONS.logSystemRead]);
});
afterAll(() => t.close());

async function projectLog(who: Staff, query: Record<string, string>): Promise<ProjectLogPage> {
  const r = await t.http.get('/api/logs/project').query(query).set('Cookie', who.cookie);
  if (r.status !== 200) throw new Error(`log project: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body as ProjectLogPage;
}
async function systemLog(who: Staff, query: Record<string, string>): Promise<SystemLogPage> {
  const r = await t.http.get('/api/logs/system').query(query).set('Cookie', who.cookie);
  if (r.status !== 200) throw new Error(`log sistem: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body as SystemLogPage;
}
const png = () => ({ name: 'bukti.png', content: PNG });

/** Paket dengan follow up, RF, vendor, lalu PO. Kejadian sebelum PO terbit tetap ketemu lewat nomor PO. */
async function packageWithPo() {
  const p = await newPackage(t, s, { name: uniqueName('Log PO') });
  const fu = await send(
    t,
    s,
    'post',
    `/packages/${p.packageId}/followups`,
    followupBody(s, { question: 'Sebelum PO?' }),
    {
      files: [png()],
    },
  );
  expect(fu.status).toBe(201);
  const rf = await send(t, s, 'post', `/packages/${p.packageId}/requisitions`, {
    number: `RF-LOG-${randomUUID().slice(0, 6)}`,
    submittedOn: '2026-12-01',
    occurredAt: now(),
  });
  expect(rf.status).toBe(201);
  const v = await send(t, s, 'post', `/packages/${p.packageId}/vendors`, {
    newVendorName: uniqueName('PT Log'),
    invitedOn: '2026-11-20',
  });
  expect(v.status).toBe(201);
  const d = await detail(t, s, p.packageId);
  const poNumber = `PO-LOG-${randomUUID().slice(0, 8)}`;
  const po = await send(t, s, 'post', `/packages/${p.packageId}/purchase-orders`, {
    requisitionId: rf.body.id,
    vendorId: d.vendors[0]!.vendorId,
    kind: 'PO',
    number: poNumber,
    issuedOn: '2026-12-10',
    occurredAt: now(),
  });
  expect(po.status).toBe(201);
  return { ...p, poNumber };
}

describe('log project', () => {
  it('mencari nomor PO menemukan seluruh riwayat paketnya, termasuk sebelum PO terbit', async () => {
    const p = await packageWithPo();
    const all = await t.owner.query<{ id: string }>(
      'SELECT id FROM project_events WHERE package_id = $1 ORDER BY occurred_at DESC, id DESC',
      [p.packageId],
    );
    const found = await projectLog(s, { q: p.poNumber.toLowerCase() });
    expect(found.total).toBe(all.rows.length);
    expect(found.rows.map((r) => r.id)).toEqual(all.rows.map((r) => r.id));
    const types = found.rows.map((r) => r.eventType);
    expect(types).toContain('created');
    expect(types).toContain('followup');
    const fu = found.rows.find((r) => r.eventType === 'followup')!;
    expect(fu.question).toBe('Sebelum PO?');
    expect(fu.response).toBe('answered');
    expect(fu.files).toBe('bukti.png');
    expect(fu.prevSeq).toBe(fu.seq - 1);
  });

  it('saringan jenis, pihak, pencatat, dan tanggal; dimuat bertahap tanpa baris ganda', async () => {
    const p = await packageWithPo();
    const q = p.poNumber;
    const fus = await projectLog(s, { q, kind: 'followup' });
    expect(fus.rows.every((r) => r.eventType === 'followup')).toBe(true);
    expect(fus.total).toBe(1);
    const docs = await projectLog(s, { q, kind: 'document' });
    expect(docs.rows.length).toBeGreaterThan(0);
    expect(docs.rows.every((r) => r.eventType === 'document')).toBe(true);

    const other = await worker(t);
    expect((await projectLog(s, { q, recordedBy: other.id })).total).toBe(0);
    expect((await projectLog(s, { q, recordedBy: s.id })).total).toBeGreaterThan(0);
    const party = (await projectLog(s, { q, kind: 'followup' })).rows[0]!.partyName!;
    const partyId = s.master.parties.find((x) => x.name === party)!.id;
    expect((await projectLog(s, { q, kind: 'followup', partyId })).total).toBe(1);

    const today = new Date().toISOString().slice(0, 10);
    expect((await projectLog(s, { q, to: '2020-01-01' })).total).toBe(0);
    expect((await projectLog(s, { q, from: '2020-01-01', to: '2099-01-01' })).total).toBe(
      (await projectLog(s, { q })).total,
    );
    const bad = await t.http
      .get('/api/logs/project')
      .query({ from: today, to: '2020-01-01' })
      .set('Cookie', s.cookie);
    expect(bad.status).toBe(422);
    expect(bad.body.fields.to).toMatch(/Tanggal awal/);

    const whole = await projectLog(s, { q });
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const pg: ProjectLogPage = await projectLog(s, { q, limit: '2', ...(cursor ? { cursor } : {}) });
      seen.push(...pg.rows.map((r) => r.id));
      cursor = pg.nextCursor;
    } while (cursor);
    expect(seen).toEqual(whole.rows.map((r) => r.id));
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('% dan _ di kata pencarian dicari apa adanya', async () => {
    const r = await projectLog(s, { q: `%_${randomUUID()}` });
    expect(r.total).toBe(0);
  });

  it('ekspor Excel mengikuti saringan, terbuka benar, dan tercatat sebagai ekspor', async () => {
    const p = await packageWithPo();
    const shown = await projectLog(s, { q: p.poNumber });
    const res = await downloadWorkbook(t, s, '/logs/project/export', { q: p.poNumber });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(res.headers['content-disposition']).toMatch(
      /attachment; filename="log-project-\d{4}-\d{2}-\d{2}\.xlsx"/,
    );
    const wb = res.book;
    const ws = wb.getWorksheet('Log project')!;
    expect(ws.rowCount).toBe(shown.total + 1);
    expect(ws.getRow(1).getCell(1).value).toBe('Waktu kejadian');
    const values = ws.getColumn(4).values.slice(2);
    expect(values.every((v) => typeof v === 'string' && v.length > 0)).toBe(true);
    expect(ws.getRow(2).getCell(1).value).toBeInstanceOf(Date);
    const types = ws.getColumn(3).values.slice(2);
    expect(types).toContain('Follow up');

    const logs = await t.owner.query(
      `SELECT log_class, action, resource_type, detail FROM system_logs
       WHERE user_id = $1 AND http_path = '/api/logs/project/export' ORDER BY occurred_at`,
      [s.id],
    );
    expect(logs.rows).toHaveLength(1);
    expect(logs.rows[0]).toMatchObject({
      log_class: 'write',
      action: 'export',
      resource_type: 'logs.project',
      detail: { rows: shown.total, filters: { q: p.poNumber, kind: 'all' } },
    });
  });
});

describe('log sistem', () => {
  it('hanya untuk log.system.read; login gagal ditemukan lewat username yang dicoba', async () => {
    expect((await t.http.get('/api/logs/system').set('Cookie', s.cookie)).status).toBe(403);
    expect((await t.http.get('/api/logs/system/export').set('Cookie', s.cookie)).status).toBe(403);
    const ghost = uniqueName('tidak-ada');
    const fail = await t.http
      .post('/api/auth/login')
      .set('Origin', 'http://aplikasi.uji')
      .set('X-Forwarded-For', randomIp())
      .send({ username: ghost, password: 'salah-sekali-123' });
    expect(fail.status).toBe(401);
    const r = await systemLog(auditor, { q: ghost, kind: 'login' });
    expect(r.total).toBe(1);
    expect(r.rows[0]).toMatchObject({ action: 'login', outcome: 'failed', actorLabel: ghost });
    expect(r.rows[0]!.detail).toEqual({ reason: 'wrong_credentials' });
    expect((await systemLog(auditor, { q: ghost, kind: 'login', outcome: 'success' })).total).toBe(0);
  });

  it('write dari database membawa kolom yang berubah; read membawa nama data yang dibaca', async () => {
    const u = await createUser(t.owner, { permissions: [PERMISSIONS.projectRead] });
    const cookie = await login(t, u);
    const p = await newPackage(t, s, { name: uniqueName('Log sistem') });
    expect((await t.http.get(`/api/packages/${p.packageId}`).set('Cookie', cookie)).status).toBe(200);
    const reads = await systemLog(auditor, { userId: u.id, kind: 'read' });
    const read = reads.rows.find((r) => r.resourceId === p.packageId)!;
    expect(read.resourceType).toBe('packages');
    expect(read.resourceName).toContain('Log sistem');
    expect(read.httpPath).toBe(`/api/packages/${p.packageId}`);

    const d = await detail(t, s, p.packageId);
    const renamed = await send(t, s, 'patch', `/projects/${p.projectId}`, {
      name: uniqueName('Nama baru'),
      updatedAt: d.projectUpdatedAt,
    });
    expect(renamed.status).toBe(200);
    const writes = await systemLog(auditor, { userId: s.id, kind: 'write' });
    const upd = writes.rows.find((r) => r.resourceType === 'projects' && r.action === 'update')!;
    expect(upd.source).toBe('database');
    expect(upd.changes!.map((c) => c.field)).toContain('name');
    expect(upd.changes!.some((c) => c.field === 'updated_at')).toBe(false);
  });

  it('dimuat bertahap dan diekspor dengan saringan yang sama', async () => {
    const first = await systemLog(auditor, { userId: auditor.id, limit: '3' });
    expect(first.rows).toHaveLength(3);
    expect(first.nextCursor).toBeTruthy();
    const second = await systemLog(auditor, { userId: auditor.id, limit: '3', cursor: first.nextCursor! });
    expect(second.rows.map((r) => r.id)).not.toContain(first.rows[0]!.id);
    expect(second.rows[0]!.occurredAt <= first.rows[2]!.occurredAt).toBe(true);
    const bad = await t.http.get('/api/logs/system').query({ cursor: 'rusak' }).set('Cookie', auditor.cookie);
    expect(bad.status).toBe(422);

    const res = await downloadWorkbook(t, auditor, '/logs/system/export', {
      kind: 'login',
      userId: auditor.id,
    });
    expect(res.status).toBe(200);
    const wb = res.book;
    const ws = wb.getWorksheet('Log sistem')!;
    // Satu login (saat worker dibuat).
    expect(ws.rowCount).toBe(2);
    expect(ws.getRow(2).getCell(3).value).toBe('Login');
    expect(ws.getRow(2).getCell(6).value).toBe('Berhasil');
  });
});
