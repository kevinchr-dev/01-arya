-- Uji aturan skema, dijalankan sebagai app_api (akun aplikasi). Semua data dibatalkan di akhir.
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
SET client_min_messages = notice;
BEGIN;

CREATE FUNCTION pg_temp.ok(label text, cond boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'GAGAL: %', label; END IF;
  RAISE NOTICE 'ok    %', label;
END $$;

CREATE FUNCTION pg_temp.rejects(label text, stmt text, expected text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE msg text;
BEGIN
  BEGIN
    EXECUTE stmt;
    SET CONSTRAINTS ALL IMMEDIATE;
    msg := NULL;
    RAISE EXCEPTION USING ERRCODE = 'ZZ001';
  EXCEPTION
    WHEN SQLSTATE 'ZZ001' THEN msg := NULL;
    WHEN OTHERS THEN msg := SQLERRM;
  END;
  SET CONSTRAINTS ALL DEFERRED;
  IF msg IS NULL THEN RAISE EXCEPTION 'GAGAL, seharusnya ditolak: %', label; END IF;
  IF msg NOT ILIKE '%' || expected || '%' THEN RAISE EXCEPTION 'GAGAL, alasan penolakan berbeda: % -> %', label, msg; END IF;
  RAISE NOTICE 'ok    ditolak: % (%)', label, msg;
END $$;

-- ---------------------------------------------------------------- persiapan
INSERT INTO users (name, username, password_hash) VALUES ('Dimas', 'dimas', 'HASH-RAHASIA');
SELECT set_config('app.user_id', id::text, true) AS uid FROM users WHERE username = 'dimas' \gset
INSERT INTO vendors (name) VALUES ('PT Contoh Jaringan');
INSERT INTO projects (name, priority_id, pic_id) SELECT 'Access point Gedung A', p.id, :'uid' FROM priorities p WHERE code = 'P2';
INSERT INTO packages (project_id, package_type_id, workflow_id, name)
  SELECT j.id, t.id, w.id, t.name FROM projects j, package_types t, workflows w WHERE t.name IN ('Barang', 'Jasa');
SELECT id AS prj FROM projects \gset
SELECT id AS pkg FROM packages WHERE name = 'Barang' \gset
SELECT id AS jasa FROM packages WHERE name = 'Jasa' \gset
SELECT id AS fin FROM parties WHERE name = 'Finance' \gset
SELECT id AS wa FROM channels WHERE name = 'WhatsApp' \gset

CREATE FUNCTION pg_temp.move(pkg uuid, stage text, party text, at timestamptz, reason text DEFAULT NULL) RETURNS uuid
LANGUAGE sql AS $$
  WITH e AS (
    INSERT INTO project_events (project_id, package_id, event_type, occurred_at, summary, stage_id, party_id, reason_id)
    SELECT p.project_id, p.id, 'transition', at, stage || ' / ' || party, s.id, pa.id, (SELECT id FROM reasons WHERE name = reason)
    FROM packages p JOIN stages s ON s.workflow_id = p.workflow_id AND s.name = stage, parties pa
    WHERE p.id = pkg AND pa.name = party RETURNING id)
  INSERT INTO attachments (event_id, file_name, storage_key, mime_type, size_bytes, sha256)
  SELECT id, 'bukti-' || lower(party) || '.png', id::text, 'image/png', 10, repeat('a', 64) FROM e RETURNING event_id
$$;

-- Perjalanan yang sama dengan mockup.
SELECT pg_temp.move(:'pkg', 'Spesifikasi',      'Internal', '2026-11-09 09:00+07') IS NOT NULL;
SELECT pg_temp.move(:'pkg', 'Penawaran vendor', 'Vendor',   '2026-11-12 09:00+07') IS NOT NULL;
SELECT pg_temp.move(:'pkg', 'Pembanding',       'Internal', '2026-11-20 09:00+07') IS NOT NULL;
SELECT pg_temp.move(:'pkg', 'Proses finance',   'Finance',  '2026-11-24 14:30+07') IS NOT NULL;
SELECT pg_temp.move(:'pkg', 'Pengajuan RF',     'Internal', '2026-12-04 15:10+07') IS NOT NULL;
SELECT pg_temp.move(:'pkg', 'Proses finance',   'Finance',  '2026-12-07 09:20+07') AS last_move \gset
SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;

\echo '--- UUIDv7'
SELECT pg_temp.ok('ID bawaan adalah versi 7', bool_and(uuid_extract_version(id) = 7)) FROM project_events;
SELECT pg_temp.rejects('ID versi 4 dari aplikasi', $q$INSERT INTO vendors (id, name) VALUES (uuidv4(), 'X')$q$, 'uuid7');

\echo '--- SLA dan hari kerja'
SELECT pg_temp.ok('durasi sama dengan mockup: 3h, 6h, 2h 5j30m, 8h 40m, 18j10m',
  (SELECT array_agg(work_seconds ORDER BY seq) FROM v_segments WHERE package_id = :'pkg' AND ended_at IS NOT NULL)
  = ARRAY[3*86400, 6*86400, 2*86400 + 19800, 8*86400 + 2400, 65400]::bigint[]);
SELECT pg_temp.ok('Senin 17.00 ke Selasa 16.59 belum 1 hari', working_seconds('2026-12-07 17:00+07', '2026-12-08 16:59+07') < 86400);
SELECT pg_temp.ok('Senin 17.00 ke Selasa 17.00 tepat 1 hari', working_seconds('2026-12-07 17:00+07', '2026-12-08 17:00+07') = 86400);
SELECT pg_temp.ok('Jumat 17.00 ke Senin 17.00 = 1 hari', working_seconds('2026-12-04 17:00+07', '2026-12-07 17:00+07') = 86400);
SELECT pg_temp.ok('Sabtu sampai Minggu = 0', working_seconds('2026-12-05 08:00+07', '2026-12-06 23:00+07') = 0);
SELECT pg_temp.ok('masuk Sabtu 10.00 mulai dihitung Senin 00.00', working_seconds('2026-12-05 10:00+07', '2026-12-07 06:00+07') = 6*3600);
SELECT pg_temp.ok('Kamis 17.00 lewat Natal ke Senin 17.00 = 1 hari', working_seconds('2026-12-24 17:00+07', '2026-12-28 17:00+07') = 86400);
SELECT pg_temp.ok('waktu terbalik = 0', working_seconds('2026-12-08', '2026-12-07') = 0);
SELECT pg_temp.ok('7 Des 09.20 sampai 28 Des 10.30 = 14 hari 1 jam 10 menit', working_seconds('2026-12-07 09:20+07', '2026-12-28 10:30+07') = 14*86400 + 4200);
SELECT pg_temp.ok('batas 10 hari kerja dari 7 Des 09.20 = 21 Des 09.20', due_at = '2026-12-21 09:20+07') FROM v_board WHERE package_id = :'pkg';
SELECT pg_temp.ok('batas waktu dan lama waktu saling cocok', bool_and(working_seconds(t, add_working_seconds(t, n)) = n))
  FROM generate_series('2026-12-01 00:00+07'::timestamptz, '2027-01-05', interval '7 hours 13 minutes') t, unnest(ARRAY[1, 3600, 86400, 5*86400 + 77]::bigint[]) n;
SELECT pg_temp.ok('target P2 proses finance disalin: 10 hari', sla_target_days = 10) FROM project_events WHERE id = :'last_move';
SELECT pg_temp.ok('board: terlewat dan berada di Finance', sla_status = 'late' AND party_name = 'Finance') FROM v_board WHERE package_id = :'pkg';
UPDATE sla_policies SET target_days = 99 WHERE stage_id = (SELECT id FROM stages WHERE name = 'Proses finance');
SELECT pg_temp.ok('mengubah SLA tidak mengubah riwayat', target_days = 10) FROM v_board WHERE package_id = :'pkg';

\echo '--- log project: rantai dan koreksi'
SELECT pg_temp.ok('nomor urut dan rujukan sebelumnya utuh',
  bool_and(e.seq = 1 OR prev.seq = e.seq - 1)) FROM project_events e LEFT JOIN project_events prev ON prev.id = e.prev_event_id;
SELECT pg_temp.rejects('mengubah log project', 'UPDATE project_events SET summary = ''x''', 'permission denied');
SELECT pg_temp.rejects('menghapus log project', 'DELETE FROM project_events', 'permission denied');
SELECT pg_temp.rejects('perpindahan mundur waktu', format('SELECT pg_temp.move(%L, ''BAST'', ''Internal'', ''2026-12-01'')', :'pkg'), 'lebih awal');
SELECT pg_temp.rejects('kejadian di masa depan', format('SELECT pg_temp.move(%L, ''BAST'', ''Internal'', now() + interval ''1 day'')', :'pkg'), 'masa depan');
INSERT INTO project_events (project_id, package_id, event_type, occurred_at, summary, corrects_event_id, correction_action, corrected_occurred_at)
  SELECT :'prj', :'pkg', 'correction', now(), 'Tanggal pengembalian RF diperbaiki', event_id, 'amend', '2026-12-03 15:10+07'
  FROM v_transitions WHERE package_id = :'pkg' AND seq = 5;
SELECT pg_temp.ok('koreksi mengubah durasi: finance berkurang, internal bertambah tepat 1 hari',
  (SELECT array_agg(work_seconds ORDER BY seq) FROM v_segments WHERE package_id = :'pkg' AND ended_at IS NOT NULL)
  = ARRAY[3*86400, 6*86400, 2*86400 + 19800, 7*86400 + 2400, 86400 + 65400]::bigint[]);
SELECT pg_temp.ok('kejadian asli tidak berubah', occurred_at = '2026-12-04 15:10+07') FROM project_events WHERE package_id = :'pkg' AND seq = 5;
SELECT pg_temp.rejects('koreksi melewati kejadian sesudahnya', format($q$INSERT INTO project_events (project_id, package_id, event_type, occurred_at, summary, corrects_event_id, correction_action, corrected_occurred_at)
  SELECT %L, %L, 'correction', now(), 'x', event_id, 'amend', '2026-12-10' FROM v_transitions WHERE package_id = %L AND seq = 5$q$, :'prj', :'pkg', :'pkg'), 'di antara');

INSERT INTO project_events (project_id, event_type, occurred_at, summary) VALUES (:'prj', 'note', '2026-12-01 10:15:47.123+07', 'Uji menit');
SELECT pg_temp.ok('waktu kejadian dibulatkan ke menit', occurred_at = '2026-12-01 10:15+07') FROM project_events WHERE summary = 'Uji menit';

\echo '--- jeda'
SELECT pg_temp.move(:'jasa', 'Pengajuan RF', 'Internal', '2026-12-07 09:00+07') IS NOT NULL;
SELECT pg_temp.move(:'jasa', 'Pengajuan RF', 'Internal', '2026-12-08 09:00+07', 'Menunggu paket lain') IS NOT NULL;
SELECT pg_temp.ok('menunggu paket lain menghentikan SLA', sla_status = 'paused' AND used_seconds = 86400 AND due_at IS NULL) FROM v_board WHERE package_id = :'jasa';
SELECT pg_temp.move(:'jasa', 'Pengajuan RF', 'Internal', now()) IS NOT NULL;
SELECT pg_temp.ok('lanjut setelah jeda tidak mengulang dari nol', used_seconds BETWEEN 86400 AND 86460 AND sla_status = 'ok' AND add_working_seconds(date_trunc('minute', now()), 86400) = due_at) FROM v_board WHERE package_id = :'jasa';

\echo '--- follow up'
CREATE FUNCTION pg_temp.followup(pkg uuid, resp text, why text) RETURNS uuid LANGUAGE sql AS $$
  WITH e AS (INSERT INTO project_events (project_id, package_id, event_type, occurred_at, summary)
    SELECT project_id, id, 'followup', now(), 'Follow up ke Bu Rina' FROM packages WHERE id = pkg RETURNING id, package_id)
  INSERT INTO followups (event_id, package_id, party_id, contact_name, channel_id, question, response, answer, next_action, next_action_by, no_evidence_reason)
  SELECT e.id, e.package_id, p.id, 'Bu Rina', c.id, 'Kapan PO terbit?', resp, 'Menunggu tanda tangan', 'Telepon lagi', app_user_id(), why
  FROM e, parties p, channels c WHERE p.name = 'Finance' AND c.name = 'WhatsApp' RETURNING id
$$;
SELECT pg_temp.rejects('follow up tanpa bukti', format('SELECT pg_temp.followup(%L, ''answered'', NULL)', :'pkg'), 'wajib punya bukti');
SELECT pg_temp.rejects('dijanjikan tanpa tanggal', format('SELECT pg_temp.followup(%L, ''promised'', ''lisan'')', :'pkg'), 'tanggal janji');
SELECT pg_temp.followup(:'pkg', 'promised', 'Bicara langsung') AS fu \gset
INSERT INTO commitments (followup_id, what, promised_for) VALUES (:'fu', 'PO terbit', '2026-12-18');
SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
SELECT pg_temp.ok('janji lewat tanggal dihitung meleset', followup_count = 1 AND missed_commitments = 1) FROM v_party_time WHERE package_id = :'pkg' AND party_name = 'Finance';
SELECT pg_temp.rejects('bola ke pihak luar tanpa bukti', format($q$INSERT INTO project_events (project_id, package_id, event_type, occurred_at, summary, stage_id, party_id)
  SELECT %L, %L, 'transition', now(), 'x', s.id, p.id FROM stages s, parties p WHERE s.name = 'Pengerjaan vendor' AND p.name = 'Vendor'$q$, :'prj', :'pkg'), 'wajib punya bukti');

\echo '--- RF, PO, BAST'
SELECT pg_temp.rejects('selesai tanpa BAST', format($q$INSERT INTO project_events (project_id, package_id, event_type, occurred_at, summary, outcome) VALUES (%L, %L, 'closed', now(), 'x', 'completed')$q$, :'prj', :'pkg'), 'BAST');
INSERT INTO requisitions (package_id, number, submitted_on) VALUES (:'pkg', 'RF-2026-0142', '2026-11-24') RETURNING id AS rf \gset
INSERT INTO requisitions (package_id, number, submitted_on) VALUES (:'pkg', 'RF-2026-0144', '2026-11-25') RETURNING id AS rf2 \gset
SELECT pg_temp.ok('satu paket boleh punya beberapa RF', rf_numbers = ARRAY['RF-2026-0142', 'RF-2026-0144']) FROM v_board WHERE package_id = :'pkg';
SELECT pg_temp.rejects('nomor RF yang sama di paket lain', format($q$INSERT INTO requisitions (package_id, number, submitted_on) VALUES (%L, 'rf-2026-0144', now())$q$, :'jasa'), 'number_key');
SELECT pg_temp.rejects('kejadian memakai RF milik paket lain', format($q$INSERT INTO project_events (project_id, package_id, event_type, occurred_at, summary, requisition_id) VALUES (%L, %L, 'note', now(), 'x', %L)$q$, :'prj', :'jasa', :'rf2'), 'foreign key');
INSERT INTO purchase_orders (requisition_id, vendor_id, kind, number, issued_on) SELECT :'rf', id, 'PO', 'PO-2026-0101', now() FROM vendors RETURNING id AS po \gset
SELECT pg_temp.rejects('PO kedua untuk RF yang sama', format($q$INSERT INTO purchase_orders (requisition_id, vendor_id, kind, number, issued_on) SELECT %L, id, 'PO', 'PO-2', now() FROM vendors$q$, :'rf'), 'one_per_rf');
INSERT INTO handovers (purchase_order_id, number, signed_on) VALUES (:'po', 'BAST-1', now());
SELECT pg_temp.ok('status tiap RF terpisah', array_agg(status ORDER BY rf_number) = ARRAY['done', 'waiting_po']) FROM v_requisitions WHERE package_id = :'pkg';
SELECT pg_temp.rejects('selesai padahal satu RF belum punya PO', format($q$INSERT INTO project_events (project_id, package_id, event_type, occurred_at, summary, outcome) VALUES (%L, %L, 'closed', now(), 'x', 'completed')$q$, :'prj', :'pkg'), 'semua RF');
SELECT pg_temp.rejects('soft delete RF', 'UPDATE requisitions SET deleted_at = now()', 'batalkan');
SELECT pg_temp.rejects('soft delete project yang sudah punya RF', 'UPDATE projects SET deleted_at = now()', 'Sudah ada RF');
SELECT pg_temp.ok('cari nomor PO menemukan seluruh riwayat paket', count(*) = 8) FROM v_project_log WHERE search_text ILIKE '%po-2026-0101%';
SELECT pg_temp.ok('cari nama kontak', count(*) = 1) FROM v_project_log WHERE search_text ILIKE '%bu rina%';

UPDATE requisitions SET cancelled_at = now(), cancel_reason = 'Digabung' WHERE id = :'rf2';
INSERT INTO project_events (project_id, package_id, event_type, occurred_at, summary, outcome) VALUES (:'prj', :'pkg', 'closed', now(), 'Selesai', 'completed');
SELECT pg_temp.ok('selesai setelah semua RF aktif punya BAST', sla_status = 'closed') FROM v_board WHERE package_id = :'pkg';

\echo '--- catatan rilis'
SELECT pg_temp.rejects('aplikasi menulis catatan rilis', $q$INSERT INTO deployments (app_env, action, outcome, version, git_commit, built_at, deployed_by) VALUES ('development', 'deploy', 'success', '1', repeat('a', 40), now(), 'x')$q$, 'permission denied');
SELECT pg_temp.ok('aplikasi bisa membaca versi migrasi', count(*) >= 9) FROM schema_migrations;

\echo '--- soft delete'
SELECT pg_temp.rejects('hapus permanen', 'DELETE FROM vendors', 'permission denied');
INSERT INTO vendors (name) VALUES ('CV Salah Ketik');
UPDATE vendors SET deleted_at = '2000-01-01' WHERE name = 'CV Salah Ketik';
SELECT pg_temp.ok('waktu dan pelaku penghapusan diisi database', deleted_at = now() AND deleted_by = :'uid') FROM vendors WHERE name = 'CV Salah Ketik';
SELECT pg_temp.rejects('mengubah data yang sudah dihapus', $q$UPDATE vendors SET phone = '1' WHERE name = 'CV Salah Ketik'$q$, 'sudah dihapus');
INSERT INTO vendors (name) VALUES ('CV Salah Ketik');
SELECT pg_temp.ok('nama yang sudah dihapus bisa dipakai lagi', count(*) = 2) FROM vendors WHERE name = 'CV Salah Ketik';
SELECT pg_temp.rejects('P1 tanpa alasan', $q$INSERT INTO projects (name, priority_id, pic_id) SELECT 'x', id, app_user_id() FROM priorities WHERE code = 'P1'$q$, 'wajib disertai alasan');

\echo '--- log sistem'
INSERT INTO system_logs (log_class, source, action, user_id, resource_type) VALUES ('read', 'api', 'read', :'uid', 'packages');
SELECT pg_temp.ok('soft delete tercatat', count(*) = 1) FROM system_logs WHERE action = 'soft_delete' AND resource_type = 'vendors' AND user_id = :'uid';
SELECT pg_temp.ok('nilai lama dan baru tercatat', bool_and((old_data->>'target_days')::int = ANY (ARRAY[5,10,14,20]) AND new_data->>'target_days' = '99'))
  FROM system_logs WHERE action = 'update' AND resource_type = 'sla_policies';
SELECT pg_temp.ok('password tidak ikut tercatat', count(*) = 0) FROM system_logs WHERE new_data::text LIKE '%HASH-RAHASIA%';
SELECT pg_temp.rejects('mengubah log sistem', 'UPDATE system_logs SET action = ''x''', 'permission denied');
SELECT pg_temp.rejects('menghapus log sistem', 'DELETE FROM system_logs', 'permission denied');
SELECT pg_temp.rejects('mengosongkan log sistem', 'TRUNCATE system_logs', 'permission denied');

\echo '--- penghapusan isi bukti'
SELECT id AS att FROM attachments ORDER BY id LIMIT 1 \gset
SELECT pg_temp.rejects('hapus isi bukti tanpa alasan', format('INSERT INTO attachment_redactions (attachment_id, reason) VALUES (%L, '' '')', :'att'), 'violates check');
INSERT INTO attachment_redactions (attachment_id, reason) VALUES (:'att', 'Salah unggah');
SELECT pg_temp.ok('pelaku penghapusan isi bukti diisi database', redacted_by = :'uid') FROM attachment_redactions;
SELECT pg_temp.rejects('mengubah catatan penghapusan', 'UPDATE attachment_redactions SET reason = ''x''', 'permission denied');
SELECT pg_temp.ok('catatan bukti tetap ada', count(*) = 1) FROM attachments WHERE id = :'att';
\echo '--- password awal dan batas login'
SELECT pg_temp.ok('pengguna baru tidak wajib ganti password kecuali ditandai', NOT must_change_password) FROM users WHERE username = 'dimas';
UPDATE users SET must_change_password = true WHERE username = 'dimas';
SELECT pg_temp.ok('penanda ganti password bisa diisi aplikasi', must_change_password) FROM users WHERE username = 'dimas';
SELECT pg_temp.ok('batas login dan sesi ada di settings, berupa angka positif',
  count(*) = 5 AND bool_and((value #>> '{}')::int > 0)) FROM settings
  WHERE key IN ('auth.session_hours', 'auth.login_max_failures', 'auth.login_max_failures_ip', 'auth.login_window_minutes', 'auth.password_min_length');
SELECT pg_temp.ok('aplikasi bisa membaca migrasi terbaru', count(*) = 1) FROM schema_migrations WHERE file LIKE '%0011_%';
\echo '--- perlu di-follow up hari ini'
INSERT INTO projects (name, priority_id, pic_id) SELECT 'Proyektor ruang kuliah', id, :'uid' FROM priorities WHERE code = 'P3';
INSERT INTO packages (project_id, package_type_id, workflow_id, name)
  SELECT j.id, t.id, w.id, t.name FROM projects j, package_types t, workflows w WHERE j.name = 'Proyektor ruang kuliah' AND t.name IN ('Barang', 'Jasa');
SELECT p.id AS lama FROM packages p JOIN projects j ON j.id = p.project_id WHERE j.name = 'Proyektor ruang kuliah' AND p.name = 'Barang' \gset
SELECT p.id AS baru FROM packages p JOIN projects j ON j.id = p.project_id WHERE j.name = 'Proyektor ruang kuliah' AND p.name = 'Jasa' \gset
SELECT pg_temp.move(:'lama', 'Spesifikasi', 'Internal', now() - interval '20 days');
SELECT pg_temp.move(:'baru', 'Spesifikasi', 'Internal', now() - interval '1 hour');
SET CONSTRAINTS ALL IMMEDIATE;
SELECT pg_temp.ok('paket tanpa kejadian baru lebih dari 5 hari kerja perlu dikonfirmasi', is_stale AND NOT is_scheduled) FROM v_followup_due WHERE package_id = :'lama';
SELECT pg_temp.ok('paket yang baru bergerak tidak masuk daftar', NOT is_stale AND NOT is_scheduled) FROM v_followup_due WHERE package_id = :'baru';
WITH e AS (INSERT INTO project_events (project_id, package_id, event_type, occurred_at, summary)
  SELECT project_id, id, 'followup', now(), 'Follow up ke Pak Hadi' FROM packages WHERE id = :'baru' RETURNING id, package_id)
INSERT INTO followups (event_id, package_id, party_id, contact_name, channel_id, question, response, answer, next_action, next_action_by, next_followup_on, no_evidence_reason)
SELECT e.id, e.package_id, p.id, 'Pak Hadi', c.id, 'Kapan spesifikasi siap?', 'answered', 'Besok', 'Tanya lagi', app_user_id(),
       (now() AT TIME ZONE app_timezone())::date, 'Lupa simpan tangkapan layar'
FROM e, parties p, channels c WHERE p.name = 'Internal' AND c.name = 'WhatsApp';
SET CONSTRAINTS ALL IMMEDIATE;
SELECT pg_temp.ok('jadwal follow up yang sudah tiba masuk daftar', is_scheduled AND NOT is_stale AND next_action = 'Tanya lagi') FROM v_followup_due WHERE package_id = :'baru';
SELECT pg_temp.ok('paket yang sudah ditutup tidak masuk daftar', count(*) = 0) FROM v_followup_due f JOIN v_board b USING (package_id) WHERE b.outcome IS NOT NULL;
SELECT pg_temp.ok('aplikasi bisa membaca daftar follow up', has_table_privilege('app_rw', 'v_followup_due', 'SELECT'));
\echo '--- kunci pengulangan dan dokumen per tahap'
INSERT INTO idempotency_keys (user_id, key, request_hash, response_status, response_body)
  VALUES (:'uid', 'kunci-uji-1', repeat('b', 64), 201, '{"ok": true}');
SELECT pg_temp.rejects('kunci yang sama dua kali', format($q$INSERT INTO idempotency_keys (user_id, key, request_hash, response_status, response_body) VALUES (%L, 'kunci-uji-1', repeat('c', 64), 201, '{}')$q$, :'uid'), 'duplicate key');
SELECT pg_temp.rejects('mengubah kunci pengulangan', 'UPDATE idempotency_keys SET response_status = 200', 'permission denied');
SELECT pg_temp.rejects('kunci terlalu pendek', format($q$INSERT INTO idempotency_keys (user_id, key, request_hash, response_status, response_body) VALUES (%L, 'x', repeat('c', 64), 201, '{}')$q$, :'uid'), 'violates check');
SELECT pg_temp.ok('tahap bawaan menandai dokumen yang dibutuhkan',
  (SELECT array_agg(coalesce(requires_document, '-') ORDER BY position) FROM stages)
  = ARRAY['-', '-', '-', '-', 'rf', 'po', 'po', 'po']);
ROLLBACK;
\echo 'SEMUA UJI LULUS'
