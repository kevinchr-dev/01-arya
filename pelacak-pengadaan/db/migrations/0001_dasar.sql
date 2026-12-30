-- 0001: fondasi. Tipe uuid7, penjaga hapus/ubah, dan log sistem.

-- Hanya menerima UUID versi 7, termasuk ID yang dikirim dari aplikasi.
CREATE DOMAIN uuid7 AS uuid
  CHECK (VALUE IS NULL OR uuid_extract_version(VALUE) = 7);

-- Aplikasi wajib menjalankan ini di awal setiap transaksi:
--   SELECT set_config('app.user_id', '<id user>', true);
CREATE FUNCTION app_user_id() RETURNS uuid
LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

-- ---------------------------------------------------------------- penjaga

CREATE FUNCTION forbid_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Tabel % tidak boleh dihapus permanen. Isi deleted_at untuk soft delete.', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END $$;

CREATE FUNCTION forbid_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Tabel % hanya bisa ditambah (readonly). Operasi % ditolak.', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation';
END $$;

-- Mengisi jejak pembuat, pengubah, dan penghapus. Nilai dari klien diabaikan.
CREATE FUNCTION stamp_row() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.created_by := app_user_id();
    NEW.deleted_at := NULL;
    NEW.deleted_by := NULL;
  ELSE
    IF NEW.id <> OLD.id THEN
      RAISE EXCEPTION 'ID tidak boleh diubah' USING ERRCODE = 'restrict_violation';
    END IF;
    NEW.created_at := OLD.created_at;
    NEW.created_by := OLD.created_by;
    IF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'Data % sudah dihapus. Pulihkan dulu sebelum diubah.', TG_TABLE_NAME
        USING ERRCODE = 'restrict_violation';
    END IF;
    IF NEW.deleted_at IS NULL THEN
      NEW.deleted_by := NULL;
    ELSE
      NEW.deleted_at := now();
      NEW.deleted_by := app_user_id();
    END IF;
  END IF;
  NEW.updated_at := now();
  NEW.updated_by := app_user_id();
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------- log sistem

-- Dipisah menurut kelas supaya log read bisa kedaluwarsa tanpa menyentuh log write.
CREATE TABLE system_logs (
  id            uuid7       NOT NULL DEFAULT uuidv7(),
  log_class     text        NOT NULL CHECK (log_class IN ('read', 'write')),
  occurred_at   timestamptz NOT NULL DEFAULT clock_timestamp(),
  source        text        NOT NULL CHECK (source IN ('api', 'database', 'worker')),
  action        text        NOT NULL,  -- read, insert, update, soft_delete, restore, login, denied, export, download, job
  outcome       text        NOT NULL DEFAULT 'success' CHECK (outcome IN ('success', 'failed', 'denied')),
  user_id       uuid,                  -- tanpa FK: log harus tetap tersimpan apa pun yang terjadi pada user
  actor_label   text,                  -- nama saat kejadian, atau username yang dicoba saat login gagal
  db_role       text        NOT NULL DEFAULT session_user,
  request_id    uuid,
  http_method   text,
  http_path     text,
  http_status   smallint,
  ip_address    inet,
  user_agent    text,
  resource_type text,
  resource_id   uuid,
  old_data      jsonb,
  new_data      jsonb,
  detail        jsonb,
  PRIMARY KEY (id, log_class, occurred_at)
) PARTITION BY LIST (log_class);

CREATE TABLE system_logs_read  PARTITION OF system_logs FOR VALUES IN ('read')  PARTITION BY RANGE (occurred_at);
CREATE TABLE system_logs_write PARTITION OF system_logs FOR VALUES IN ('write') PARTITION BY RANGE (occurred_at);

-- Jaring pengaman: log tetap masuk walaupun partisi bulanannya belum dibuat.
CREATE TABLE system_logs_read_default  PARTITION OF system_logs_read  DEFAULT;
CREATE TABLE system_logs_write_default PARTITION OF system_logs_write DEFAULT;

CREATE INDEX ON system_logs (occurred_at DESC);
CREATE INDEX ON system_logs (user_id, occurred_at DESC);
CREATE INDEX ON system_logs (resource_type, resource_id, occurred_at DESC);
CREATE INDEX ON system_logs (request_id);

