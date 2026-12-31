import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS } from '@pelacak/shared';
import {
  createProject,
  daysAgo,
  defaultChoice,
  getBoard,
  prioritiesByLevel,
  staff,
  type Staff,
} from './board-helpers.js';
import { createUser, login, ORIGIN, uniqueName, startApp, type TestApp } from './helpers.js';

let t: TestApp;
let s: Staff;
beforeAll(async () => {
  t = await startApp();
  s = await staff(t);
});
afterAll(() => t.close());

const post = (path: string, body: unknown, cookie = s.cookie) =>
  t.http
    .post(path)
    .set('Cookie', cookie)
    .set('Origin', ORIGIN)
    .send(body as object);

function baseInput() {
  const { workflow, packageType } = defaultChoice(s.master);
  const notRequired = prioritiesByLevel(s.master).find((p) => !p.requiresReason)!;
  return {
    name: uniqueName('Project'),
    priorityId: notRequired.id,
    picId: s.id,
    packageTypeId: packageType.id,
    workflowId: workflow.id,
  };
}

async function eventsOf(packageId: string) {
  const r = await t.owner.query(
    `SELECT e.event_type, e.occurred_at, e.stage_id, e.party_id, e.sla_target_days, e.recorded_by, e.seq
     FROM project_events e WHERE e.package_id = $1 ORDER BY e.seq`,
    [packageId],
  );
  return r.rows;
}

