import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { PERMISSIONS, type ProjectLogPage } from '@pelacak/shared';
import { startApp, type TestApp } from './helpers.js';
import { createProject, prioritiesByLevel, type Staff } from './board-helpers.js';
import { detail, followupBody, now, PNG, send, worker } from './package-helpers.js';

// Kriteria tahap 6: dengan 50.000 kejadian, pencarian log selesai di bawah 1 detik.
// Database sendiri (pengadaan_beban) supaya data beban tidak mengganggu uji lain.
const PACKAGES = 60;
const TARGET = 50_000;

let t: TestApp;
let s: Staff;
let poNumber = '';
let poPackage = '';

beforeAll(async () => {
  t = await startApp({ database: inject('db').loadDatabase });
  s = await worker(t, Object.values(PERMISSIONS));
  const pr = prioritiesByLevel(s.master)[1]!;
  const png = { name: 'bukti.png', content: PNG };
  for (let i = 0; i < PACKAGES; i++) {
    const p = await createProject(t, s, {
      priorityId: pr.id,
      name: `Beban ${i} ${randomUUID().slice(0, 6)}`,
    });
    for (let k = 0; k < 2; k++) {
      const r = await send(
        t,
        s,
        'post',
        `/packages/${p.packageId}/followups`,
        followupBody(s, { question: `Tanya ${i}-${k}` }),
        {
          files: [png],
        },
      );
      expect(r.status).toBe(201);
    }
    const rf = await send(t, s, 'post', `/packages/${p.packageId}/requisitions`, {
      number: `RF-B${i}-${randomUUID().slice(0, 6)}`,
      submittedOn: '2026-12-01',
      occurredAt: now(),
    });
    expect(rf.status).toBe(201);
    const v = await send(t, s, 'post', `/packages/${p.packageId}/vendors`, {
      newVendorName: `PT Beban ${i} ${randomUUID().slice(0, 6)}`,
      invitedOn: '2026-11-20',
    });
    expect(v.status).toBe(201);
    const d = await detail(t, s, p.packageId);
    const number = `PO-B${i}-${randomUUID().slice(0, 8)}`;
    const po = await send(t, s, 'post', `/packages/${p.packageId}/purchase-orders`, {
      requisitionId: rf.body.id,
      vendorId: d.vendors[0]!.vendorId,
      kind: 'PO',
      number,
      issuedOn: '2026-12-10',
      occurredAt: now(),
    });
    expect(po.status).toBe(201);
    if (i === PACKAGES / 2) {
      poNumber = number;
      poPackage = p.packageId;
    }
  }
  // Sisanya catatan, tersebar di semua paket dan dua tahun ke belakang.
  const have = Number((await t.owner.query('SELECT count(*) AS n FROM project_events')).rows[0].n);
  const c = await t.owner.connect();
  try {
    await c.query('BEGIN');
    await c.query(
      `SELECT set_config('app.user_id', $1, true), set_config('app.request_id', gen_random_uuid()::text, true)`,
      [s.id],
    );
    await c.query(
      `INSERT INTO project_events (project_id, package_id, event_type, occurred_at, summary)
       SELECT p.project_id, p.id, 'note', now() - make_interval(mins => g * 20), 'Catatan rapat ' || g
       FROM (SELECT id, project_id, row_number() OVER (ORDER BY id) - 1 AS k FROM packages) p
       JOIN generate_series(1, $1::int) g ON g % $2::int = p.k
       ORDER BY p.id, g DESC`,
      [TARGET - have, PACKAGES],
    );
    await c.query('COMMIT');
  } finally {
    c.release();
  }
  await t.owner.query('ANALYZE');
}, 600_000);
afterAll(() => t.close());

async function timed(query: Record<string, string>): Promise<{ ms: number; body: ProjectLogPage }> {
  const t0 = performance.now();
  const r = await t.http.get('/api/logs/project').query(query).set('Cookie', s.cookie);
  const ms = performance.now() - t0;
  expect(r.status).toBe(200);
  return { ms, body: r.body as ProjectLogPage };
}

describe('log project dengan 50.000 kejadian', () => {
  it('jumlah kejadian sudah 50.000', async () => {
    const n = Number((await t.owner.query('SELECT count(*) AS n FROM project_events')).rows[0].n);
    expect(n).toBeGreaterThanOrEqual(TARGET);
  });

  it('setiap pencarian dan saringan selesai di bawah 1 detik', async () => {
    const party = s.master.parties.find((p) => p.isActive)!.id;
    const cases: [string, Record<string, string>][] = [
      ['nomor PO', { q: poNumber }],
      ['kata yang tidak ada', { q: 'tidak-ada-di-mana-pun' }],
      ['kata yang sering muncul', { q: 'rapat' }],
      ['tanpa saringan', {}],
      ['jenis follow up', { kind: 'followup' }],
      ['pihak dan rentang tanggal', { partyId: party, from: '2026-01-01', to: '2026-12-31' }],
      ['pencatat', { recordedBy: s.id, q: 'Beban' }],
    ];
    const results: Record<string, number> = {};
    for (const [name, q] of cases) {
      await timed(q); // pemanasan cache
      const { ms, body } = await timed(q);
      results[name] = Math.round(ms);
      expect(body.rows.length).toBeLessThanOrEqual(50);
      if (name === 'nomor PO') {
        const all = await t.owner.query('SELECT count(*) AS n FROM project_events WHERE package_id = $1', [
          poPackage,
        ]);
        expect(body.total).toBe(Number(all.rows[0].n));
      }
    }
    // Halaman berikutnya dari pencarian yang banyak hasilnya.
    const first = await timed({ q: 'rapat' });
    const next = await timed({ q: 'rapat', cursor: first.body.nextCursor! });
    results['halaman berikutnya'] = Math.round(next.ms);
    expect(next.body.rows.length).toBe(50);

    process.stdout.write(`\nwaktu log project (ms): ${JSON.stringify(results)}\n`);
    for (const ms of Object.values(results)) expect(ms).toBeLessThan(1000);
  }, 120_000);
});
