-- 0008: satu paket boleh punya beberapa RF, dan SLA dihitung sampai ke jam.

-- ---------------------------------------------------------------- waktu kerja
-- 1 hari kerja = 24 jam yang jatuh pada hari kerja. Sabtu, Minggu, dan hari libur dilewati.
--   Senin 17.00 -> Selasa 17.00 = 1 hari kerja
--   Jumat 17.00 -> Senin 17.00  = 1 hari kerja
--   Sabtu 10.00 -> mulai dihitung Senin 00.00

DROP VIEW v_party_days, v_board, v_segments;
DROP FUNCTION working_days(timestamptz, timestamptz);

CREATE FUNCTION app_timezone() RETURNS text
LANGUAGE sql STABLE AS
$$ SELECT coalesce(setting('app.timezone') #>> '{}', 'Asia/Jakarta') $$;

CREATE FUNCTION is_working_day(d date) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM work_days WHERE iso_day = extract(isodow FROM d) AND is_working AND deleted_at IS NULL)
     AND NOT EXISTS (SELECT 1 FROM holidays WHERE day = d AND deleted_at IS NULL)
$$;

CREATE FUNCTION working_seconds(from_at timestamptz, to_at timestamptz) RETURNS bigint
LANGUAGE sql STABLE AS $$
  WITH tz AS MATERIALIZED (SELECT app_timezone() AS name),
  days AS (
    SELECT g.d::date AS d, g.d AT TIME ZONE tz.name AS starts, (g.d + interval '1 day') AT TIME ZONE tz.name AS ends
    FROM tz, generate_series(date_trunc('day', from_at AT TIME ZONE tz.name),
                             date_trunc('day', to_at AT TIME ZONE tz.name), interval '1 day') AS g(d)
  )
  SELECT coalesce(floor(sum(extract(epoch FROM least(to_at, ends) - greatest(from_at, starts)))), 0)::bigint
  FROM days WHERE to_at > from_at AND ends > from_at AND starts < to_at AND is_working_day(d)
$$;

-- Kebalikannya: kapan sekian detik waktu kerja habis. Dipakai untuk menampilkan batas waktu.
CREATE FUNCTION add_working_seconds(from_at timestamptz, secs bigint) RETURNS timestamptz
LANGUAGE plpgsql STABLE AS $$
DECLARE
  tz text := app_timezone();
  d date := (from_at AT TIME ZONE tz)::date;
  cur timestamptz := from_at; day_end timestamptz; room numeric; remaining numeric := secs;
BEGIN
  FOR i IN 1..3660 LOOP
    day_end := (d + 1)::timestamp AT TIME ZONE tz;
    IF is_working_day(d) THEN
      room := extract(epoch FROM day_end - cur);
      IF remaining <= room THEN RETURN cur + make_interval(secs => remaining::double precision); END IF;
      remaining := remaining - room;
    END IF;
    d := d + 1;
    cur := day_end;
  END LOOP;
  RETURN NULL;  -- tidak ada hari kerja yang diatur
END $$;

-- ---------------------------------------------------------------- beberapa RF per paket
-- 1 RF tetap hanya punya 1 PO/SPK (purchase_orders_one_per_rf).

DROP INDEX requisitions_one_per_package;
CREATE INDEX requisitions_package_idx ON requisitions (package_id);
ALTER TABLE requisitions ADD UNIQUE (id, package_id);

-- RF yang dibahas sebuah kejadian. Kosong = seluruh paket.
ALTER TABLE project_events ADD COLUMN requisition_id uuid7;
ALTER TABLE project_events ADD FOREIGN KEY (requisition_id, package_id) REFERENCES requisitions (id, package_id);
ALTER TABLE project_events ADD CHECK (requisition_id IS NULL OR package_id IS NOT NULL);
CREATE INDEX ON project_events (requisition_id) WHERE requisition_id IS NOT NULL;

-- Satu baris per RF beserta PO/SPK dan BAST-nya.
CREATE VIEW v_requisitions AS
SELECT r.id AS requisition_id, r.package_id, r.number AS rf_number, r.submitted_on, r.amount AS rf_amount,
       o.id AS purchase_order_id, o.kind AS po_kind, o.number AS po_number, o.issued_on, o.vendor_id, o.delivery_due,
       h.id AS handover_id, h.number AS handover_number, h.signed_on,
       CASE WHEN r.cancelled_at IS NOT NULL THEN 'cancelled'
            WHEN o.id IS NULL THEN 'waiting_po'
            WHEN h.id IS NULL THEN 'waiting_handover'
            ELSE 'done' END AS status
FROM requisitions r
LEFT JOIN purchase_orders o ON o.requisition_id = r.id AND o.cancelled_at IS NULL
LEFT JOIN handovers h ON h.purchase_order_id = o.id AND h.cancelled_at IS NULL;

