-- 0006: aplikasi memakai role app_rw, bukan pemilik database.
-- app_rw tidak punya DELETE dan TRUNCATE di tabel mana pun, dan tidak punya UPDATE di tabel readonly.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN CREATE ROLE app_rw NOLOGIN; END IF;
END $$;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO app_rw;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO app_rw;
REVOKE UPDATE ON system_logs, system_logs_read, system_logs_write, system_logs_read_default, system_logs_write_default,
  project_events, followups, commitments, commitment_results, attachments, permissions FROM app_rw;
REVOKE INSERT ON permissions FROM app_rw;

-- Partisi dan view hanya diakses lewat induknya / dibaca.
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT c.oid::regclass AS t, c.relkind FROM pg_class c
           WHERE c.relnamespace = 'public'::regnamespace
             AND (c.relkind = 'v' OR (c.relispartition AND c.relkind IN ('r', 'p'))) LOOP
    EXECUTE format('REVOKE ALL ON %s FROM app_rw', r.t);
    IF r.relkind = 'v' THEN EXECUTE format('GRANT SELECT ON %s TO app_rw', r.t); END IF;
  END LOOP;
END $$;

REVOKE EXECUTE ON FUNCTION ensure_log_partitions(int), drop_expired_read_logs(),
  make_soft_deletable(regclass), make_append_only(regclass) FROM PUBLIC;
REVOKE ALL ON schema_migrations FROM app_rw;
