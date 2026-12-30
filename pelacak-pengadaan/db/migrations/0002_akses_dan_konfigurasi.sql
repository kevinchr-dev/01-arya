-- 0002: pengguna, hak akses, dan semua nilai yang diatur lewat admin panel.

-- ---------------------------------------------------------------- akses

CREATE TABLE users (
  id            uuid7 PRIMARY KEY DEFAULT uuidv7(),
  name          text NOT NULL CHECK (btrim(name) <> ''),
  username      text NOT NULL CHECK (username = lower(username)),
  email         text,
  password_hash text,                    -- argon2id; kosong untuk akun SSO
  auth_issuer   text,                    -- disiapkan untuk server auth terpusat (OIDC)
  auth_subject  text,
  is_active     boolean NOT NULL DEFAULT true,
  CHECK ((auth_issuer IS NULL) = (auth_subject IS NULL))
);
SELECT make_soft_deletable('users');
CREATE UNIQUE INDEX users_username_key ON users (username) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX users_email_key ON users (lower(email)) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX users_sso_key ON users (auth_issuer, auth_subject) WHERE deleted_at IS NULL;

CREATE TABLE sessions (
  id         uuid7 PRIMARY KEY DEFAULT uuidv7(),
  user_id    uuid7 NOT NULL REFERENCES users,
  token_hash text NOT NULL UNIQUE,       -- hash token, bukan token aslinya
  expires_at timestamptz NOT NULL,
  ip_address inet,
  user_agent text
);
SELECT make_soft_deletable('sessions');  -- logout = soft delete
CREATE INDEX ON sessions (user_id) WHERE deleted_at IS NULL;

CREATE TABLE roles (
  id   uuid7 PRIMARY KEY DEFAULT uuidv7(),
  name text NOT NULL
);
SELECT make_soft_deletable('roles');
CREATE UNIQUE INDEX roles_name_key ON roles (lower(name)) WHERE deleted_at IS NULL;

-- Daftar hak akses ditentukan kode aplikasi; pembagiannya ke role diatur di admin panel.
CREATE TABLE permissions (
  id          uuid7 PRIMARY KEY DEFAULT uuidv7(),
  code        text NOT NULL UNIQUE,
  description text NOT NULL
);
SELECT make_append_only('permissions');

CREATE TABLE role_permissions (
  id            uuid7 PRIMARY KEY DEFAULT uuidv7(),
  role_id       uuid7 NOT NULL REFERENCES roles,
  permission_id uuid7 NOT NULL REFERENCES permissions
);
SELECT make_soft_deletable('role_permissions');
CREATE UNIQUE INDEX role_permissions_key ON role_permissions (role_id, permission_id) WHERE deleted_at IS NULL;

CREATE TABLE user_roles (
  id      uuid7 PRIMARY KEY DEFAULT uuidv7(),
  user_id uuid7 NOT NULL REFERENCES users,
  role_id uuid7 NOT NULL REFERENCES roles
);
SELECT make_soft_deletable('user_roles');
CREATE UNIQUE INDEX user_roles_key ON user_roles (user_id, role_id) WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------- data master
-- is_active = false : tidak muncul di pilihan baru, data lama tetap terbaca.
-- Kode aplikasi membaca penanda (kolom boolean/kind), bukan nama.

CREATE TABLE parties (                   -- pemegang bola
  id          uuid7 PRIMARY KEY DEFAULT uuidv7(),
  name        text NOT NULL,
  is_internal boolean NOT NULL DEFAULT false,
  color       text NOT NULL CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  position    int NOT NULL,
  is_active   boolean NOT NULL DEFAULT true
);
SELECT make_soft_deletable('parties');
CREATE UNIQUE INDEX parties_name_key ON parties (lower(name)) WHERE deleted_at IS NULL;

CREATE TABLE priorities (
  id              uuid7 PRIMARY KEY DEFAULT uuidv7(),
  code            text NOT NULL,         -- P1..P4
  name            text NOT NULL,
  level           int  NOT NULL CHECK (level > 0),  -- 1 = paling mendesak, dipakai untuk urutan
  guide_question  text NOT NULL,
  guide_example   text,
  guide_avoid     text,
  requires_reason boolean NOT NULL DEFAULT false,
  is_active       boolean NOT NULL DEFAULT true
);
SELECT make_soft_deletable('priorities');
CREATE UNIQUE INDEX priorities_code_key ON priorities (upper(code)) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX priorities_level_key ON priorities (level) WHERE deleted_at IS NULL;

CREATE TABLE package_types (
  id        uuid7 PRIMARY KEY DEFAULT uuidv7(),
  name      text NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);
SELECT make_soft_deletable('package_types');
CREATE UNIQUE INDEX package_types_name_key ON package_types (lower(name)) WHERE deleted_at IS NULL;

CREATE TABLE channels (
  id                    uuid7 PRIMARY KEY DEFAULT uuidv7(),
  name                  text NOT NULL,
  needs_written_summary boolean NOT NULL DEFAULT false,  -- telepon, rapat, datang langsung
  position              int NOT NULL,
  is_active             boolean NOT NULL DEFAULT true
);
SELECT make_soft_deletable('channels');
CREATE UNIQUE INDEX channels_name_key ON channels (lower(name)) WHERE deleted_at IS NULL;

CREATE TABLE document_types (
  id        uuid7 PRIMARY KEY DEFAULT uuidv7(),
  name      text NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);
SELECT make_soft_deletable('document_types');
CREATE UNIQUE INDEX document_types_name_key ON document_types (lower(name)) WHERE deleted_at IS NULL;

