import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS } from '@pelacak/shared';
import {
  cancel,
  createProject,
  daysAgo,
  defaultChoice,
  getBoard,
  pause,
  prioritiesByLevel,
  staff,
  type Staff,
} from './board-helpers.js';
import { createUser, login, logRows, startApp, uniqueName, type TestApp } from './helpers.js';

let t: TestApp;
let s: Staff;
beforeAll(async () => {
  t = await startApp();
  s = await staff(t);
});
afterAll(() => t.close());

describe('GET /board', () => {
  it('urutan kartu: P2 terlewat, P1 aman, P3 aman, lalu yang dijeda', async () => {
    const [first, second, third] = prioritiesByLevel(s.master);
    // Dibuat dengan urutan acak supaya urutan hasil tidak kebetulan sama dengan urutan input.
    const paused = await createProject(t, s, { priorityId: first!.id, name: uniqueName('Dijeda') });
    const p3 = await createProject(t, s, { priorityId: third!.id, name: uniqueName('P3 aman') });
    const p2late = await createProject(t, s, {
      priorityId: second!.id,
      name: uniqueName('P2 terlewat'),
      startedAt: daysAgo(30),
    });
    const p1 = await createProject(t, s, { priorityId: first!.id, name: uniqueName('P1 aman') });
    await pause(t.owner, s.id, paused.packageId);

    const mine = [paused, p3, p2late, p1].map((x) => x.packageId);
    const items = (await getBoard(t, s)).items.filter((i) => mine.includes(i.packageId));
    expect(items.map((i) => i.packageId)).toEqual([
      p2late.packageId,
      p1.packageId,
      p3.packageId,
      paused.packageId,
    ]);
    expect(items.map((i) => i.slaStatus)).toEqual(['late', 'ok', 'ok', 'paused']);
    expect(items.map((i) => i.priorityLevel)).toEqual([
      second!.level,
      first!.level,
      third!.level,
      first!.level,
    ]);

    const late = items[0]!;
    expect(late.remainingSeconds).toBeLessThan(0);
    expect(late.usedSeconds).toBeGreaterThan(late.targetDays! * 86_400);
    expect(items[3]).toMatchObject({ isPaused: true, pauseReason: expect.any(String), dueAt: null });
  });

  it('paket yang lama tanpa kabar masuk "perlu di-follow up hari ini" sebagai perlu dikonfirmasi', async () => {
    const priority = prioritiesByLevel(s.master).find((p) => !p.requiresReason)!;
    const old = await createProject(t, s, { priorityId: priority.id, startedAt: daysAgo(30) });
    const fresh = await createProject(t, s, { priorityId: priority.id });
    const items = (await getBoard(t, s)).items;
    expect(items.find((i) => i.packageId === old.packageId)!.followupDue).toEqual({
      isScheduled: false,
      isStale: true,
    });
    expect(items.find((i) => i.packageId === fresh.packageId)!.followupDue).toBeNull();
  });

  it('paket batal hanya tampil lewat saringan status', async () => {
    const priority = prioritiesByLevel(s.master).find((p) => !p.requiresReason)!;
    const x = await createProject(t, s, { priorityId: priority.id });
    await cancel(t.owner, s.id, x.packageId);
    expect((await getBoard(t, s)).items.some((i) => i.packageId === x.packageId)).toBe(false);
    const cancelled = await getBoard(t, s, '?status=cancelled');
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.items.find((i) => i.packageId === x.packageId)).toMatchObject({
      outcome: 'cancelled',
      slaStatus: 'closed',
    });
    expect((await getBoard(t, s, '?status=completed')).items.some((i) => i.packageId === x.packageId)).toBe(
      false,
    );
    const bad = await t.http.get('/api/board?status=semua').set('Cookie', s.cookie);
    expect(bad.status).toBe(422);
  });

  it('mengubah nama tahap, warna pihak, dan menambah prioritas di database langsung terlihat', async () => {
    const priority = prioritiesByLevel(s.master).find((p) => !p.requiresReason)!;
    const { packageId } = await createProject(t, s, { priorityId: priority.id });
    const stage = defaultChoice(s.master).stages[0]!;
    const party = s.master.parties.find((p) => p.id === stage.defaultPartyId)!;
    const code = uniqueName('PX').slice(0, 12);
    try {
      await t.owner.query('UPDATE stages SET name = $2 WHERE id = $1', [stage.id, `${stage.name} (diubah)`]);
      await t.owner.query('UPDATE parties SET color = $2 WHERE id = $1', [party.id, '#123456']);
      await t.owner.query(
        `INSERT INTO priorities (code, name, level, guide_question, requires_reason) VALUES ($1, 'Uji tambahan', 99, 'Apakah ini uji?', false)`,
        [code],
      );

      const item = (await getBoard(t, s)).items.find((i) => i.packageId === packageId)!;
      expect(item.stageName).toBe(`${stage.name} (diubah)`);
      const cfg = (await t.http.get('/api/config').set('Cookie', s.cookie)).body;
      expect(cfg.master.stages.find((x: { id: string }) => x.id === stage.id).name).toBe(
        `${stage.name} (diubah)`,
      );
      expect(cfg.master.parties.find((x: { id: string }) => x.id === party.id).color).toBe('#123456');
      expect(cfg.master.priorities.map((p: { code: string }) => p.code)).toContain(code);
    } finally {
      await t.owner.query('UPDATE stages SET name = $2 WHERE id = $1', [stage.id, stage.name]);
      await t.owner.query('UPDATE parties SET color = $2 WHERE id = $1', [party.id, party.color]);
      await t.owner.query('UPDATE priorities SET is_active = false WHERE code = $1', [code]);
    }
  });

  it('butuh izin project.read, dan setiap baca tercatat satu baris', async () => {
    const nobody = await createUser(t.owner, { permissions: [] });
    const denied = await t.http.get('/api/board').set('Cookie', await login(t, nobody));
    expect(denied.status).toBe(403);

    const res = await t.http.get('/api/board').set('Cookie', s.cookie);
    expect(res.status).toBe(200);
    const rows = await logRows(t.owner, res.headers['x-request-id']);
    expect(rows).toEqual([
      expect.objectContaining({ log_class: 'read', action: 'read', user_id: s.id, http_path: '/api/board' }),
    ]);
  });
});

describe('GET /config', () => {
  it('data master hanya untuk yang sudah login', async () => {
    const anon = await t.http.get('/api/config');
    expect(anon.status).toBe(200);
    expect(anon.body.master).toBeUndefined();
    expect(Object.keys(s.master).sort()).toEqual(
      [
        'calendar',
        'channels',
        'contacts',
        'packageTypes',
        'parties',
        'priorities',
        'reasons',
        'settings',
        'slaTargets',
        'stages',
        'users',
        'vendors',
        'workflows',
      ].sort(),
    );
    expect(s.master.users.some((u) => u.id === s.id)).toBe(true);
  });

  it('pengguna yang wajib ganti password belum menerima data master', async () => {
    const u = await createUser(t.owner, { mustChangePassword: true, permissions: [PERMISSIONS.projectRead] });
    const res = await t.http.get('/api/config').set('Cookie', await login(t, u));
    expect(res.body.master).toBeUndefined();
  });
});