CREATE OR REPLACE FUNCTION prepare_project_event() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  stream uuid := coalesce(NEW.package_id::uuid, NEW.project_id::uuid);
  last_event project_events; target project_events;
  cur v_transitions; lo timestamptz; hi timestamptz; rsn reasons;
  look_up boolean := false;
BEGIN
  NEW.recorded_at := clock_timestamp();
  NEW.recorded_by := app_user_id();
  IF NEW.recorded_by IS NULL THEN
    RAISE EXCEPTION 'app.user_id belum diisi' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF greatest(NEW.occurred_at, NEW.corrected_occurred_at) > NEW.recorded_at + interval '5 minutes' THEN
    RAISE EXCEPTION 'Waktu kejadian tidak boleh di masa depan' USING ERRCODE = 'check_violation';
  END IF;

  -- Satu rantai ditulis bergantian, jadi nomor urut tidak pernah ganda atau bolong.
  PERFORM pg_advisory_xact_lock(hashtextextended(stream::text, 0));
  SELECT * INTO last_event FROM project_events WHERE stream_id = stream ORDER BY seq DESC LIMIT 1;
  NEW.seq := coalesce(last_event.seq, 0) + 1;
  NEW.prev_event_id := last_event.id;

  IF NEW.event_type IN ('transition', 'closed') THEN
    SELECT max(started_at) INTO lo FROM v_transitions WHERE package_id = NEW.package_id;
    IF NEW.occurred_at < lo THEN
      RAISE EXCEPTION 'Perpindahan tidak boleh lebih awal dari perpindahan terakhir (%). Gunakan koreksi.', lo
        USING ERRCODE = 'check_violation';
    END IF;
    look_up := NEW.event_type = 'transition';

  ELSIF NEW.event_type = 'correction' THEN
    SELECT * INTO target FROM project_events WHERE id = NEW.corrects_event_id;
    IF target.stream_id IS DISTINCT FROM stream THEN
      RAISE EXCEPTION 'Koreksi harus berada di rantai yang sama' USING ERRCODE = 'check_violation';
    ELSIF target.event_type = 'correction' THEN
      RAISE EXCEPTION 'Koreksi kejadian aslinya, bukan koreksinya' USING ERRCODE = 'check_violation';
    END IF;

    IF target.event_type IN ('transition', 'closed') THEN
      SELECT * INTO cur FROM v_transitions WHERE event_id = target.id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Kejadian ini sudah dibatalkan' USING ERRCODE = 'check_violation';
      END IF;
      SELECT max(started_at) FILTER (WHERE seq < target.seq), min(started_at) FILTER (WHERE seq > target.seq)
        INTO lo, hi FROM v_transitions WHERE package_id = NEW.package_id;
      IF NEW.correction_action = 'void' AND lo IS NULL THEN
        RAISE EXCEPTION 'Tahap pertama tidak bisa dibatalkan' USING ERRCODE = 'check_violation';
      ELSIF NEW.correction_action = 'amend' THEN
        NEW.corrected_occurred_at := coalesce(NEW.corrected_occurred_at, cur.started_at);
        IF NEW.corrected_occurred_at < lo OR NEW.corrected_occurred_at > hi THEN
          RAISE EXCEPTION 'Waktu koreksi harus di antara % dan %', lo, coalesce(hi::text, 'sekarang')
            USING ERRCODE = 'check_violation';
        END IF;
        IF target.event_type = 'transition' THEN
          look_up := (NEW.stage_id IS NOT NULL AND NEW.stage_id <> cur.stage_id)
                  OR (NEW.party_id IS NOT NULL AND NEW.party_id <> cur.party_id);
          NEW.stage_id  := coalesce(NEW.stage_id, cur.stage_id);
          NEW.party_id  := coalesce(NEW.party_id, cur.party_id);
          NEW.reason_id := coalesce(NEW.reason_id, cur.reason_id);
          IF NOT look_up THEN
            NEW.sla_target_days := cur.sla_target_days;
            NEW.sla_warning_pct := cur.sla_warning_pct;
          END IF;
        END IF;
      END IF;
    END IF;
  END IF;

  IF NEW.stage_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM packages p JOIN stages s ON s.workflow_id = p.workflow_id
       WHERE p.id = NEW.package_id AND s.id = NEW.stage_id) THEN
    RAISE EXCEPTION 'Tahap ini bukan bagian dari alur kerja paket' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO rsn FROM reasons WHERE id = NEW.reason_id;
  NEW.is_paused := coalesce(rsn.pauses_sla, false);
  IF NEW.outcome = 'cancelled' AND rsn.kind IS DISTINCT FROM 'cancel' THEN
    RAISE EXCEPTION 'Pembatalan wajib disertai alasan batal' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.outcome = 'completed' AND (
       NOT EXISTS (SELECT 1 FROM requisitions WHERE package_id = NEW.package_id AND cancelled_at IS NULL)
       OR EXISTS (SELECT 1 FROM v_requisitions WHERE package_id = NEW.package_id AND status IN ('waiting_po', 'waiting_handover'))) THEN
    RAISE EXCEPTION 'Paket hanya bisa selesai setelah semua RF punya PO/SPK dan BAST' USING ERRCODE = 'check_violation';
  END IF;

  IF look_up THEN
    NEW.sla_target_days := NULL;
    NEW.sla_warning_pct := NULL;
    SELECT s.target_days, s.warning_pct INTO NEW.sla_target_days, NEW.sla_warning_pct
    FROM sla_policies s JOIN projects p ON p.priority_id = s.priority_id
    WHERE p.id = NEW.project_id AND s.stage_id = NEW.stage_id AND s.party_id = NEW.party_id
      AND s.is_active AND s.deleted_at IS NULL;
  END IF;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------- view

