import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS } from '@pelacak/shared';
import { prioritiesByLevel, type Staff } from './board-helpers.js';
import { logRows, startApp, type TestApp } from './helpers.js';
import {
  detail,
  events,
  followupBody,
  moveTo,
  newPackage,
  now,
  partyOf,
  PDF,
  PNG,
  send,
  stageNeeding,
  stages,
  storedFiles,
  worker,
} from './package-helpers.js';

let t: TestApp;
let s: Staff;
beforeAll(async () => {
  t = await startApp();
  s = await worker(t);
});
afterAll(() => t.close());

const png = (name = 'bukti.png') => ({ name, content: PNG });

describe('follow up', () => {
  it('tersimpan di paket yang ada di URL, dengan urutan kejadian dan bukti yang benar', async () => {
    const a = await newPackage(t, s);
    const b = await newPackage(t, s);
    const ra = await send(
      t,
      s,
      'post',
      `/packages/${a.packageId}/followups`,
      followupBody(s, { question: 'Untuk A' }),
      {
        files: [png('a.png')],
      },
    );
    const rb = await send(
      t,
      s,
      'post',
      `/packages/${b.packageId}/followups`,
      followupBody(s, { question: 'Untuk B' }),
      {
        files: [{ name: 'b.pdf', content: PDF }],
      },
    );
    expect(ra.status).toBe(201);
    expect(rb.status).toBe(201);

    const ea = (await events(t, s, a.packageId, '?type=followup')).items;
    const eb = (await events(t, s, b.packageId, '?type=followup')).items;
    expect(ea.map((e) => e.followup?.question)).toEqual(['Untuk A']);
    expect(eb.map((e) => e.followup?.question)).toEqual(['Untuk B']);
    expect(ea[0]!.attachments.map((x) => [x.fileName, x.mimeType])).toEqual([['a.png', 'image/png']]);
    expect(eb[0]!.attachments.map((x) => [x.fileName, x.mimeType])).toEqual([['b.pdf', 'application/pdf']]);

    // Sidik jari dihitung server.
    const hash = await t.owner.query('SELECT sha256, size_bytes FROM attachments WHERE event_id = $1', [
      ra.body.eventId,
    ]);
    const { createHash } = await import('node:crypto');
    expect(hash.rows[0]).toEqual({
      sha256: createHash('sha256').update(PNG).digest('hex'),
      size_bytes: PNG.length,
    });
  });

  it('bola berpindah: followup lalu transition dengan source_event_id, keduanya satu waktu', async () => {
    const p = await newPackage(t, s);
    const next = stages(s.master)[1]!;
    const r = await send(
      t,
      s,
      'post',
      `/packages/${p.packageId}/followups`,
      followupBody(s, { move: { stageId: next.id, partyId: partyOf(s.master, next.id) } }),
      { files: [png()] },
    );
    expect(r.status).toBe(201);
    const rows = await t.owner.query(
      `SELECT event_type, source_event_id, occurred_at FROM project_events WHERE package_id = $1 ORDER BY seq`,
      [p.packageId],
    );
    expect(rows.rows.map((x) => x.event_type)).toEqual(['created', 'transition', 'followup', 'transition']);
    expect(rows.rows[3].source_event_id).toBe(r.body.eventId);
    expect(rows.rows[3].occurred_at).toEqual(rows.rows[2].occurred_at);
    const d = await detail(t, s, p.packageId);
    expect(d.stageId).toBe(next.id);
    // Perpindahan memakai bukti follow up itu.
    const moves = (await events(t, s, p.packageId, '?type=transition')).items;
    expect(moves[0]!.attachments).toHaveLength(1);
    expect(moves[0]!.sourceEventSeq).toBe(3);
  });

  it('dijanjikan menyimpan janji; tanpa bukti ditolak kecuali Tidak ada bukti diisi', async () => {
    const p = await newPackage(t, s);
    const noFile = await send(t, s, 'post', `/packages/${p.packageId}/followups`, followupBody(s));
    expect(noFile.status).toBe(422);
    expect(noFile.body.fields.files).toBeTruthy();

    const r = await send(
      t,
      s,
      'post',
      `/packages/${p.packageId}/followups`,
      followupBody(s, {
        response: 'promised',
        answer: 'Besok dikirim',
        promise: { what: 'Kirim penawaran', promisedFor: '2027-01-04' },
        noEvidence: { reason: 'Telepon', witness: 'Pak Budi' },
      }),
    );
    expect(r.status).toBe(201);
    const d = await detail(t, s, p.packageId);
    expect(d.commitments.map((c) => [c.what, c.promisedFor, c.status])).toEqual([
      ['Kirim penawaran', '2027-01-04', 'waiting'],
    ]);
  });

  it('ditolak untuk paket yang sudah ditutup, dihapus, atau tidak ada', async () => {
    const p = await newPackage(t, s);
    const cancelReason = s.master.reasons.find((x) => x.kind === 'cancel' && x.isActive)!;
    const c = await send(t, s, 'post', `/packages/${p.packageId}/close`, {
      outcome: 'cancelled',
      reasonId: cancelReason.id,
      occurredAt: now(),
    });
    expect(c.status).toBe(201);
    const r = await send(t, s, 'post', `/packages/${p.packageId}/followups`, followupBody(s), {
      files: [png()],
    });
    expect(r.status).toBe(409);
    expect(r.body.message).toMatch(/dibatalkan/);

    const gone = await send(t, s, 'post', `/packages/${randomUUID()}/followups`, followupBody(s), {
      files: [png()],
    });
    expect(gone.status).toBe(404);
  });

  it('gagal di tengah penyimpanan tidak meninggalkan entri maupun file', async () => {
    const p = await newPackage(t, s);
    const before = await storedFiles(t);
    const eventsBefore = (await t.owner.query('SELECT count(*)::int AS n FROM project_events')).rows[0].n;
    // File sudah diterima dan tersimpan; transaksi gagal karena pengguna tindak lanjut tidak aktif.
    const inactive = await t.owner.query<{ id: string }>(
      `INSERT INTO users (name, username, password_hash, is_active) VALUES ('Nonaktif', $1, 'x', false) RETURNING id`,
      [`nonaktif-${randomUUID().slice(0, 8)}`],
    );
    const r = await send(
      t,
      s,
      'post',
      `/packages/${p.packageId}/followups`,
      followupBody(s, { nextActionBy: inactive.rows[0]!.id }),
      { files: [png('1.png'), { name: '2.pdf', content: PDF }] },
    );
    expect(r.status).toBe(422);
    expect(await storedFiles(t)).toEqual(before);
    expect((await t.owner.query('SELECT count(*)::int AS n FROM project_events')).rows[0].n).toBe(
      eventsBefore,
    );
    expect(
      (await t.owner.query('SELECT count(*)::int AS n FROM contacts WHERE name = $1', ['Kontak gagal']))
        .rows[0].n,
    ).toBe(0);

    // Gagal di database saat COMMIT (trigger tertunda) juga tidak meninggalkan file.
    await t.owner.query(`UPDATE settings SET value = 'true' WHERE key = 'evidence.required'`);
    const r2 = await send(
      t,
      s,
      'post',
      `/packages/${p.packageId}/followups`,
      followupBody(s, {
        newContact: { name: 'Kontak gagal' },
        occurredAt: new Date(Date.now() + 86_400_000).toISOString(),
      }),
      { files: [png()] },
    );
    expect(r2.status).toBe(422);
    expect(await storedFiles(t)).toEqual(before);
  });

  it('klik Simpan dua kali (juga bersamaan) hanya membuat satu entri', async () => {
    const p = await newPackage(t, s);
    const key = randomUUID();
    const body = followupBody(s, { question: 'Sekali saja' });
    const [r1, r2] = await Promise.all([
      send(t, s, 'post', `/packages/${p.packageId}/followups`, body, { files: [png()], key }),
      send(t, s, 'post', `/packages/${p.packageId}/followups`, body, { files: [png()], key }),
    ]);
    const r3 = await send(t, s, 'post', `/packages/${p.packageId}/followups`, body, { files: [png()], key });
    expect([r1.status, r2.status, r3.status]).toEqual([201, 201, 201]);
    expect(new Set([r1.body.eventId, r2.body.eventId, r3.body.eventId]).size).toBe(1);
    const n = await t.owner.query(`SELECT count(*)::int AS n FROM followups WHERE package_id = $1`, [
      p.packageId,
    ]);
    expect(n.rows[0].n).toBe(1);
    const files = await t.owner.query(
      `SELECT count(*)::int AS n FROM attachments a JOIN project_events e ON e.id = a.event_id WHERE e.package_id = $1`,
      [p.packageId],
    );
    expect(files.rows[0].n).toBe(1);

    // Kunci yang sama untuk isian lain ditolak.
    const other = await send(
      t,
      s,
      'post',
      `/packages/${p.packageId}/followups`,
      { ...body, question: 'Lain' },
      {
        files: [png()],
        key,
      },
    );
    expect(other.status).toBe(422);
  });

  it('file diperiksa dari isinya, dan ukurannya dari attachment.max_mb', async () => {
    const p = await newPackage(t, s);
    const fake = await send(t, s, 'post', `/packages/${p.packageId}/followups`, followupBody(s), {
      files: [{ name: 'foto.png', content: Buffer.from('<html><script>alert(1)</script></html>') }],
    });
    expect(fake.status).toBe(422);
    expect(fake.body.message).toMatch(/tidak diterima/);

    await t.owner.query(`UPDATE settings SET value = '1' WHERE key = 'attachment.max_mb'`);
    try {
      // Tepat sebesar batas masih diterima; satu byte lebih ditolak.
      const exact = Buffer.concat([PDF, Buffer.alloc(1024 * 1024 - PDF.length)]);
      const ok = await send(t, s, 'post', `/packages/${p.packageId}/followups`, followupBody(s), {
        files: [{ name: 'pas.pdf', content: exact }],
      });
      expect(ok.status).toBe(201);
      const big = Buffer.concat([PDF, Buffer.alloc(1024 * 1024 + 1 - PDF.length)]);
      const r = await send(t, s, 'post', `/packages/${p.packageId}/followups`, followupBody(s), {
        files: [{ name: 'besar.pdf', content: big }],
      });
      expect(r.status).toBe(422);
      expect(r.body.message).toMatch(/lebih dari 1 MB/);
    } finally {
      await t.owner.query(`UPDATE settings SET value = '20' WHERE key = 'attachment.max_mb'`);
    }
  });
});

