-- Data contoh seperti gambar 01-03, untuk membandingkan tampilan board dengan mockup.
-- Hanya untuk stack uji terpisah (ops/uji/tampilan-board.sh), jangan dijalankan di database sungguhan.
-- Pemanggil mengisi :uid (pencatat) lewat psql -v.
\set ON_ERROR_STOP 1
BEGIN;
SELECT set_config('app.user_id', :'uid', true);

-- Waktu yang berjarak sekian jam kerja dari sekarang (mundur), supaya angka "x dari y hari" mirip mockup.
CREATE FUNCTION pg_temp.ago(hours numeric) RETURNS timestamptz LANGUAGE plpgsql AS $$
DECLARE t timestamptz := now();
BEGIN
  WHILE working_seconds(t, now()) < hours * 3600 LOOP t := t - interval '30 minutes'; END LOOP;
  RETURN t;
END $$;

CREATE FUNCTION pg_temp.paket(project text, code text, paket text, tahap text, pihak text, jam numeric,
                              alasan text DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE prj uuid; pkg uuid; st uuid; pa uuid; at timestamptz := pg_temp.ago(jam);
BEGIN
  SELECT id INTO prj FROM projects WHERE name = project;
  IF prj IS NULL THEN
    INSERT INTO projects (name, priority_id, priority_reason, pic_id)
      SELECT project, id, CASE WHEN requires_reason THEN 'Layanan berhenti' END, app_user_id() FROM priorities WHERE priorities.code = paket.code
      RETURNING id INTO prj;
  END IF;
  INSERT INTO packages (project_id, package_type_id, workflow_id, name)
    SELECT prj, t.id, w.id, paket FROM package_types t, workflows w WHERE t.name = paket ORDER BY w.id LIMIT 1 RETURNING id INTO pkg;
  SELECT s.id INTO st FROM stages s JOIN packages p ON p.workflow_id = s.workflow_id WHERE p.id = pkg AND s.name = tahap;
  SELECT id INTO pa FROM parties WHERE name = pihak;
  INSERT INTO project_events (project_id, package_id, event_type, occurred_at, summary) VALUES (prj, pkg, 'created', at, 'Project dibuat');
  INSERT INTO project_events (project_id, package_id, event_type, occurred_at, summary, stage_id, party_id)
    VALUES (prj, pkg, 'transition', at, tahap, st, pa);
  IF alasan IS NOT NULL THEN
    INSERT INTO project_events (project_id, package_id, event_type, occurred_at, summary, stage_id, party_id, reason_id)
      SELECT prj, pkg, 'transition', at + interval '1 hour', 'Ditunda', st, pa, id FROM reasons WHERE name = alasan;
  END IF;
  RETURN pkg;
END $$;

CREATE FUNCTION pg_temp.rf(pkg uuid, nomor text, po text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r uuid;
BEGIN
  INSERT INTO requisitions (package_id, number, submitted_on) VALUES (pkg, nomor, current_date - 10) RETURNING id INTO r;
  IF po IS NOT NULL THEN
    INSERT INTO purchase_orders (requisition_id, vendor_id, kind, number, issued_on)
      SELECT r, id, CASE WHEN po LIKE 'SPK%' THEN 'SPK' ELSE 'PO' END, po, current_date - 5 FROM vendors ORDER BY id LIMIT 1;
  END IF;
END $$;

CREATE FUNCTION pg_temp.jadwal(pkg uuid, kontak text, pihak text, lanjut text) RETURNS void LANGUAGE sql AS $$
  WITH e AS (INSERT INTO project_events (project_id, package_id, event_type, occurred_at, summary)
    SELECT project_id, id, 'followup', now() - interval '2 hours', 'Follow up ke ' || kontak FROM packages WHERE id = pkg RETURNING id, package_id)
  INSERT INTO followups (event_id, package_id, party_id, contact_name, channel_id, question, response, answer, next_action, next_action_by, next_followup_on, no_evidence_reason)
  SELECT e.id, e.package_id, p.id, kontak, (SELECT id FROM channels ORDER BY position LIMIT 1), 'Bagaimana kabarnya?', 'answered', 'Sedang diproses',
         lanjut, app_user_id(), (now() AT TIME ZONE app_timezone())::date, 'Lewat telepon'
  FROM e, parties p WHERE p.name = pihak
$$;

INSERT INTO vendors (name) SELECT 'PT Contoh Sejahtera' WHERE NOT EXISTS (SELECT 1 FROM vendors);

SELECT pg_temp.paket('UPS ruang server', 'P1', 'Barang', 'Pembanding', 'Internal', 2 * 24 + 6);
SELECT pg_temp.paket('Kursi lab komputer', 'P4', 'Barang', 'Spesifikasi', 'Internal', 1 * 24 + 2);
SELECT pg_temp.paket('Access point Gedung A', 'P2', 'Barang', 'Proses finance', 'Finance', 14 * 24) AS ap \gset
SELECT pg_temp.rf(:'ap', 'RF-2026-0148');
SELECT pg_temp.rf(:'ap', 'RF-2026-0149');
SELECT pg_temp.jadwal(:'ap', 'Bu Rina', 'Finance', 'Tanya kepastian PO ke Bu Rina');
SELECT pg_temp.paket('Server backup', 'P1', 'Barang', 'Proses finance', 'Finance', 2 * 24 + 3) AS sb \gset
SELECT pg_temp.rf(:'sb', 'RF-2026-0153');
SELECT pg_temp.paket('Lisensi antivirus', 'P3', 'Lisensi', 'Proses finance', 'Finance', 3 * 24 + 1) AS la \gset
SELECT pg_temp.rf(:'la', 'RF-2026-0151');
SELECT pg_temp.paket('CCTV area parkir', 'P2', 'Barang', 'Pengerjaan vendor', 'Vendor', 26 * 24) AS cc \gset
SELECT pg_temp.rf(:'cc', 'RF-2026-0140', 'PO-2026-0088');
SELECT pg_temp.jadwal(:'cc', 'Pak Hadi', 'Vendor', 'Minta jadwal kirim sisa 6 unit ke Pak Hadi');
SELECT pg_temp.paket('Proyektor ruang kuliah', 'P3', 'Barang', 'Penawaran vendor', 'Vendor', 2 * 24 + 1);
SELECT pg_temp.paket('Access point Gedung A', 'P2', 'Jasa', 'PO/SPK terbit', 'Finance', 3 * 24, 'Menunggu paket lain') AS apj \gset
SELECT pg_temp.rf(:'apj', 'RF-2026-0150', 'SPK-2026-0097');
SELECT pg_temp.paket('CCTV area parkir', 'P2', 'Jasa', 'Pengerjaan vendor', 'Vendor', 5 * 24, 'Ditunda') AS ccj \gset
SELECT pg_temp.rf(:'ccj', 'RF-2026-0141', 'SPK-2026-0091');
COMMIT;
SELECT count(*) || ' paket contoh' FROM v_board WHERE outcome IS NULL;
