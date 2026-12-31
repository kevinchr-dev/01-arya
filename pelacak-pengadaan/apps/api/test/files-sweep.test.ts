import { randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rename, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS } from '@pelacak/shared';
import { runFilesJob, sweepFiles, TRASH } from '../src/jobs/files-sweep.js';
import { startApp, type TestApp } from './helpers.js';
import { events, followupBody, newPackage, PNG, send, worker } from './package-helpers.js';
import type { Staff } from './board-helpers.js';

// Folder file sendiri: folder file bawaan uji dipakai bersama database uji lain.
let root: string;
let t: TestApp;
let s: Staff;
const DAY = 86_400_000;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'pelacak-sapu-'));
  t = await startApp({ storagePath: root });
  s = await worker(t);
});
afterAll(() => t.close());

const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  );
async function plant(key: string, ageDays: number, content: Buffer = randomBytes(32)) {
  const p = join(root, key);
  await mkdir(dirname(p), { recursive: true });
  await writeFile(p, content);
  const at = new Date(Date.now() - ageDays * DAY);
  await utimes(p, at, at);
  return p;
}
const orphanKey = () => `2026/11/${randomBytes(16).toString('hex')}`;

async function uploaded(): Promise<{ id: string; key: string }> {
  const p = await newPackage(t, s);
  const r = await send(t, s, 'post', `/packages/${p.packageId}/followups`, followupBody(s), {
    files: [{ name: 'bukti.png', content: PNG }],
  });
  expect(r.status).toBe(201);
  const att = (await events(t, s, p.packageId, '?type=followup')).items[0]!.attachments[0]!;
  const row = await t.owner.query<{ storage_key: string }>(
    'SELECT storage_key FROM attachments WHERE id = $1',
    [att.id],
  );
  return { id: att.id, key: row.rows[0]!.storage_key };
}

describe('pembersihan folder file oleh worker', () => {
  it('file yatim ke sampah setelah sehari, dihapus setelah masa simpan backup; file yang dirujuk tidak disentuh', async () => {
    const kept = await uploaded();
    const fresh = await plant(orphanKey(), 0.5);
    const oldKey = orphanKey();
    const old = await plant(oldKey, 2);
    const partial = await plant(`${orphanKey()}.sebagian`, 2);

    const r = await sweepFiles(t.db, root, 14);
    expect(r.trashed).toBeGreaterThanOrEqual(1);
    expect(await exists(join(root, kept.key))).toBe(true);
    expect(await exists(fresh)).toBe(true); // belum sehari: mungkin transaksinya masih berjalan
    expect(await exists(old)).toBe(false);
    expect(await exists(join(root, TRASH, oldKey))).toBe(true);
    expect(await exists(partial)).toBe(false);

    // 13 hari kemudian masih di sampah; 15 hari kemudian dihapus.
    expect((await sweepFiles(t.db, root, 14, Date.now() + 13 * DAY)).purged).toBe(0);
    expect(await exists(join(root, TRASH, oldKey))).toBe(true);
    await sweepFiles(t.db, root, 14, Date.now() + 15 * DAY);
    expect(await exists(join(root, TRASH, oldKey))).toBe(false);
    expect(await exists(join(root, kept.key))).toBe(true);
  });

  it('file di sampah yang ternyata dirujuk dikembalikan, isinya utuh', async () => {
    const a = await uploaded();
    const inTrash = join(root, TRASH, a.key);
    await mkdir(dirname(inTrash), { recursive: true });
    await rename(join(root, a.key), inTrash);
    const r = await sweepFiles(t.db, root, 14);
    expect(r.restored).toBe(1);
    expect((await readFile(join(root, a.key))).equals(PNG)).toBe(true);
    expect(await exists(inTrash)).toBe(false);
  });

  it('file yang isinya sudah dihapus lewat redaksi tetapi tertinggal ikut dihapus', async () => {
    const a = await uploaded();
    const admin = await worker(t, [PERMISSIONS.projectRead, PERMISSIONS.attachmentRedact]);
    const red = await send(t, admin, 'post', `/attachments/${a.id}/redaction`, { reason: 'Data pribadi' });
    expect(red.status).toBe(201);
    // Seolah proses mati sesudah COMMIT, sebelum file dihapus.
    await plant(a.key, 0, PNG);
    expect((await sweepFiles(t.db, root, 14)).redacted).toBe(1);
    expect(await exists(join(root, a.key))).toBe(false);
  });

  it('hasilnya tercatat di log sistem sebagai tugas otomatis', async () => {
    await plant(orphanKey(), 3);
    const r = await runFilesJob(t.db, root, 14);
    expect(r!.trashed).toBeGreaterThanOrEqual(1);
    const log = await t.owner.query(
      `SELECT source, action, outcome, detail FROM system_logs WHERE detail->>'job' = 'files' ORDER BY occurred_at DESC LIMIT 1`,
    );
    expect(log.rows[0]).toMatchObject({ source: 'worker', action: 'job', outcome: 'success' });
    expect(log.rows[0].detail.trashed).toBe(r!.trashed);
  });
});
