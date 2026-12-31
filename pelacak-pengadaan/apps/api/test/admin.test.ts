import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PERMISSIONS,
  type CalendarPage,
  type GeneralPage,
  type MasterPage,
  type PriorityRow,
  type RolePage,
  type SaveResult,
  type SlaPage,
  type StagePage,
  type UserPage,
  type VendorPage,
} from '@pelacak/shared';
import { cookieFrom, createUser, login, ORIGIN, startApp, uniqueName, type TestApp } from './helpers.js';
import { followupBody, now, PNG, send, worker } from './package-helpers.js';
import type { Staff } from './board-helpers.js';

let t: TestApp;
let admin: Staff;
let staff: Staff;
const ALL = Object.values(PERMISSIONS);

beforeAll(async () => {
  t = await startApp();
  admin = await worker(t, ALL);
  staff = await worker(t);
});
// Satu database untuk semua file uji: data master uji dinonaktifkan lagi supaya pilihan bawaan uji lain
// (alur kerja aktif pertama, prioritas menurut level) tetap sama. Tidak dihapus, sesuai aturan.
const made = { workflows: [] as string[], priorities: [] as string[], channels: [] as string[] };
afterAll(async () => {
  for (const [table, ids] of Object.entries(made))
    if (ids.length)
      await t.owner.query(`UPDATE ${table} SET is_active = false WHERE id = ANY($1::uuid[])`, [ids]);
  await t.close();
});