describe('RF, PO/SPK, BAST, dan tahap', () => {
  it('dua RF: follow up wajib memilih RF, PO untuk satu RF belum cukup untuk maju atau selesai', async () => {
    const p = await newPackage(t, s);
    const rfA = await send(t, s, 'post', `/packages/${p.packageId}/requisitions`, {
      number: `RF-A-${randomUUID().slice(0, 6)}`,
      submittedOn: '2026-12-01',
      amount: 1500000,
      occurredAt: now(),
    });
    const rfB = await send(t, s, 'post', `/packages/${p.packageId}/requisitions`, {
      number: `RF-B-${randomUUID().slice(0, 6)}`,
      submittedOn: '2026-12-02',
      occurredAt: now(),
    });
    expect([rfA.status, rfB.status]).toEqual([201, 201]);

    const noRf = await send(t, s, 'post', `/packages/${p.packageId}/followups`, followupBody(s), {
      files: [png()],
    });
    expect(noRf.status).toBe(422);
    expect(noRf.body.fields.requisitionId).toBeTruthy();
    const all = await send(
      t,
      s,
      'post',
      `/packages/${p.packageId}/followups`,
      followupBody(s, { requisitionId: 'all' }),
      {
        files: [png()],
      },
    );
    expect(all.status).toBe(201);
    const one = await send(
      t,
      s,
      'post',
      `/packages/${p.packageId}/followups`,
      followupBody(s, { requisitionId: rfB.body.id }),
      { files: [png()] },
    );
    expect(one.status).toBe(201);

    const vendor = await send(t, s, 'post', `/packages/${p.packageId}/vendors`, {
      newVendorName: `PT Uji ${randomUUID().slice(0, 6)}`,
      invitedOn: '2026-11-20',
    });
    expect(vendor.status).toBe(201);
    const d0 = await detail(t, s, p.packageId);
    const po = await send(t, s, 'post', `/packages/${p.packageId}/purchase-orders`, {
      requisitionId: rfA.body.id,
      vendorId: d0.vendors[0]!.vendorId,
      kind: 'PO',
      number: `PO-${randomUUID().slice(0, 6)}`,
      issuedOn: '2026-12-10',
      occurredAt: now(),
    });
    expect(po.status).toBe(201);

    const afterPo = stageNeeding(s.master, 'po');
    const blocked = await send(t, s, 'post', `/packages/${p.packageId}/transitions`, {
      kind: 'move',
      stageId: afterPo.id,
      partyId: partyOf(s.master, afterPo.id),
      occurredAt: now(),
    });
    expect(blocked.status).toBe(422);
    expect(blocked.body.detail.laggingRequisitions).toEqual([d0.requisitions[1]!.rfNumber]);

    const close = await send(t, s, 'post', `/packages/${p.packageId}/close`, {
      outcome: 'completed',
      occurredAt: now(),
    });
    expect(close.status).toBe(422);
    expect(close.body.message).toContain(d0.requisitions[1]!.rfNumber);

    const d = await detail(t, s, p.packageId);
    expect(d.requisitions.map((r) => r.status)).toEqual(['waiting_handover', 'waiting_po']);
    expect(d.outcome).toBeNull();
  });

  it('satu paket dari tahap pertama sampai selesai', async () => {
    const p = await newPackage(t, s);
    const all = stages(s.master);
    const rf = stageNeeding(s.master, 'rf');
    const po = stageNeeding(s.master, 'po');
    for (const st of all.filter((x) => x.position > all[0]!.position && x.position < rf.position)) {
      await moveTo(t, s, p.packageId, st.id);
    }
    const r = await send(t, s, 'post', `/packages/${p.packageId}/requisitions`, {
      number: `RF-${randomUUID().slice(0, 6)}`,
      submittedOn: '2026-12-01',
      occurredAt: now(),
    });
    for (const st of all.filter((x) => x.position >= rf.position && x.position < po.position)) {
      await moveTo(t, s, p.packageId, st.id);
    }
    const vendor = await send(t, s, 'post', `/packages/${p.packageId}/vendors`, {
      newVendorName: `CV Uji ${randomUUID().slice(0, 6)}`,
      invitedOn: '2026-11-20',
    });
    const d = await detail(t, s, p.packageId);
    const win = await send(t, s, 'patch', `/package-vendors/${vendor.body.id}`, {
      respondedOn: '2026-11-22',
      quotedAmount: 2000000,
      isWinner: true,
      note: null,
      updatedAt: d.vendors[0]!.updatedAt,
    });
    expect(win.status).toBe(200);
    const o = await send(t, s, 'post', `/packages/${p.packageId}/purchase-orders`, {
      requisitionId: r.body.id,
      vendorId: d.vendors[0]!.vendorId,
      kind: 'SPK',
      number: `SPK-${randomUUID().slice(0, 6)}`,
      issuedOn: '2026-12-10',
      occurredAt: now(),
    });
    for (const st of all.filter((x) => x.position >= po.position)) await moveTo(t, s, p.packageId, st.id);
    const bast = await send(t, s, 'post', `/packages/${p.packageId}/handovers`, {
      purchaseOrderId: o.body.id,
      number: `BAST-${randomUUID().slice(0, 6)}`,
      signedOn: '2026-12-20',
      occurredAt: now(),
    });
    expect(bast.status).toBe(201);
    const close = await send(t, s, 'post', `/packages/${p.packageId}/close`, {
      outcome: 'completed',
      occurredAt: now(),
    });
    expect(close.status).toBe(201);
    const end = await detail(t, s, p.packageId);
    expect(end.outcome).toBe('completed');
    expect(end.slaStatus).toBe('closed');
    expect(end.stageId).toBe(all.at(-1)!.id);
    expect(end.requisitions.map((x) => x.status)).toEqual(['done']);
    expect(end.vendors[0]!.isWinner).toBe(true);
  });

  it('batalkan dokumen wajib alasan dan berurutan; nomor boleh dipakai lagi', async () => {
    const p = await newPackage(t, s);
    const number = `RF-${randomUUID().slice(0, 6)}`;
    const rf = await send(t, s, 'post', `/packages/${p.packageId}/requisitions`, {
      number,
      submittedOn: '2026-12-01',
      occurredAt: now(),
    });
    const dup = await send(t, s, 'post', `/packages/${p.packageId}/requisitions`, {
      number: number.toLowerCase(),
      submittedOn: '2026-12-01',
      occurredAt: now(),
    });
    expect(dup.status).toBe(409);
    const noReason = await send(t, s, 'post', `/packages/${p.packageId}/document-cancellations`, {
      kind: 'requisition',
      id: rf.body.id,
      reason: ' ',
      occurredAt: now(),
    });
    expect(noReason.status).toBe(422);
    const ok = await send(t, s, 'post', `/packages/${p.packageId}/document-cancellations`, {
      kind: 'requisition',
      id: rf.body.id,
      reason: 'Salah nomor',
      occurredAt: now(),
    });
    expect(ok.status).toBe(201);
    const again = await send(t, s, 'post', `/packages/${p.packageId}/requisitions`, {
      number,
      submittedOn: '2026-12-02',
      occurredAt: now(),
    });
    expect(again.status).toBe(201);
    const d = await detail(t, s, p.packageId);
    expect(d.requisitions.map((x) => [x.status, x.cancelReason])).toEqual([
      ['cancelled', 'Salah nomor'],
      ['waiting_po', null],
    ]);
    const docs = await t.owner.query(
      `SELECT count(*)::int AS n FROM project_events WHERE package_id = $1 AND event_type = 'document' AND requisition_id IS NOT NULL`,
      [p.packageId],
    );
    expect(docs.rows[0].n).toBe(3);
  });

  it('mundur wajib alasan return; ke pihak luar wajib bukti; tunda lalu lanjutkan tidak mengulang hitungan', async () => {
    const p = await newPackage(t, s, { startedAt: new Date(Date.now() - 3 * 86_400_000).toISOString() });
    const all = stages(s.master);
    const external = new Set(s.master.parties.filter((x) => !x.isInternal).map((x) => x.id));
    const toVendor = all.find(
      (x) => external.has(x.defaultPartyId!) && x.evidenceRequired && !x.requiresDocument,
    )!;
    const noProof = await send(t, s, 'post', `/packages/${p.packageId}/transitions`, {
      kind: 'move',
      stageId: toVendor.id,
      partyId: toVendor.defaultPartyId,
      occurredAt: now(),
    });
    expect(noProof.status).toBe(422);
    expect(noProof.body.fields.files).toBeTruthy();
    await moveTo(t, s, p.packageId, toVendor.id);

    const back = await send(t, s, 'post', `/packages/${p.packageId}/transitions`, {
      kind: 'move',
      stageId: all[0]!.id,
      partyId: all[0]!.defaultPartyId,
      occurredAt: now(),
    });
    expect(back.status).toBe(422);
    expect(back.body.fields.reasonId).toBeTruthy();
    const ret = s.master.reasons.find((x) => x.kind === 'return' && x.isActive)!;
    await moveTo(t, s, p.packageId, all[0]!.id, { reasonId: ret.id });

    const hold = s.master.reasons.find((x) => x.kind === 'hold' && x.pausesSla && x.isActive)!;
    const h = await send(t, s, 'post', `/packages/${p.packageId}/transitions`, {
      kind: 'hold',
      reasonId: hold.id,
      occurredAt: now(),
    });
    expect(h.status).toBe(201);
    const held = await detail(t, s, p.packageId);
    expect(held.isPaused).toBe(true);
    expect(held.reasonId).toBe(hold.id);
    const again = await send(t, s, 'post', `/packages/${p.packageId}/transitions`, {
      kind: 'hold',
      reasonId: hold.id,
      occurredAt: now(),
    });
    expect(again.status).toBe(409);
    const res = await send(t, s, 'post', `/packages/${p.packageId}/transitions`, {
      kind: 'resume',
      occurredAt: now(),
    });
    expect(res.status).toBe(201);
    const after = await detail(t, s, p.packageId);
    expect(after.isPaused).toBe(false);
    expect(after.reasonId).toBeNull();
    // Tidak mulai dari nol: waktu sebelum ditunda tetap terhitung. Selisihnya hanya detik sejak menit berjalan.
    expect(after.usedSeconds!).toBeGreaterThanOrEqual(held.usedSeconds!);
    expect(after.usedSeconds! - held.usedSeconds!).toBeLessThan(120);
  });

  it('lanjutkan setelah tunda meneruskan waktu yang sudah terpakai', async () => {
    const p = await newPackage(t, s, { startedAt: new Date(Date.now() - 7 * 86_400_000).toISOString() });
    const before = await detail(t, s, p.packageId);
    expect(before.usedSeconds!).toBeGreaterThanOrEqual(4 * 86_400);
    const hold = s.master.reasons.find((x) => x.kind === 'hold' && x.pausesSla && x.isActive)!;
    await send(t, s, 'post', `/packages/${p.packageId}/transitions`, {
      kind: 'hold',
      reasonId: hold.id,
      occurredAt: now(),
    });
    await send(t, s, 'post', `/packages/${p.packageId}/transitions`, { kind: 'resume', occurredAt: now() });
    const after = await detail(t, s, p.packageId);
    expect(after.usedSeconds!).toBeGreaterThanOrEqual(before.usedSeconds! - 60);
    expect(after.slaStatus).not.toBe('paused');
  });

  it('perpindahan tidak boleh lebih awal dari perpindahan terakhir, dan tidak di masa depan', async () => {
    const p = await newPackage(t, s);
    const next = stages(s.master)[2]!;
    const early = await send(t, s, 'post', `/packages/${p.packageId}/transitions`, {
      kind: 'move',
      stageId: next.id,
      partyId: next.defaultPartyId,
      occurredAt: new Date(Date.now() - 30 * 86_400_000).toISOString(),
    });
    expect(early.status).toBe(422);
    expect(early.body.fields.occurredAt).toMatch(/lebih awal/);
    const future = await send(t, s, 'post', `/packages/${p.packageId}/transitions`, {
      kind: 'move',
      stageId: next.id,
      partyId: next.defaultPartyId,
      occurredAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    expect(future.status).toBe(422);
    expect(future.body.fields.occurredAt).toMatch(/masa depan/);
  });
});

describe('detail, riwayat, koreksi, bukti', () => {
  it('detail dan riwayat dicatat sebagai read; riwayat terbaru di atas dengan saringan', async () => {
    const p = await newPackage(t, s);
    await send(t, s, 'post', `/packages/${p.packageId}/followups`, followupBody(s), { files: [png()] });
    await moveTo(t, s, p.packageId, stages(s.master)[1]!.id);
    const r = await t.http.get(`/api/packages/${p.packageId}`).set('Cookie', s.cookie);
    expect(r.status).toBe(200);
    const logs = await logRows(t.owner, r.headers['x-request-id']);
    expect(logs.map((l) => [l.log_class, l.action])).toEqual([['read', 'read']]);

    const all = await events(t, s, p.packageId);
    expect(all.items.map((e) => e.eventType)).toEqual(['transition', 'followup', 'transition', 'created']);
    expect(all.items[0]!.fromPartyName).toBeTruthy();
    expect(all.items[0]!.heldSeconds).toBeGreaterThanOrEqual(0);
    expect((await events(t, s, p.packageId, '?type=followup')).items).toHaveLength(1);
    expect((await events(t, s, p.packageId, '?type=transition')).total).toBe(2);

    const d = await detail(t, s, p.packageId);
    expect(d.segments).toHaveLength(2);
    expect(d.partyTotals.length).toBeGreaterThan(0);
    expect(d.lastFollowup?.channelName).toBeTruthy();
  });

  it('koreksi: entri sendiri boleh, entri orang lain butuh event.correct_any; batal menyembunyikan dari board', async () => {
    const p = await newPackage(t, s);
    const f = await send(
      t,
      s,
      'post',
      `/packages/${p.packageId}/followups`,
      followupBody(s, { nextFollowupOn: '2026-12-01' }),
      {
        files: [png()],
      },
    );
    const other = await worker(t);
    const denied = await send(t, other, 'post', `/events/${f.body.eventId}/corrections`, {
      action: 'void',
      explanation: 'Salah paket',
    });
    expect(denied.status).toBe(403);

    const noExplain = await send(t, s, 'post', `/events/${f.body.eventId}/corrections`, {
      action: 'void',
      explanation: '',
    });
    expect(noExplain.status).toBe(422);
    const text = await send(t, s, 'post', `/events/${f.body.eventId}/corrections`, {
      action: 'amend',
      text: 'Jawaban sebenarnya: sudah diproses',
      explanation: 'Salah ketik',
    });
    expect(text.status).toBe(201);
    const v = await send(t, s, 'post', `/events/${f.body.eventId}/corrections`, {
      action: 'void',
      explanation: 'Salah paket',
    });
    expect(v.status).toBe(201);

    const items = (await events(t, s, p.packageId)).items;
    const original = items.find((e) => e.id === f.body.eventId)!;
    expect(original.isVoided).toBe(true);
    expect(original.corrections.map((c) => [c.action, c.newText])).toEqual([
      ['amend', 'Jawaban sebenarnya: sudah diproses'],
      ['void', null],
    ]);
    expect(items.filter((e) => e.eventType === 'correction')).toHaveLength(2);
    const due = await t.owner.query(
      'SELECT 1 FROM v_board WHERE package_id = $1 AND last_followup_at IS NOT NULL',
      [p.packageId],
    );
    expect(due.rowCount).toBe(0);

    const any = await worker(t, [PERMISSIONS.projectRead, PERMISSIONS.eventCorrectAny]);
    const moves = (await events(t, s, p.packageId, '?type=transition')).items;
    const amend = await send(t, any, 'post', `/events/${moves[0]!.id}/corrections`, {
      action: 'amend',
      occurredAt: new Date(Date.now() - 60 * 60_000).toISOString(),
      explanation: 'Mulai satu jam lebih awal',
    });
    expect(amend.status).toBe(201);
  });

  it('unduh: nosniff, gambar inline; hapus isi file menghapus file tetapi catatan dan sidik jari tetap', async () => {
    const p = await newPackage(t, s);
    const f = await send(t, s, 'post', `/packages/${p.packageId}/followups`, followupBody(s), {
      files: [png('layar.png')],
    });
    const att = (await events(t, s, p.packageId, '?type=followup')).items[0]!.attachments[0]!;
    const dl = await t.http.get(`/api/attachments/${att.id}`).set('Cookie', s.cookie).buffer(true);
    expect(dl.status).toBe(200);
    expect(dl.headers['x-content-type-options']).toBe('nosniff');
    expect(dl.headers['content-disposition']).toMatch(/^inline/);
    expect(Buffer.from(dl.body as Buffer).equals(PNG)).toBe(true);
    const logs = await logRows(t.owner, dl.headers['x-request-id']);
    expect(logs.map((l) => [l.log_class, l.action])).toEqual([['write', 'download']]);

    const filesBefore = await storedFiles(t);
    const noPerm = await send(t, s, 'post', `/attachments/${att.id}/redaction`, { reason: 'Data pribadi' });
    expect(noPerm.status).toBe(403);
    const admin = await worker(t, [PERMISSIONS.projectRead, PERMISSIONS.attachmentRedact]);
    const red = await send(t, admin, 'post', `/attachments/${att.id}/redaction`, { reason: 'Data pribadi' });
    expect(red.status).toBe(201);
    expect((await storedFiles(t)).length).toBe(filesBefore.length - 1);
    const gone = await t.http.get(`/api/attachments/${att.id}`).set('Cookie', s.cookie);
    expect(gone.status).toBe(410);
    expect(gone.body.message).toMatch(/Data pribadi/);
    const row = await t.owner.query('SELECT sha256 FROM attachments WHERE id = $1', [att.id]);
    expect(row.rows[0].sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(f.status).toBe(201);
  });
});

describe('project', () => {
  it('ubah prioritas mencatat change lalu transition di tahap yang sama untuk setiap paket aktif', async () => {
    const [first, second] = prioritiesByLevel(s.master);
    const p = await newPackage(t, s, { priorityId: second!.id });
    const d = await detail(t, s, p.packageId);
    const r = await send(t, s, 'patch', `/projects/${p.projectId}`, {
      priorityId: first!.id,
      priorityReason: first!.requiresReason ? 'Layanan berhenti' : null,
      updatedAt: d.projectUpdatedAt,
    });
    expect(r.status).toBe(200);
    const after = await detail(t, s, p.packageId);
    expect(after.priorityId).toBe(first!.id);
    expect(after.stageId).toBe(d.stageId);
    const kinds = await t.owner.query(
      `SELECT event_type, package_id IS NULL AS project_level FROM project_events WHERE project_id = $1 ORDER BY recorded_at`,
      [p.projectId],
    );
    expect(kinds.rows.slice(-2)).toEqual([
      { event_type: 'change', project_level: true },
      { event_type: 'transition', project_level: false },
    ]);
    const stale = await send(t, s, 'patch', `/projects/${p.projectId}`, {
      name: 'Lain',
      updatedAt: d.projectUpdatedAt,
    });
    expect(stale.status).toBe(409);
  });

  it('hapus project butuh project.delete dan hanya kalau belum punya RF', async () => {
    const p = await newPackage(t, s);
    const denied = await send(t, s, 'delete', `/projects/${p.projectId}`, {});
    expect(denied.status).toBe(403);
    const boss = await worker(t, [
      PERMISSIONS.projectRead,
      PERMISSIONS.projectWrite,
      PERMISSIONS.projectDelete,
    ]);
    const withRf = await newPackage(t, s);
    await send(t, s, 'post', `/packages/${withRf.packageId}/requisitions`, {
      number: `RF-${randomUUID().slice(0, 6)}`,
      submittedOn: '2026-12-01',
      occurredAt: now(),
    });
    const blocked = await send(t, boss, 'delete', `/projects/${withRf.projectId}`, {});
    expect(blocked.status).toBe(409);
    const ok = await send(t, boss, 'delete', `/projects/${p.projectId}`, {});
    expect(ok.status).toBe(200);
    const gone = await t.http.get(`/api/packages/${p.packageId}`).set('Cookie', s.cookie);
    expect(gone.status).toBe(404);
    const row = await t.owner.query('SELECT deleted_at IS NOT NULL AS deleted FROM projects WHERE id = $1', [
      p.projectId,
    ]);
    expect(row.rows[0].deleted).toBe(true);
  });
});
