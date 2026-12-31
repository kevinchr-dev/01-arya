import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { PERMISSIONS, type MasterData, type PackageDetail, type PackageEvents } from '@pelacak/shared';
import { createProject, defaultChoice, prioritiesByLevel, type Staff } from './board-helpers.js';
import { createUser, login, ORIGIN, type TestApp } from './helpers.js';

/** PNG 1x1 dan PDF kecil yang sah: jenisnya dikenali dari isi. */
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
export const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

export const WORKER_PERMISSIONS = [
  PERMISSIONS.projectRead,
  PERMISSIONS.projectWrite,
  PERMISSIONS.followupWrite,
  PERMISSIONS.eventCorrectOwn,
];

export async function worker(t: TestApp, permissions: string[] = WORKER_PERMISSIONS): Promise<Staff> {
  const u = await createUser(t.owner, { permissions });
  const cookie = await login(t, u);
  const res = await t.http.get('/api/config').set('Cookie', cookie);
  return { id: u.id, cookie, master: res.body.master as MasterData };
}

export interface FileSpec {
  name: string;
  content: Buffer;
}

/** POST/PATCH ke API. Dengan file: multipart, isian JSON di bagian "data". */
export function send(
  t: TestApp,
  s: Staff,
  method: 'post' | 'patch' | 'delete',
  path: string,
  body: unknown,
  opts: { files?: FileSpec[]; key?: string } = {},
) {
  let r = t.http[method](`/api${path}`).set('Cookie', s.cookie).set('Origin', ORIGIN);
  if (opts.key) r = r.set('Idempotency-Key', opts.key);
  if (opts.files?.length) {
    r = r.field('data', JSON.stringify(body));
    for (const f of opts.files) r = r.attach('files', f.content, f.name);
    return r;
  }
  return r.send(body as object);
}

export function stages(m: MasterData) {
  return defaultChoice(m).stages;
}

export function partyOf(m: MasterData, stageId: string): string {
  return m.stages.find((s) => s.id === stageId)!.defaultPartyId!;
}

/** Tahap pertama yang membutuhkan dokumen tertentu (dibaca dari penanda, bukan dari nama). */
export function stageNeeding(m: MasterData, doc: 'rf' | 'po' | 'handover' | null, after = -1) {
  return stages(m).find((s) => s.requiresDocument === doc && s.position > after)!;
}

export function now(): string {
  return new Date().toISOString();
}

export function followupBody(s: Staff, over: Record<string, unknown> = {}) {
  const channel = s.master.channels.find((c) => c.isActive)!;
  return {
    occurredAt: now(),
    newContact: { name: 'Bu Rina' },
    channelId: channel.id,
    question: 'Apakah RF sudah diproses?',
    response: 'answered',
    answer: 'Masih antre.',
    nextAction: 'Tanya lagi besok',
    nextActionBy: s.id,
    ...over,
  };
}

export async function newPackage(t: TestApp, s: Staff, over: Record<string, unknown> = {}) {
  const priority = prioritiesByLevel(s.master)[1]!;
  return createProject(t, s, { priorityId: priority.id, ...over });
}

export async function detail(t: TestApp, s: Staff, packageId: string): Promise<PackageDetail> {
  const r = await t.http.get(`/api/packages/${packageId}`).set('Cookie', s.cookie);
  if (r.status !== 200) throw new Error(`detail: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body as PackageDetail;
}

export async function events(t: TestApp, s: Staff, packageId: string, query = ''): Promise<PackageEvents> {
  const r = await t.http.get(`/api/packages/${packageId}/events${query}`).set('Cookie', s.cookie);
  if (r.status !== 200) throw new Error(`events: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body as PackageEvents;
}

/** Semua file di folder penyimpanan uji. */
export async function storedFiles(t: TestApp): Promise<string[]> {
  const out: string[] = [];
  async function walk(dir: string) {
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return;
    }
    for (const n of names) {
      const p = join(dir, n);
      if (/^[0-9a-f]{32}$/.test(n)) out.push(p);
      else await walk(p);
    }
  }
  await walk(t.cfg.storagePath);
  return out.sort();
}

/** Memindahkan paket ke tahap tertentu dengan pemegang bawaannya, lewat API. */
export async function moveTo(
  t: TestApp,
  s: Staff,
  packageId: string,
  stageId: string,
  extra: Record<string, unknown> = {},
) {
  const r = await send(
    t,
    s,
    'post',
    `/packages/${packageId}/transitions`,
    { kind: 'move', stageId, partyId: partyOf(s.master, stageId), occurredAt: now(), ...extra },
    { files: [{ name: 'bukti.png', content: PNG }] },
  );
  if (r.status !== 201) throw new Error(`pindah: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body as { eventId: string };
}

/** Mengunduh ekspor Excel dan membukanya dengan exceljs. */
export async function downloadWorkbook(
  t: TestApp,
  s: Staff,
  path: string,
  query: Record<string, string>,
): Promise<{ status: number; headers: Record<string, string>; book: ExcelJS.Workbook }> {
  const res = await t.http
    .get(`/api${path}`)
    .query(query)
    .set('Cookie', s.cookie)
    .buffer(true)
    .parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
  const book = new ExcelJS.Workbook();
  if (res.status === 200) await book.xlsx.load(Uint8Array.from(res.body as Buffer).buffer);
  return { status: res.status, headers: res.headers as Record<string, string>, book };
}
