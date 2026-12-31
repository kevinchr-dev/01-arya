-- 0012: daftar "Perlu di-follow up hari ini" di board.
-- Aman untuk versi sebelumnya: hanya view baru, tidak ada yang diubah.

-- Satu baris per paket yang belum selesai atau batal.
--   is_scheduled: tanggal follow up berikutnya sudah tiba atau lewat (dalam zona app.timezone)
--   is_stale:     tidak ada kejadian baru selama followup.stale_days hari kerja ("perlu dikonfirmasi")
CREATE VIEW v_followup_due AS
SELECT b.package_id, b.next_followup_on, b.next_action, e.last_event_at,
       coalesce(b.next_followup_on <= (now() AT TIME ZONE app_timezone())::date, false) AS is_scheduled,
       working_seconds(e.last_event_at, now())
         >= coalesce((setting('followup.stale_days') #>> '{}')::int, 5) * 86400::bigint AS is_stale
FROM v_board b
JOIN LATERAL (SELECT max(occurred_at) AS last_event_at FROM project_events WHERE package_id = b.package_id) e ON true
WHERE b.outcome IS NULL;

GRANT SELECT ON v_followup_due TO app_rw;
