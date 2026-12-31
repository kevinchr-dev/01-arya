import type pg from 'pg';
import { PERMISSIONS, type Board, type MasterData } from '@pelacak/shared';
import { createUser, login, ORIGIN, uniqueName, type TestApp } from './helpers.js';

export interface Staff {
  id: string;
  cookie: string;
  master: MasterData;
}

/** Pengguna dengan izin baca dan tulis project, beserta data master yang ia terima dari GET /config. */
export async function staff(t: TestApp): Promise<Staff> {
  const u = await createUser(t.owner, { permissions: [PERMISSIONS.projectRead, PERMISSIONS.projectWrite] });
  const cookie = await login(t, u);
  const res = await t.http.get('/api/config').set('Cookie', cookie);
  if (!res.body.master) throw new Error('config tanpa data master');
  return { id: u.id, cookie, master: res.body.master as MasterData };
}

/** Prioritas aktif, diurutkan dari level paling mendesak. Uji memilih lewat level, bukan lewat kode. */
export function prioritiesByLevel(m: MasterData) {
  return m.priorities.filter((p) => p.isActive).sort((a, b) => a.level - b.level);
}

export function defaultChoice(m: MasterData) {
  const workflow = m.workflows.find((w) => w.isActive && m.stages.some((s) => s.workflowId === w.id))!;
  const stages = m.stages
    .filter((s) => s.workflowId === workflow.id && s.isActive)
    .sort((a, b) => a.position - b.position);
  const packageType = m.packageTypes.find((p) => p.isActive)!;
  return { workflow, stages, packageType };
}

export async function createProject(
  t: TestApp,
  s: Staff,
  over: Record<string, unknown> & { priorityId: string },
): Promise<{ projectId: string; packageId: string }> {
  const { workflow, packageType } = defaultChoice(s.master);
  const priority = s.master.priorities.find((p) => p.id === over.priorityId)!;
  const res = await t.http
    .post('/api/projects')
    .set('Cookie', s.cookie)
    .set('Origin', ORIGIN)
    .send({
      name: uniqueName('Project'),
      picId: s.id,
      packageTypeId: packageType.id,
      workflowId: workflow.id,
      ...(priority.requiresReason ? { priorityReason: 'Layanan berhenti' } : {}),
      ...over,
    });
  if (res.status !== 201) throw new Error(`gagal membuat project: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

export function daysAgo(n: number): string {
  return new Date(Date.now() - n * 86_400_000).toISOString();
}

/** Menulis kejadian lewat akun pemilik dengan app.user_id terisi, untuk keadaan yang UI-nya baru ada di tahap 4. */
export async function asUser<T>(
  owner: pg.Pool,
  userId: string,
  sql: string,
  params: unknown[],
): Promise<T[]> {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.user_id', $1, true)", [userId]);
    const r = await c.query(sql, params);
    await c.query('COMMIT');
    return r.rows as T[];
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}

/** Menunda paket dengan alasan yang menghentikan SLA (dipilih lewat penanda pauses_sla, bukan nama). */
export function pause(owner: pg.Pool, userId: string, packageId: string) {
  return asUser(
    owner,
    userId,
    `INSERT INTO project_events (project_id, package_id, event_type, occurred_at, summary, stage_id, party_id, reason_id)
     SELECT p.project_id, p.id, 'transition', now(), 'Ditunda', b.stage_id, b.party_id,
            (SELECT id FROM reasons WHERE kind = 'hold' AND pauses_sla AND is_active AND deleted_at IS NULL ORDER BY id LIMIT 1)
     FROM packages p JOIN v_board b ON b.package_id = p.id WHERE p.id = $1`,
    [packageId],
  );
}

export function cancel(owner: pg.Pool, userId: string, packageId: string) {
  return asUser(
    owner,
    userId,
    `INSERT INTO project_events (project_id, package_id, event_type, occurred_at, summary, outcome, reason_id)
     SELECT p.project_id, p.id, 'closed', now(), 'Dibatalkan', 'cancelled',
            (SELECT id FROM reasons WHERE kind = 'cancel' AND is_active AND deleted_at IS NULL ORDER BY id LIMIT 1)
     FROM packages p WHERE p.id = $1`,
    [packageId],
  );
}

export async function getBoard(t: TestApp, s: Staff, query = ''): Promise<Board> {
  const res = await t.http.get(`/api/board${query}`).set('Cookie', s.cookie);
  if (res.status !== 200) throw new Error(`board: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as Board;
}