-- Setiap rentang waktu paket dipegang satu pihak. Dihitung dari log, jadi tidak bisa berbeda dari log.
CREATE VIEW v_segments AS
SELECT s.*, working_seconds(s.started_at, coalesce(s.ended_at, now())) AS work_seconds
FROM (
  SELECT t.*, lead(t.started_at) OVER (PARTITION BY t.package_id ORDER BY t.seq) AS ended_at
  FROM v_transitions t
) s
WHERE s.event_type = 'transition';

-- Satu baris per paket untuk board.
-- Urutan board: ORDER BY sla_rank, priority_level, remaining_seconds
CREATE VIEW v_board AS
WITH last_t AS (
  SELECT DISTINCT ON (package_id) * FROM v_transitions ORDER BY package_id, seq DESC
), runs AS (
  -- Jeda lalu lanjut di tahap dan pihak yang sama tidak mengulang hitungan dari nol.
  SELECT x.*, sum(x.is_new) OVER (PARTITION BY x.package_id ORDER BY x.seq) AS run_no
  FROM (SELECT s.*, CASE WHEN (s.stage_id, s.party_id) IS DISTINCT FROM
                 (lag(s.stage_id) OVER w, lag(s.party_id) OVER w) THEN 1 ELSE 0 END AS is_new
        FROM v_segments s WINDOW w AS (PARTITION BY s.package_id ORDER BY s.seq)) x
), used AS (
  SELECT DISTINCT ON (package_id) package_id, run_no,
         sum(CASE WHEN is_paused THEN 0 ELSE work_seconds END) OVER (PARTITION BY package_id, run_no)::bigint AS used_seconds,
         sum(CASE WHEN is_paused OR ended_at IS NULL THEN 0 ELSE work_seconds END) OVER (PARTITION BY package_id, run_no)::bigint AS used_before
  FROM runs ORDER BY package_id, seq DESC
), latest_followup AS (
  SELECT DISTINCT ON (f.package_id) f.package_id, e.occurred_at, f.next_followup_on, f.next_action
  FROM followups f JOIN project_events e ON e.id = f.event_id
  WHERE NOT EXISTS (SELECT 1 FROM project_events c WHERE c.corrects_event_id = e.id AND c.correction_action = 'void')
  ORDER BY f.package_id, e.occurred_at DESC, e.seq DESC
), base AS (
  SELECT p.id AS package_id, p.project_id, j.name AS project_name, p.name AS package_name,
         rq.rf_numbers, rq.po_numbers,
         pr.code AS priority_code, pr.level AS priority_level, j.due_date, j.pic_id,
         t.stage_id, st.name AS stage_name, t.party_id, pa.name AS party_name,
         t.outcome, t.is_paused, rs.name AS pause_reason, t.started_at,
         t.sla_target_days AS target_days, t.sla_warning_pct AS warning_pct, u.used_seconds, u.used_before,
         lf.occurred_at AS last_followup_at, lf.next_followup_on, lf.next_action
  FROM packages p
  JOIN projects j    ON j.id = p.project_id AND j.deleted_at IS NULL
  JOIN priorities pr ON pr.id = j.priority_id
  LEFT JOIN last_t t ON t.package_id = p.id
  LEFT JOIN used u   ON u.package_id = p.id
  LEFT JOIN stages st  ON st.id = t.stage_id
  LEFT JOIN parties pa ON pa.id = t.party_id
  LEFT JOIN reasons rs ON rs.id = t.reason_id AND t.is_paused
  LEFT JOIN LATERAL (
    SELECT array_agg(v.rf_number ORDER BY v.submitted_on, v.requisition_id) AS rf_numbers,
           array_agg(v.po_number ORDER BY v.submitted_on, v.requisition_id) FILTER (WHERE v.po_number IS NOT NULL) AS po_numbers
    FROM v_requisitions v WHERE v.package_id = p.id AND v.status <> 'cancelled'
  ) rq ON true
  LEFT JOIN latest_followup lf ON lf.package_id = p.id
  WHERE p.deleted_at IS NULL
), rated AS (
  SELECT b.*, b.target_days * 86400::bigint - b.used_seconds AS remaining_seconds,
         -- Batas waktu tahap ini. Kosong saat dijeda, karena batasnya ikut mundur.
         CASE WHEN b.outcome IS NULL AND NOT b.is_paused AND b.target_days IS NOT NULL
              THEN add_working_seconds(b.started_at, greatest(b.target_days * 86400::bigint - b.used_before, 0)) END AS due_at,
         CASE WHEN b.outcome IS NOT NULL THEN 'closed'
              WHEN b.is_paused THEN 'paused'
              WHEN b.target_days IS NULL THEN 'none'
              WHEN b.used_seconds > b.target_days * 86400::bigint THEN 'late'
              WHEN b.used_seconds * 100 >= b.target_days * 86400::bigint * b.warning_pct THEN 'near'
              ELSE 'ok' END AS sla_status
  FROM base b
)
SELECT r.*, CASE r.sla_status WHEN 'late' THEN 0 WHEN 'near' THEN 1 WHEN 'ok' THEN 2 WHEN 'none' THEN 2
                              WHEN 'paused' THEN 3 ELSE 4 END AS sla_rank
