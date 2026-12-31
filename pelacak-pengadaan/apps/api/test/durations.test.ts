import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatDuration } from '@pelacak/shared';
import { asUser, type Staff } from './board-helpers.js';
import { startApp, type TestApp } from './helpers.js';
import { detail, newPackage, stages, worker } from './package-helpers.js';

let t: TestApp;
let s: Staff;
beforeAll(async () => {
  t = await startApp();
  s = await worker(t);
});
afterAll(() => t.close());

/** Perjalanan yang sama dengan db/tests/uji_skema.sql dan gambar 05 (tahap dipilih lewat urutannya). */
const JOURNEY: [number, string][] = [
  [1, '2026-11-12 09:00+07'],
  [2, '2026-11-20 09:00+07'],
  [4, '2026-11-24 14:30+07'],
  [3, '2026-12-04 15:10+07'],
  [4, '2026-12-07 09:20+07'],
];

describe('tampilan durasi dari view', () => {
  it('contoh uji skema tampil sama dengan gambar 05: 3 hari, 6 hari, 2 hari 5 jam, 8 hari, 18 jam', async () => {
    const p = await newPackage(t, s, { startedAt: '2026-11-09T02:00:00Z' });
    const st = stages(s.master);
    for (const [i, at] of JOURNEY) {
      await asUser(
        t.owner,
        s.id,
        `WITH e AS (
           INSERT INTO project_events (project_id, package_id, event_type, occurred_at, summary, stage_id, party_id, reason_id)
           SELECT project_id, id, 'transition', $2, 'contoh', $3, $4,
                  CASE WHEN $5 THEN (SELECT id FROM reasons WHERE kind = 'return' AND is_active ORDER BY id LIMIT 1) END
           FROM packages WHERE id = $1 RETURNING id)
         INSERT INTO attachments (event_id, file_name, storage_key, mime_type, size_bytes, sha256)
         SELECT id, 'bukti.png', 'contoh/' || id, 'image/png', 10, repeat('a', 64) FROM e`,
        [p.packageId, at, st[i]!.id, st[i]!.defaultPartyId, i === 3],
      );
    }
    const d = await detail(t, s, p.packageId);
    const closed = d.segments.filter((x) => x.endedAt !== null);
    expect(closed.map((x) => formatDuration(x.workSeconds, 'full'))).toEqual([
      '3 hari',
      '6 hari',
      '2 hari 5 jam',
      '8 hari',
      '18 jam',
    ]);
  });

  it('kejadian Jumat 17.00 tampil genap 1 hari pada Senin 17.00', async () => {
    const r = await t.owner.query<{ s: number }>(
      `SELECT working_seconds('2026-12-04 17:00+07', '2026-12-07 17:00+07')::int AS s`,
    );
    expect(formatDuration(r.rows[0]!.s, 'full')).toBe('1 hari');
    expect(formatDuration(r.rows[0]!.s, 'card')).toBe('1 hari');
  });
});