describe('POST /projects', () => {
  it('membuat project, paket, kejadian created, dan transition pertama dalam satu transaksi', async () => {
    const input = {
      ...baseInput(),
      description: 'UPS 3 kVA',
      dueDate: '2027-01-29',
      estimatedValue: 12_500_000.5,
    };
    const res = await post('/api/projects', input);
    expect(res.status).toBe(201);
    const { projectId, packageId } = res.body;

    const project = (await t.owner.query('SELECT * FROM projects WHERE id = $1', [projectId])).rows[0];
    expect(project).toMatchObject({
      name: input.name,
      description: 'UPS 3 kVA',
      due_date: '2027-01-29',
      estimated_value: '12500000.50',
      pic_id: s.id,
      created_by: s.id,
    });
    const pkg = (
      await t.owner.query(
        'SELECT p.*, t.name AS type_name FROM packages p JOIN package_types t ON t.id = p.package_type_id WHERE p.id = $1',
        [packageId],
      )
    ).rows[0];
    expect(pkg.project_id).toBe(projectId);
    expect(pkg.name).toBe(pkg.type_name);

    const { stages } = defaultChoice(s.master);
    const first = stages[0]!;
    const events = await eventsOf(packageId);
    expect(events.map((e) => e.event_type)).toEqual(['created', 'transition']);
    expect(events[1]).toMatchObject({
      stage_id: first.id,
      party_id: first.defaultPartyId,
      recorded_by: s.id,
    });
    // Target SLA disalin database dari sla_policies saat tahap dimulai.
    const target = s.master.slaTargets.find(
      (x) =>
        x.priorityId === input.priorityId && x.stageId === first.id && x.partyId === first.defaultPartyId,
    );
    expect(events[1].sla_target_days).toBe(target?.targetDays ?? null);
    expect(events[0].occurred_at.getTime()).toBe(events[1].occurred_at.getTime());

    const board = await getBoard(t, s);
    expect(board.items.find((i) => i.packageId === packageId)).toMatchObject({
      projectName: input.name,
      stageId: first.id,
      partyId: first.defaultPartyId,
      rfNumbers: [],
    });
  });

  it('prioritas yang wajib alasan ditolak tanpa alasan, dan tidak ada yang tersimpan', async () => {
    const required = prioritiesByLevel(s.master).find((p) => p.requiresReason);
    expect(required, 'data awal punya prioritas yang wajib alasan').toBeDefined();
    const input = { ...baseInput(), priorityId: required!.id };
    for (const reason of [undefined, '', '   ']) {
      const res = await post('/api/projects', { ...input, priorityReason: reason });
      expect(res.status).toBe(422);
      expect(res.body.fields).toEqual({ priorityReason: expect.stringContaining('alasan') });
    }
    const n = await t.owner.query('SELECT count(*)::int AS n FROM projects WHERE name = $1', [input.name]);
    expect(n.rows[0].n).toBe(0);

    const ok = await post('/api/projects', { ...input, priorityReason: 'Server akademik mati' });
    expect(ok.status).toBe(201);
    const saved = await t.owner.query('SELECT priority_reason FROM projects WHERE id = $1', [
      ok.body.projectId,
    ]);
    expect(saved.rows[0].priority_reason).toBe('Server akademik mati');
  });

  it('isian wajib yang kosong dijelaskan per isian', async () => {
    const res = await post('/api/projects', { name: ' ' });
    expect(res.status).toBe(422);
    expect(Object.keys(res.body.fields).sort()).toEqual([
      'name',
      'packageTypeId',
      'picId',
      'priorityId',
      'workflowId',
    ]);
  });

  it('tanggal mulai bisa dimundurkan, tetapi tidak ke masa depan', async () => {
    const at = daysAgo(3);
    const { packageId } = await createProject(t, s, { priorityId: baseInput().priorityId, startedAt: at });
    const events = await eventsOf(packageId);
    // Database mencatat waktu kejadian sampai menit (0010).
    const minute = Math.floor(new Date(at).getTime() / 60_000) * 60_000;
    expect(events.map((e) => e.occurred_at.getTime())).toEqual([minute, minute]);

    const future = await post('/api/projects', {
      ...baseInput(),
      startedAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    expect(future.status).toBe(422);
    expect(future.body.fields).toHaveProperty('startedAt');
  });

  it('PIC yang tidak aktif ditolak', async () => {
    const inactive = await createUser(t.owner, { isActive: false });
    const res = await post('/api/projects', { ...baseInput(), picId: inactive.id });
    expect(res.status).toBe(422);
    expect(res.body.fields).toHaveProperty('picId');
  });

  it('tanpa izin project.write ditolak', async () => {
    const reader = await createUser(t.owner, { permissions: [PERMISSIONS.projectRead] });
    const res = await post('/api/projects', baseInput(), await login(t, reader));
    expect(res.status).toBe(403);
  });
});

describe('POST /projects/:id/packages', () => {
  it('paket baru di project yang sama, mulai dari tahap yang dipilih dengan pemegang bawaan tahap itu', async () => {
    const { projectId } = await createProject(t, s, { priorityId: baseInput().priorityId });
    const { workflow, stages } = defaultChoice(s.master);
    const stage = stages[stages.length - 2]!;
    const other = s.master.packageTypes.filter((p) => p.isActive)[1] ?? s.master.packageTypes[0]!;
    const res = await post(`/api/projects/${projectId}/packages`, {
      packageTypeId: other.id,
      workflowId: workflow.id,
      stageId: stage.id,
      name: 'Jasa instalasi',
    });
    expect(res.status).toBe(201);
    expect(res.body.projectId).toBe(projectId);
    const events = await eventsOf(res.body.packageId);
    expect(events.map((e) => e.event_type)).toEqual(['created', 'transition']);
    expect(events[1]).toMatchObject({ stage_id: stage.id, party_id: stage.defaultPartyId });

    // Nama yang sama di project yang sama ditolak dengan pesan yang jelas.
    const again = await post(`/api/projects/${projectId}/packages`, {
      packageTypeId: other.id,
      workflowId: workflow.id,
      stageId: stage.id,
      name: 'jasa INSTALASI',
    });
    expect(again.status).toBe(409);
    expect(again.body.message).toBe('Nama paket ini sudah ada di project ini.');
  });

  it('tahap dari alur kerja lain dan project yang tidak ada ditolak', async () => {
    const { projectId } = await createProject(t, s, { priorityId: baseInput().priorityId });
    const { workflow, packageType } = defaultChoice(s.master);
    const wrong = await post(`/api/projects/${projectId}/packages`, {
      packageTypeId: packageType.id,
      workflowId: workflow.id,
      stageId: '0190a8f2-1111-7000-8000-000000000000',
      name: 'Lain',
    });
    expect(wrong.status).toBe(422);
    expect(wrong.body.fields).toHaveProperty('stageId');

    const missing = await post('/api/projects/0190a8f2-1111-7000-8000-000000000000/packages', {
      packageTypeId: packageType.id,
      workflowId: workflow.id,
      stageId: defaultChoice(s.master).stages[0]!.id,
    });
    expect(missing.status).toBe(404);
  });
});