CREATE TABLE reasons (
  id         uuid7 PRIMARY KEY DEFAULT uuidv7(),
  kind       text NOT NULL CHECK (kind IN ('hold', 'return', 'cancel')),
  name       text NOT NULL,
  pauses_sla boolean NOT NULL DEFAULT false,
  is_active  boolean NOT NULL DEFAULT true,
  CHECK (NOT pauses_sla OR kind = 'hold')
);
SELECT make_soft_deletable('reasons');
CREATE UNIQUE INDEX reasons_name_key ON reasons (kind, lower(name)) WHERE deleted_at IS NULL;

CREATE TABLE workflows (
  id        uuid7 PRIMARY KEY DEFAULT uuidv7(),
  name      text NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);
SELECT make_soft_deletable('workflows');
CREATE UNIQUE INDEX workflows_name_key ON workflows (lower(name)) WHERE deleted_at IS NULL;

CREATE TABLE stages (
  id                uuid7 PRIMARY KEY DEFAULT uuidv7(),
  workflow_id       uuid7 NOT NULL REFERENCES workflows,
  name              text NOT NULL,
  position          int  NOT NULL,
  default_party_id  uuid7 NOT NULL REFERENCES parties,
  evidence_required boolean NOT NULL DEFAULT true,
  is_active         boolean NOT NULL DEFAULT true
);
SELECT make_soft_deletable('stages');
CREATE UNIQUE INDEX stages_name_key ON stages (workflow_id, lower(name)) WHERE deleted_at IS NULL;
CREATE INDEX ON stages (workflow_id, position);

-- Target disalin ke project_events saat tahap dimulai, jadi perubahan di sini tidak mengubah riwayat.
CREATE TABLE sla_policies (
  id          uuid7 PRIMARY KEY DEFAULT uuidv7(),
  stage_id    uuid7 NOT NULL REFERENCES stages,
  party_id    uuid7 NOT NULL REFERENCES parties,
  priority_id uuid7 NOT NULL REFERENCES priorities,
  target_days int NOT NULL CHECK (target_days > 0),
  warning_pct int NOT NULL DEFAULT 80 CHECK (warning_pct BETWEEN 1 AND 100),
  is_active   boolean NOT NULL DEFAULT true
);
SELECT make_soft_deletable('sla_policies');
CREATE UNIQUE INDEX sla_policies_key ON sla_policies (stage_id, party_id, priority_id) WHERE deleted_at IS NULL;

CREATE TABLE work_days (
  id         uuid7 PRIMARY KEY DEFAULT uuidv7(),
  iso_day    int NOT NULL CHECK (iso_day BETWEEN 1 AND 7),  -- 1 = Senin
  is_working boolean NOT NULL
);
SELECT make_soft_deletable('work_days');
CREATE UNIQUE INDEX work_days_key ON work_days (iso_day) WHERE deleted_at IS NULL;

CREATE TABLE holidays (
  id   uuid7 PRIMARY KEY DEFAULT uuidv7(),
  day  date NOT NULL,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('national', 'campus'))
);
SELECT make_soft_deletable('holidays');
CREATE UNIQUE INDEX holidays_day_key ON holidays (day) WHERE deleted_at IS NULL;

CREATE TABLE settings (
  id          uuid7 PRIMARY KEY DEFAULT uuidv7(),
  key         text NOT NULL,
  value       jsonb NOT NULL,
  description text NOT NULL
);
SELECT make_soft_deletable('settings');
CREATE UNIQUE INDEX settings_key_key ON settings (key) WHERE deleted_at IS NULL;

CREATE FUNCTION setting(k text) RETURNS jsonb
LANGUAGE sql STABLE AS
$$ SELECT value FROM settings WHERE key = k AND deleted_at IS NULL $$;

-- ---------------------------------------------------------------- hari kerja

CREATE FUNCTION local_date(t timestamptz) RETURNS date
LANGUAGE sql STABLE AS
$$ SELECT (t AT TIME ZONE coalesce(setting('app.timezone') #>> '{}', 'Asia/Jakarta'))::date $$;

-- Hari mulai tidak dihitung, hari selesai dihitung. Senin ke Selasa = 1 hari.
CREATE FUNCTION working_days(from_at timestamptz, to_at timestamptz) RETURNS int
LANGUAGE sql STABLE AS $$
  SELECT count(*)::int
  FROM generate_series((local_date(from_at) + 1)::timestamp, local_date(to_at)::timestamp, interval '1 day') AS g(d)
  JOIN work_days w ON w.iso_day = extract(isodow FROM g.d) AND w.is_working AND w.deleted_at IS NULL
  WHERE NOT EXISTS (SELECT 1 FROM holidays h WHERE h.day = g.d::date AND h.deleted_at IS NULL)
$$;

-- Menghapus partisi log read yang melewati masa simpan. Hanya untuk pemilik database.
CREATE FUNCTION drop_expired_read_logs() RETURNS int
LANGUAGE plpgsql AS $$
DECLARE
  keep int := (setting('log.read_retention_months') #>> '{}')::int;
  cutoff text; part text; dropped int := 0;
BEGIN
  IF keep IS NULL OR keep < 1 THEN RETURN 0; END IF;
  cutoff := 'system_logs_read_' || to_char(date_trunc('month', now() AT TIME ZONE 'UTC') - make_interval(months => keep), 'YYYYMM');
  FOR part IN
    SELECT c.relname FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid
    WHERE i.inhparent = 'system_logs_read'::regclass
      AND c.relname ~ '^system_logs_read_[0-9]{6}$' AND c.relname < cutoff
  LOOP
    EXECUTE format('DROP TABLE %I', part);
    INSERT INTO system_logs (log_class, source, action, detail)
    VALUES ('write', 'worker', 'job', jsonb_build_object('job', 'drop_expired_read_logs', 'partition', part));
    dropped := dropped + 1;
  END LOOP;
  RETURN dropped;
END $$;
