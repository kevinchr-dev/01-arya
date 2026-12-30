-- 0004: view untuk board, SLA, janji, dan pencarian log.

-- Setiap rentang waktu paket dipegang satu pihak. Dihitung dari log, jadi tidak bisa berbeda dari log.
CREATE VIEW v_segments AS
SELECT s.*, working_days(s.started_at, coalesce(s.ended_at, now())) AS days
FROM (
  SELECT t.*, lead(t.started_at) OVER (PARTITION BY t.package_id ORDER BY t.seq) AS ended_at
  FROM v_transitions t
) s
WHERE s.event_type = 'transition';

CREATE VIEW v_commitments AS
SELECT c.id, f.package_id, f.party_id, f.contact_name, c.what, c.promised_for, r.fulfilled_on,
       CASE WHEN r.fulfilled_on <= c.promised_for THEN 'kept'
            WHEN r.fulfilled_on IS NOT NULL OR c.promised_for < local_date(now()) THEN 'missed'
            ELSE 'waiting' END AS status
FROM commitments c
JOIN followups f ON f.id = c.followup_id
LEFT JOIN commitment_results r ON r.commitment_id = c.id;

-- Satu baris per paket untuk board.
-- Urutan board: ORDER BY sla_rank, priority_level, remaining_days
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
         sum(CASE WHEN is_paused THEN 0 ELSE days END) OVER (PARTITION BY package_id, run_no) AS used_days
  FROM runs ORDER BY package_id, seq DESC
), latest_followup AS (
  SELECT DISTINCT ON (f.package_id) f.package_id, e.occurred_at, f.next_followup_on, f.next_action
  FROM followups f JOIN project_events e ON e.id = f.event_id
  WHERE NOT EXISTS (SELECT 1 FROM project_events c WHERE c.corrects_event_id = e.id AND c.correction_action = 'void')
  ORDER BY f.package_id, e.occurred_at DESC, e.seq DESC
), base AS (
  SELECT p.id AS package_id, p.project_id, j.name AS project_name, p.name AS package_name,
         rq.number AS rf_number, po.number AS po_number,
         pr.code AS priority_code, pr.level AS priority_level, j.due_date, j.pic_id,
         t.stage_id, st.name AS stage_name, t.party_id, pa.name AS party_name,
         t.outcome, t.is_paused, rs.name AS pause_reason, t.started_at,
         t.sla_target_days AS target_days, t.sla_warning_pct AS warning_pct, u.used_days,
         lf.occurred_at AS last_followup_at, lf.next_followup_on, lf.next_action
  FROM packages p
  JOIN projects j    ON j.id = p.project_id AND j.deleted_at IS NULL
  JOIN priorities pr ON pr.id = j.priority_id
  LEFT JOIN last_t t ON t.package_id = p.id
  LEFT JOIN used u   ON u.package_id = p.id
  LEFT JOIN stages st  ON st.id = t.stage_id
  LEFT JOIN parties pa ON pa.id = t.party_id
  LEFT JOIN reasons rs ON rs.id = t.reason_id AND t.is_paused
  LEFT JOIN requisitions rq    ON rq.package_id = p.id AND rq.cancelled_at IS NULL
  LEFT JOIN purchase_orders po ON po.requisition_id = rq.id AND po.cancelled_at IS NULL
  LEFT JOIN latest_followup lf ON lf.package_id = p.id
  WHERE p.deleted_at IS NULL
), rated AS (
  SELECT b.*, b.target_days - b.used_days AS remaining_days,
         CASE WHEN b.outcome IS NOT NULL THEN 'closed'
              WHEN b.is_paused THEN 'paused'
              WHEN b.target_days IS NULL THEN 'none'
              WHEN b.used_days > b.target_days THEN 'late'
              WHEN b.used_days * 100 >= b.target_days * b.warning_pct THEN 'near'
              ELSE 'ok' END AS sla_status
  FROM base b
)
SELECT r.*, CASE r.sla_status WHEN 'late' THEN 0 WHEN 'near' THEN 1 WHEN 'ok' THEN 2 WHEN 'none' THEN 2
                              WHEN 'paused' THEN 3 ELSE 4 END AS sla_rank
FROM rated r;

-- "Lamanya di siapa": waktu jeda dipisahkan supaya tidak membebani pihak mana pun.
CREATE VIEW v_party_days AS
SELECT s.package_id, s.party_id, pa.name AS party_name,
       coalesce(sum(s.days) FILTER (WHERE NOT s.is_paused), 0)::int AS active_days,
       coalesce(sum(s.days) FILTER (WHERE s.is_paused), 0)::int AS paused_days,
       (SELECT count(*) FROM followups f WHERE f.package_id = s.package_id AND f.party_id = s.party_id)::int AS followup_count,
       (SELECT count(*) FROM v_commitments c WHERE c.package_id = s.package_id AND c.party_id = s.party_id
          AND c.status = 'missed')::int AS missed_commitments
FROM v_segments s JOIN parties pa ON pa.id = s.party_id
GROUP BY s.package_id, s.party_id, pa.name;

-- Log project beserta satu kolom untuk pencarian bebas:
--   SELECT ... FROM v_project_log WHERE search_text ILIKE '%kata%'
CREATE VIEW v_project_log AS
SELECT e.id, e.project_id, e.package_id, e.seq, e.prev_event_id, prev.seq AS prev_seq,
       e.event_type, e.occurred_at, e.recorded_at,
       local_date(e.recorded_at) > local_date(e.occurred_at) AS recorded_late,
       u.name AS recorded_by_name, j.name AS project_name, p.name AS package_name,
       e.summary, st.name AS stage_name, coalesce(fpa.name, pa.name) AS party_name,
       f.contact_name, ch.name AS channel_name, f.question, f.response, f.answer, f.next_action,
       e.corrects_event_id, e.correction_action, a.files,
       concat_ws(' ', j.name, p.name, d.numbers, v.names, e.summary, st.name, coalesce(fpa.name, pa.name),
                 f.contact_name, ch.name, f.question, f.answer, f.next_action, a.files, u.name) AS search_text
FROM project_events e
JOIN projects j ON j.id = e.project_id
JOIN users u    ON u.id = e.recorded_by
LEFT JOIN project_events prev ON prev.id = e.prev_event_id
LEFT JOIN packages p   ON p.id = e.package_id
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
