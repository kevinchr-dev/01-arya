-- 0007: hak koreksi, dan penghapusan ISI file bukti yang salah unggah atau berisi data pribadi.
-- Catatan di attachments tetap ada. API menghapus file dari penyimpanan setelah transaksi ini berhasil.

CREATE TABLE attachment_redactions (
  id            uuid7 PRIMARY KEY DEFAULT uuidv7(),
  attachment_id uuid7 NOT NULL UNIQUE REFERENCES attachments,
  reason        text  NOT NULL CHECK (btrim(reason) <> ''),
  redacted_at   timestamptz NOT NULL,
  redacted_by   uuid7 NOT NULL REFERENCES users
);
SELECT make_append_only('attachment_redactions');

CREATE FUNCTION stamp_redaction() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.redacted_at := clock_timestamp();
  NEW.redacted_by := app_user_id();
  RETURN NEW;
END $$;
CREATE TRIGGER stamp BEFORE INSERT ON attachment_redactions
  FOR EACH ROW EXECUTE FUNCTION stamp_redaction();

GRANT SELECT, INSERT ON attachment_redactions TO app_rw;

INSERT INTO permissions (code, description) VALUES
  ('event.correct_own', 'Mengoreksi kejadian yang dicatat sendiri'),
  ('event.correct_any', 'Mengoreksi kejadian siapa pun'),
  ('attachment.redact', 'Menghapus isi file bukti dengan alasan');
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
  ON (r.name = 'Admin' AND p.code IN ('event.correct_own', 'event.correct_any', 'attachment.redact'))
  OR (r.name = 'Staf' AND p.code = 'event.correct_own');