async function get<T>(s: Staff, path: string): Promise<T> {
  const r = await t.http.get(`/api/admin${path}`).set('Cookie', s.cookie);
  if (r.status !== 200) throw new Error(`${path}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body as T;
}
async function save<T>(s: Staff, path: string, body: unknown, status = 200): Promise<SaveResult<T>> {
  const r = await send(t, s, 'post', `/admin${path}`, body);
  if (r.status !== status) throw new Error(`${path}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body as SaveResult<T>;
}
const config = async (s: Staff) => (await t.http.get('/api/config').set('Cookie', s.cookie)).body.master;

/** Alur kerja sendiri untuk uji ini, supaya tahap seed yang dipakai uji lain tidak berubah. */
async function newWorkflow(): Promise<{ id: string; stages: StagePage }> {
  const name = uniqueName('Alur');
  const m = await save<MasterPage>(admin, '/master', { workflows: [{ name, isActive: true }] });
  const wf = m.page.workflows.find((w) => w.name === name)!;
  made.workflows.push(wf.id);
  const parties = (await get<MasterPage>(admin, '/master')).parties.filter((p) => p.isActive && !p.deleted);
  const internal = parties.find((p) => p.isInternal)!;
  const outside = parties.find((p) => !p.isInternal)!;
  const r = await save<StagePage>(admin, '/stages', {
    workflowId: wf.id,
    rows: [
      {
        name: 'Satu',
        position: 1,
        defaultPartyId: internal.id,
        evidenceRequired: false,
        requiresDocument: null,
        isActive: true,
      },
      {
        name: 'Dua',
        position: 2,
        defaultPartyId: outside.id,
        evidenceRequired: false,
        requiresDocument: null,
        isActive: true,
      },
    ],
  });
  return { id: wf.id, stages: r.page };
}

describe('izin', () => {
  it('staf tanpa admin.manage ditolak; user.manage saja hanya membuka pengguna dan role', async () => {
    expect((await t.http.get('/api/admin/sla').set('Cookie', staff.cookie)).status).toBe(403);
    const um = await worker(t, [PERMISSIONS.projectRead, PERMISSIONS.userManage]);
    expect((await t.http.get('/api/admin/users').set('Cookie', um.cookie)).status).toBe(200);
    expect((await t.http.get('/api/admin/roles').set('Cookie', um.cookie)).status).toBe(200);
    expect((await t.http.get('/api/admin/settings').set('Cookie', um.cookie)).status).toBe(404);
    expect((await t.http.get('/api/admin/general').set('Cookie', um.cookie)).status).toBe(403);
    const r = await send(t, staff, 'post', '/admin/priorities', { rows: [] });
    expect(r.status).toBe(403);
  });
});

describe('menambah prioritas, tahap, dan kanal lewat admin lalu memakainya', () => {
  it('P baru, tahap baru, kanal baru langsung bisa dipakai project, perpindahan, dan follow up', async () => {
    const code = `T${Math.floor(Math.random() * 9000 + 1000)}`;
    const before = await get<PriorityRow[]>(admin, '/priorities');
    const pr = await save<PriorityRow[]>(admin, '/priorities', {
      rows: [
        {
          code: code.toLowerCase(),
          name: 'Uji tingkat',
          guideQuestion: 'Untuk uji?',
          guideExample: null,
          requiresReason: false,
          isActive: true,
        },
      ],
    });
    expect(pr.changed).toBe(1);
    const added = pr.page.find((p) => p.code === code)!;
    made.priorities.push(added.id);
    expect(added.level).toBe(Math.max(...before.filter((p) => !p.deleted).map((p) => p.level)) + 1);

    const wf = await newWorkflow();
    const parties = (await get<MasterPage>(admin, '/master')).parties.filter((p) => p.isActive && !p.deleted);
    // Tahap baru disisipkan di tengah: nomor urut diubah sekaligus dalam satu Simpan.
    const [one, two] = wf.stages.rows;
    const st = await save<StagePage>(admin, '/stages', {
      workflowId: wf.id,
      rows: [
        { ...one },
        { ...two, position: 3 },
        {
          name: 'Sisipan',
          position: 2,
          defaultPartyId: parties.find((p) => !p.isInternal)!.id,
          evidenceRequired: false,
          requiresDocument: null,
          isActive: true,
        },
      ],
    });
    expect(st.page.rows.filter((r) => !r.deleted).map((r) => r.name)).toEqual(['Satu', 'Sisipan', 'Dua']);

    const chName = uniqueName('Kanal');
    const ch = await save<MasterPage>(admin, '/master', {
      channels: [{ name: chName, needsWrittenSummary: true, isActive: true }],
    });
    const channel = ch.page.channels.find((c) => c.name === chName)!;
    made.channels.push(channel.id);

    const m = await config(staff);
    expect(m.priorities.some((p: { id: string }) => p.id === added.id)).toBe(true);
    const created = await send(t, staff, 'post', '/projects', {
      name: uniqueName('Project P baru'),
      priorityId: added.id,
      picId: staff.id,
      packageTypeId: m.packageTypes.find((x: { isActive: boolean }) => x.isActive).id,
      workflowId: wf.id,
    });
    expect(created.status).toBe(201);
    const pkg = created.body.packageId as string;
    const sisipan = st.page.rows.find((r) => r.name === 'Sisipan')!;
    const mv = await send(t, staff, 'post', `/packages/${pkg}/transitions`, {
      kind: 'move',
      stageId: sisipan.id,
      partyId: sisipan.defaultPartyId,
      occurredAt: now(),
    });
    expect(mv.status).toBe(201);
    const fu = await send(
      t,
      staff,
      'post',
      `/packages/${pkg}/followups`,
      followupBody(staff, { channelId: channel.id }),
      {
        files: [{ name: 'bukti.png', content: PNG }],
      },
    );
    expect(fu.status).toBe(201);
    const board = await t.http.get(`/api/packages/${pkg}`).set('Cookie', staff.cookie);
    expect(board.body.stageName).toBe('Sisipan');
    expect(board.body.priorityCode).toBe(code);
  });
});

describe('SLA', () => {
  it('mengubah target tidak mengubah tahap yang sedang berjalan; tahap berikutnya memakai angka baru', async () => {
    const wf = await newWorkflow();
    const [one, two] = wf.stages.rows;
    const sla = await get<SlaPage>(admin, `/sla?workflowId=${wf.id}`);
    expect(sla.rows.map((r) => r.stageName)).toEqual(['Satu', 'Dua']);
    // Alur baru belum punya target sama sekali: semua kombinasi terhitung kekurangan.
    expect(sla.gaps).toBe(sla.rows.length * sla.priorities.length);
    const easy = (await config(staff)).priorities.find(
      (p: { isActive: boolean; requiresReason: boolean }) => p.isActive && !p.requiresReason,
    );
    const pr = sla.priorities.find((p) => p.id === easy.id)!;
    const setTargets = async (page: SlaPage, days: number) =>
      save<SlaPage>(admin, '/sla', {
        workflowId: wf.id,
        rows: page.rows.map((r) => ({
          stageId: r.stageId,
          partyId: r.partyId,
          warningPct: 70,
          isActive: true,
          cells: [
            { priorityId: pr.id, id: r.cells[pr.id]?.id, version: r.cells[pr.id]?.version, targetDays: days },
          ],
        })),
      });
    const first = await setTargets(sla, 4);
    expect(first.page.gaps).toBe(sla.gaps - sla.rows.length);

    const created = await send(t, staff, 'post', '/projects', {
      name: uniqueName('Project SLA'),
      priorityId: pr.id,
      picId: staff.id,
      packageTypeId: (await config(staff)).packageTypes.find((x: { isActive: boolean }) => x.isActive).id,
      workflowId: wf.id,
    });
    const pkg = created.body.packageId as string;
    const target = async () =>
      (await t.http.get(`/api/packages/${pkg}`).set('Cookie', staff.cookie)).body.targetDays;
    expect(await target()).toBe(4);

    await setTargets(first.page, 9);
    expect(await target()).toBe(4);

    await send(t, staff, 'post', `/packages/${pkg}/transitions`, {
      kind: 'move',
      stageId: two!.id,
      partyId: two!.defaultPartyId,
      occurredAt: now(),
    });
    expect(await target()).toBe(9);
    expect(one).toBeDefined();
  });

  it('dua admin menyimpan dari halaman yang sama: yang kedua ditolak dan diminta memuat ulang', async () => {
    const wf = await newWorkflow();
    const page = await get<SlaPage>(admin, `/sla?workflowId=${wf.id}`);
    const pr = page.priorities[0]!;
    const body = (days: number, p: SlaPage) => ({
      workflowId: wf.id,
      rows: [
        {
          stageId: p.rows[0]!.stageId,
          partyId: p.rows[0]!.partyId,
          warningPct: 80,
          isActive: true,
          cells: [
            {
              priorityId: pr.id,
              id: p.rows[0]!.cells[pr.id]?.id,
              version: p.rows[0]!.cells[pr.id]?.version,
              targetDays: days,
            },
          ],
        },
      ],
    });
    const saved = await save<SlaPage>(admin, '/sla', body(3, page));
    const a = await send(t, admin, 'post', '/admin/sla', body(5, saved.page));
    expect(a.status).toBe(200);
    const b = await send(t, admin, 'post', '/admin/sla', body(6, saved.page));
    expect(b.status).toBe(409);
    expect(b.body.message).toMatch(/Muat ulang halaman/);
    const now2 = await get<SlaPage>(admin, `/sla?workflowId=${wf.id}`);
    expect(now2.rows[0]!.cells[pr.id]!.targetDays).toBe(5);
  });
});

describe('hapus, nonaktif, dan pulihkan', () => {
  it('tahap yang pernah dipakai hanya bisa dinonaktifkan; yang belum pernah dipakai bisa dihapus lalu dipulihkan', async () => {
    const wf = await newWorkflow();
    const [one, two] = wf.stages.rows;
    const m = await config(staff);
    await send(t, staff, 'post', '/projects', {
      name: uniqueName('Project hapus'),
      priorityId: m.priorities.find(
        (p: { isActive: boolean; requiresReason: boolean }) => p.isActive && !p.requiresReason,
      ).id,
      picId: staff.id,
      packageTypeId: m.packageTypes.find((x: { isActive: boolean }) => x.isActive).id,
      workflowId: wf.id,
    });
    const page = await get<StagePage>(admin, `/stages?workflowId=${wf.id}`);
    const used = page.rows.find((r) => r.id === one!.id)!;
    expect(used.everUsed).toBe(true);
    expect(used.activeUse).toBe(1);
    const del = await send(t, admin, 'post', '/admin/stages', {
      workflowId: wf.id,
      rows: [{ ...used, deleted: true }],
    });
    expect(del.status).toBe(422);
    expect(del.body.fields['rows.0.deleted']).toMatch(/hanya bisa dinonaktifkan/);

    const unused = page.rows.find((r) => r.id === two!.id)!;
    const d = await save<StagePage>(admin, '/stages', {
      workflowId: wf.id,
      rows: [{ ...unused, deleted: true }],
    });
    const gone = d.page.rows.find((r) => r.id === unused.id)!;
    expect(gone.deleted).toBe(true);
    const r = await save<StagePage>(admin, '/stages', {
      workflowId: wf.id,
      rows: [{ ...gone, deleted: false }],
    });
    expect(r.page.rows.find((x) => x.id === unused.id)!.deleted).toBe(false);
    const log = await t.owner.query(
      `SELECT action FROM system_logs WHERE resource_type = 'stages' AND resource_id = $1 AND log_class = 'write' ORDER BY occurred_at`,
      [unused.id],
    );
    expect(log.rows.map((x) => x.action)).toEqual(['insert', 'soft_delete', 'restore']);
  });

  it('nama ganda di satu kiriman ditolak di isiannya; alasan mundur tidak bisa menghentikan SLA', async () => {
    const name = uniqueName('Jenis');
    const dup = await send(t, admin, 'post', '/admin/master', {
      packageTypes: [
        { name, isActive: true },
        { name: name.toUpperCase(), isActive: true },
      ],
    });
    expect(dup.status).toBe(422);
    expect(dup.body.fields['packageTypes.1.name']).toBe('Nama ini dipakai dua kali.');
    const bad = await send(t, admin, 'post', '/admin/master', {
      reasons: [{ name: uniqueName('Mundur'), kind: 'return', pausesSla: true, isActive: true }],
    });
    expect(bad.status).toBe(422);
    expect(bad.body.fields['reasons.0.pausesSla']).toMatch(/Hanya alasan tunda/);
  });
});

describe('vendor, kontak, dan role', () => {
  it('vendor dan kontaknya tersimpan; vendor yang masih punya kontak tidak bisa dihapus; role baru dengan izinnya', async () => {
    const name = uniqueName('PT Uji');
    const v = await save<VendorPage>(admin, '/vendors', {
      vendors: [{ name, phone: '0812', email: 'a@b.co', address: null, note: null, isActive: true }],
    });
    const vendor = v.page.vendors.find((x) => x.name === name)!;
    const outside = v.page.parties.find((p) => !p.isInternal && p.isActive)!;
    const bad = await send(t, admin, 'post', '/admin/vendors', {
      contacts: [
        {
          name: 'Pak Uji',
          partyId: outside.id,
          vendorId: null,
          phone: null,
          email: 'bukan email',
          isActive: true,
        },
      ],
    });
    expect(bad.status).toBe(422);
    expect(bad.body.fields['contacts.0.email']).toBe('Format email tidak valid.');
    const c = await save<VendorPage>(admin, '/vendors', {
      contacts: [
        {
          name: `Kontak ${name}`,
          partyId: outside.id,
          vendorId: vendor.id,
          phone: null,
          email: null,
          isActive: true,
        },
      ],
    });
    const contact = c.page.contacts.find((x) => x.name === `Kontak ${name}`)!;
    expect(contact.vendorId).toBe(vendor.id);
    const v2 = c.page.vendors.find((x) => x.id === vendor.id)!;
    const del = await send(t, admin, 'post', '/admin/vendors', { vendors: [{ ...v2, deleted: true }] });
    expect(del.status).toBe(422);
    expect(del.body.fields['vendors.0.deleted']).toMatch(/hanya bisa dinonaktifkan/);
    // Kontak yang belum pernah dipakai boleh dihapus; setelah itu vendornya juga.
    const gone = await save<VendorPage>(admin, '/vendors', { contacts: [{ ...contact, deleted: true }] });
    expect(gone.page.contacts.find((x) => x.id === contact.id)!.deleted).toBe(true);
    const v3 = gone.page.vendors.find((x) => x.id === vendor.id)!;
    const vgone = await save<VendorPage>(admin, '/vendors', { vendors: [{ ...v3, deleted: true }] });
    expect(vgone.page.vendors.find((x) => x.id === vendor.id)!.deleted).toBe(true);

    const roleName = uniqueName('Role');
    const r = await save<RolePage>(admin, '/roles', {
      rows: [{ name: roleName, permissions: [PERMISSIONS.projectRead, PERMISSIONS.followupWrite] }],
    });
    const role = r.page.rows.find((x) => x.name === roleName)!;
    expect(role.permissions).toEqual([PERMISSIONS.followupWrite, PERMISSIONS.projectRead].sort());
    const unknown = await send(t, admin, 'post', '/admin/roles', {
      rows: [{ ...role, permissions: ['tidak.ada'] }],
    });
    expect(unknown.status).toBe(422);
    const less = await save<RolePage>(admin, '/roles', {
      rows: [{ ...role, permissions: [PERMISSIONS.projectRead] }],
    });
    expect(less.page.rows.find((x) => x.id === role.id)!.permissions).toEqual([PERMISSIONS.projectRead]);
  });
});

describe('kalender dan pengaturan', () => {
  it('hari libur baru dan hari kerja tersimpan; semua hari nonaktif ditolak', async () => {
    const cal = await get<CalendarPage>(admin, '/calendar');
    const day = `2031-0${Math.floor(Math.random() * 9 + 1)}-1${Math.floor(Math.random() * 9)}`;
    const r = await save<CalendarPage>(admin, '/calendar', {
      holidays: [{ day, name: 'Libur uji', kind: 'campus' }],
      workDays: [],
    });
    expect(r.page.holidays.some((h) => h.day === day && h.kind === 'campus')).toBe(true);
    const none = await send(t, admin, 'post', '/admin/calendar', {
      holidays: [],
      workDays: cal.workDays.map((d) => ({ ...d, isWorking: false })),
    });
    expect(none.status).toBe(422);
    expect(none.body.message).toMatch(/minimal satu hari kerja/);
  });

  it('pengaturan diperiksa per kunci; nilai benar tersimpan dan versi lama ditolak', async () => {
    const page = await get<GeneralPage>(admin, '/general');
    const time = page.settings.find((s) => s.key === 'reminder.time')!;
    const bad = await send(t, admin, 'post', '/admin/settings', { rows: [{ ...time, value: '7 pagi' }] });
    expect(bad.status).toBe(422);
    expect(bad.body.fields['rows.0.value']).toBe('Tulis jam dengan format 07:00.');
    const tz = page.settings.find((s) => s.key === 'app.timezone')!;
    const badTz = await send(t, admin, 'post', '/admin/settings', { rows: [{ ...tz, value: 'Bulan/Mars' }] });
    expect(badTz.body.fields['rows.0.value']).toMatch(/Zona waktu tidak dikenal/);
    const ok = await save<GeneralPage>(admin, '/settings', { rows: [{ ...time, value: '06:30' }] });
    expect(ok.page.settings.find((s) => s.key === 'reminder.time')!.value).toBe('06:30');
    const old = await send(t, admin, 'post', '/admin/settings', { rows: [{ ...time, value: '07:00' }] });
    expect(old.status).toBe(409);
    const back = ok.page.settings.find((s) => s.key === 'reminder.time')!;
    await save<GeneralPage>(admin, '/settings', { rows: [{ ...back, value: time.value }] });
  });

  it('keadaan backup dibaca dari catatan backup.sh', async () => {
    await t.owner.query(
      `INSERT INTO system_logs (log_class, source, action, outcome, detail)
       VALUES ('write', 'worker', 'job', 'success', '{"job":"backup","name":"20990101T000000Z","note":"uji","earliest":"20981201T000000Z"}')`,
    );
    const s = await get<GeneralPage>(admin, '/general');
    expect(s.backup.lastSuccessName).toBe('20990101T000000Z');
    expect(s.backup.earliest).toBe('20981201T000000Z');
    expect(s.backup.backupStale).toBe(false);
    expect(s.version.version).toBeTruthy();
    const st = await get<GeneralPage['backup']>(admin, '/status');
    expect(st.lastSuccessName).toBe('20990101T000000Z');
  });
});

describe('pengguna dan admin terakhir', () => {
  let others: string[] = [];
  beforeAll(async () => {
    // Uji lain di database bersama juga membuat pengguna dengan semua izin. Mereka dinonaktifkan
    // sementara supaya admin uji ini benar-benar satu-satunya, lalu dipulihkan di akhir.
    const r = await t.owner.query<{ id: string }>(
      `SELECT DISTINCT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id AND ur.deleted_at IS NULL
       JOIN role_permissions rp ON rp.role_id = ur.role_id AND rp.deleted_at IS NULL
       JOIN permissions p ON p.id = rp.permission_id AND p.code = 'user.manage'
       WHERE u.is_active AND u.deleted_at IS NULL AND u.id <> $1`,
      [admin.id],
    );
    others = r.rows.map((x) => x.id);
    if (others.length)
      await t.owner.query(`UPDATE users SET is_active = false WHERE id = ANY($1::uuid[])`, [others]);
  });
  afterAll(async () => {
    if (others.length)
      await t.owner.query(`UPDATE users SET is_active = true WHERE id = ANY($1::uuid[])`, [others]);
  });

  const row = (page: UserPage, id: string) => page.rows.find((r) => r.id === id)!;
  const plainRole = async () => {
    const roles = await get<RolePage>(admin, '/roles');
    return roles.rows.find((r) => !r.deleted && !r.permissions.includes(PERMISSIONS.userManage))!;
  };

  it('admin terakhir tidak bisa menonaktifkan diri, tidak bisa melepas role adminnya, dan izinnya tidak bisa dicabut', async () => {
    const page = await get<UserPage>(admin, '/users');
    const me = row(page, admin.id);
    expect(me.isSelf).toBe(true);
    const off = await send(t, admin, 'post', '/admin/users', { rows: [{ ...me, isActive: false }] });
    expect(off.status).toBe(422);
    expect(off.body.fields['rows.0.isActive']).toMatch(/akun sendiri/);

    const plain = await plainRole();
    const demote = await send(t, admin, 'post', '/admin/users', { rows: [{ ...me, roleId: plain.id }] });
    expect(demote.status).toBe(422);
    expect(demote.body.message).toMatch(/minimal satu admin aktif/);

    const roles = await get<RolePage>(admin, '/roles');
    const mine = roles.rows.find((r) => r.id === me.roleId)!;
    const strip = await send(t, admin, 'post', '/admin/roles', {
      rows: [{ ...mine, permissions: mine.permissions.filter((c) => c !== PERMISSIONS.userManage) }],
    });
    expect(strip.status).toBe(422);
    expect(strip.body.message).toMatch(/minimal satu admin aktif/);

    const after = await get<RolePage>(admin, '/roles');
    expect(after.rows.find((r) => r.id === mine.id)!.permissions).toContain(PERMISSIONS.userManage);
  });

  it('pengguna baru wajib ganti password; dinonaktifkan = sesinya berakhir; dengan admin kedua, admin pertama boleh turun', async () => {
    const roles = await get<RolePage>(admin, '/roles');
    const myRole = row(await get<UserPage>(admin, '/users'), admin.id).roleId;
    const adminRole = roles.rows.find((r) => r.id === myRole)!;
    const username = uniqueName('baru').toLowerCase();
    const short = await send(t, admin, 'post', '/admin/users', {
      rows: [{ name: 'Baru', username, roleId: adminRole.id, isActive: true, password: 'pendek' }],
    });
    expect(short.status).toBe(422);
    expect(short.body.fields['rows.0.password']).toMatch(/paling sedikit/);
    const created = await save<UserPage>(admin, '/users', {
      rows: [
        {
          name: 'Admin kedua',
          username,
          roleId: adminRole.id,
          isActive: true,
          password: 'password-awal-123',
        },
      ],
    });
    const second = created.page.rows.find((r) => r.username === username)!;
    expect(second.mustChangePassword).toBe(true);
    expect(second.permissions).toContain(PERMISSIONS.userManage);

    const first = await login(t, { username, password: 'password-awal-123' });
    // Sebelum mengganti password awal, pengguna baru belum bisa memakai izinnya.
    expect((await t.http.get('/api/admin/users').set('Cookie', first)).status).toBe(403);
    const changed = await t.http
      .post('/api/auth/password')
      .set('Cookie', first)
      .set('Origin', ORIGIN)
      .send({ currentPassword: 'password-awal-123', newPassword: 'password-kedua-456' });
    expect(changed.status).toBe(200);
    const cookie = cookieFrom(changed.headers['set-cookie']);

    // Admin pertama turun jadi role biasa: boleh, karena admin kedua aktif.
    const me = row(created.page, admin.id);
    const plain = await plainRole();
    const down = await save<UserPage>(admin, '/users', { rows: [{ ...me, roleId: plain.id }] });
    expect(row(down.page, admin.id).roleId).toBe(plain.id);

    // Admin kedua menaikkan admin pertama lagi, lalu admin pertama menonaktifkan admin kedua.
    const s2: Staff = { id: second.id, cookie, master: admin.master };
    const up = await send(t, s2, 'post', '/admin/users', {
      rows: [{ ...row(down.page, admin.id), roleId: adminRole.id }],
    });
    expect(up.status).toBe(200);
    const page = await get<UserPage>(admin, '/users');
    const off = await save<UserPage>(admin, '/users', {
      rows: [{ ...row(page, second.id), isActive: false }],
    });
    expect(row(off.page, second.id).isActive).toBe(false);
    expect((await t.http.get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
  });

  it('password yang diatur ulang admin wajib diganti saat login berikutnya', async () => {
    const u = await createUser(t.owner, { permissions: [PERMISSIONS.projectRead] });
    const cookie = await login(t, u);
    const page = await get<UserPage>(admin, '/users');
    await save<UserPage>(admin, '/users', { rows: [{ ...row(page, u.id), password: 'password-baru-456' }] });
    expect((await t.http.get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
    const fresh = await login(t, { username: u.username, password: 'password-baru-456' });
    const me = await t.http.get('/api/auth/me').set('Cookie', fresh);
    expect(me.body.mustChangePassword).toBe(true);
  });
});
