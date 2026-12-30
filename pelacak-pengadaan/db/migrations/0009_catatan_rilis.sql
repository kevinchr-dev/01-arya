-- 0009: riwayat rilis, dibaca halaman /dev dan skrip deploy.

CREATE TABLE deployments (
  id             uuid7 PRIMARY KEY DEFAULT uuidv7(),
  deployed_at    timestamptz NOT NULL DEFAULT clock_timestamp(),
  app_env        text NOT NULL CHECK (app_env IN ('development', 'stage', 'production')),
  action         text NOT NULL CHECK (action IN ('deploy', 'rollback')),
  outcome        text NOT NULL CHECK (outcome IN ('success', 'failed')),
  slot           text CHECK (slot IN ('blue', 'green')),   -- kosong di development
  version        text NOT NULL,
  git_commit     text NOT NULL CHECK (git_commit ~ '^[0-9a-f]{40}$'),
  built_at       timestamptz NOT NULL,
  last_migration text,
  deployed_by    text NOT NULL,
  note           text,
  CHECK (app_env = 'development' OR slot IS NOT NULL)
);
SELECT make_append_only('deployments');
CREATE INDEX ON deployments (deployed_at DESC);

-- Hanya skrip deploy (pemilik database) yang menulis. Aplikasi hanya membaca.
GRANT SELECT ON deployments, schema_migrations TO app_rw;