FROM rated r;

-- "Lamanya di siapa": waktu jeda dipisahkan supaya tidak membebani pihak mana pun.
CREATE VIEW v_party_time AS
SELECT s.package_id, s.party_id, pa.name AS party_name,
       coalesce(sum(s.work_seconds) FILTER (WHERE NOT s.is_paused), 0)::bigint AS active_seconds,
       coalesce(sum(s.work_seconds) FILTER (WHERE s.is_paused), 0)::bigint AS paused_seconds,
       (SELECT count(*) FROM followups f WHERE f.package_id = s.package_id AND f.party_id = s.party_id)::int AS followup_count,
       (SELECT count(*) FROM v_commitments c WHERE c.package_id = s.package_id AND c.party_id = s.party_id
          AND c.status = 'missed')::int AS missed_commitments
FROM v_segments s JOIN parties pa ON pa.id = s.party_id
GROUP BY s.package_id, s.party_id, pa.name;

CREATE OR REPLACE VIEW v_project_log AS
SELECT e.id, e.project_id, e.package_id, e.seq, e.prev_event_id, prev.seq AS prev_seq,
       e.event_type, e.occurred_at, e.recorded_at,
       local_date(e.recorded_at) > local_date(e.occurred_at) AS recorded_late,
       u.name AS recorded_by_name, j.name AS project_name, p.name AS package_name,
       e.summary, st.name AS stage_name, coalesce(fpa.name, pa.name) AS party_name,
       f.contact_name, ch.name AS channel_name, f.question, f.response, f.answer, f.next_action,
       e.corrects_event_id, e.correction_action, a.files,
       concat_ws(' ', j.name, p.name, d.numbers, v.names, e.summary, st.name, coalesce(fpa.name, pa.name),
                 f.contact_name, ch.name, f.question, f.answer, f.next_action, a.files, u.name) AS search_text,
       e.requisition_id, erq.number AS rf_number
FROM project_events e
JOIN projects j ON j.id = e.project_id
JOIN users u    ON u.id = e.recorded_by
LEFT JOIN project_events prev ON prev.id = e.prev_event_id
LEFT JOIN packages p   ON p.id = e.package_id
LEFT JOIN requisitions erq ON erq.id = e.requisition_id
LEFT JOIN stages st    ON st.id = e.stage_id
LEFT JOIN parties pa   ON pa.id = e.party_id
LEFT JOIN followups f  ON f.event_id = e.id
LEFT JOIN parties fpa  ON fpa.id = f.party_id
LEFT JOIN channels ch  ON ch.id = f.channel_id
LEFT JOIN LATERAL (SELECT string_agg(file_name, ' ') AS files FROM attachments WHERE event_id = e.id) a ON true
LEFT JOIN LATERAL (
  SELECT string_agg(concat_ws(' ', r.number, o.number, h.number), ' ') AS numbers
  FROM requisitions r LEFT JOIN purchase_orders o ON o.requisition_id = r.id
  LEFT JOIN handovers h ON h.purchase_order_id = o.id WHERE r.package_id = e.package_id
) d ON true
LEFT JOIN LATERAL (
  SELECT string_agg(vn.name, ' ') AS names FROM package_vendors pv JOIN vendors vn ON vn.id = pv.vendor_id
  WHERE pv.package_id = e.package_id AND pv.deleted_at IS NULL
) v ON true;

GRANT SELECT ON v_requisitions, v_segments, v_board, v_party_time, v_project_log TO app_rw;