CREATE TRIGGER readonly_row BEFORE UPDATE OR DELETE ON system_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER readonly_truncate BEFORE TRUNCATE ON system_logs
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();

-- Membuat partisi bulan ini dan beberapa bulan ke depan. Dijalankan worker setiap hari.
CREATE FUNCTION ensure_log_partitions(months_ahead int DEFAULT 3) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  cls text; m date; part text; made int := 0;
BEGIN
  FOREACH cls IN ARRAY ARRAY['read', 'write'] LOOP
    FOR i IN 0..months_ahead LOOP
      m := (date_trunc('month', now() AT TIME ZONE 'UTC') + make_interval(months => i))::date;
      part := format('system_logs_%s_%s', cls, to_char(m, 'YYYYMM'));
      CONTINUE WHEN to_regclass(part) IS NOT NULL;
      EXECUTE format('CREATE TABLE %I PARTITION OF %I FOR VALUES FROM (%L) TO (%L)', part, 'system_logs_' || cls,
                     m::timestamp AT TIME ZONE 'UTC', (m + interval '1 month') AT TIME ZONE 'UTC');
      EXECUTE format('CREATE TRIGGER readonly_truncate BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION forbid_change()', part);
      made := made + 1;
    END LOOP;
  END LOOP;
  RETURN made;
END $$;

CREATE TRIGGER readonly_truncate BEFORE TRUNCATE ON system_logs_read_default
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
CREATE TRIGGER readonly_truncate BEFORE TRUNCATE ON system_logs_write_default
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();

SELECT ensure_log_partitions(3);

-- Mencatat setiap write, juga yang dilakukan langsung ke database.
-- Berjalan dalam transaksi yang sama: kalau log gagal, perubahannya ikut batal.
CREATE FUNCTION audit_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  hidden CONSTANT text[] := ARRAY['password_hash', 'token_hash'];
  o jsonb; n jsonb; act text;
BEGIN
  IF TG_OP <> 'INSERT' THEN o := to_jsonb(OLD) - hidden; END IF;
  n := to_jsonb(NEW) - hidden;
  act := CASE
    WHEN TG_OP = 'INSERT' THEN 'insert'
    WHEN o->>'deleted_at' IS NULL AND n->>'deleted_at' IS NOT NULL THEN 'soft_delete'
    WHEN o->>'deleted_at' IS NOT NULL AND n->>'deleted_at' IS NULL THEN 'restore'
    ELSE 'update' END;
  INSERT INTO system_logs (log_class, source, action, user_id, request_id, resource_type, resource_id, old_data, new_data)
  VALUES ('write', 'database', act, app_user_id(),
          nullif(current_setting('app.request_id', true), '')::uuid,
          TG_TABLE_NAME, (n->>'id')::uuid, o, n);
  RETURN NULL;
END $$;

-- ---------------------------------------------------------------- pemasang aturan

-- Data biasa: jejak pembuat/pengubah, soft delete, tanpa hapus permanen, selalu diaudit.
CREATE FUNCTION make_soft_deletable(t regclass) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s
    ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(), ADD COLUMN created_by uuid,
    ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(), ADD COLUMN updated_by uuid,
    ADD COLUMN deleted_at timestamptz, ADD COLUMN deleted_by uuid', t);
  EXECUTE format('CREATE TRIGGER stamp BEFORE INSERT OR UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION stamp_row()', t);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON %s FOR EACH ROW EXECUTE FUNCTION forbid_delete()', t);
  EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION forbid_delete()', t);
  EXECUTE format('CREATE TRIGGER audit AFTER INSERT OR UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION audit_row()', t);
END $$;

-- Data readonly: hanya INSERT.
CREATE FUNCTION make_append_only(t regclass) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('CREATE TRIGGER readonly_row BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION forbid_change()', t);
  EXECUTE format('CREATE TRIGGER readonly_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION forbid_change()', t);
  EXECUTE format('CREATE TRIGGER audit AFTER INSERT ON %s FOR EACH ROW EXECUTE FUNCTION audit_row()', t);
END $$;
