-- 0003: project, paket, dokumen pengadaan, rantai kejadian, dan follow up.

CREATE TABLE vendors (
  id        uuid7 PRIMARY KEY DEFAULT uuidv7(),
  name      text NOT NULL CHECK (btrim(name) <> ''),
  phone     text,
  email     text,
  address   text,
  note      text,
  is_active boolean NOT NULL DEFAULT true
);
SELECT make_soft_deletable('vendors');
CREATE UNIQUE INDEX vendors_name_key ON vendors (lower(name)) WHERE deleted_at IS NULL;

CREATE TABLE contacts (                  -- orang di vendor, finance, atau internal
  id        uuid7 PRIMARY KEY DEFAULT uuidv7(),
  party_id  uuid7 NOT NULL REFERENCES parties,
  vendor_id uuid7 REFERENCES vendors,
  name      text NOT NULL CHECK (btrim(name) <> ''),
  phone     text,
  email     text,
  is_active boolean NOT NULL DEFAULT true
);
SELECT make_soft_deletable('contacts');
CREATE INDEX ON contacts (party_id) WHERE deleted_at IS NULL;

CREATE TABLE projects (
  id              uuid7 PRIMARY KEY DEFAULT uuidv7(),
  name            text NOT NULL CHECK (btrim(name) <> ''),
  description     text,
  priority_id     uuid7 NOT NULL REFERENCES priorities,
  priority_reason text,
  due_date        date,
  pic_id          uuid7 NOT NULL REFERENCES users,
  estimated_value numeric(18,2) CHECK (estimated_value >= 0)
);
SELECT make_soft_deletable('projects');
CREATE INDEX ON projects (priority_id) WHERE deleted_at IS NULL;

CREATE FUNCTION check_priority_reason() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT requires_reason FROM priorities WHERE id = NEW.priority_id)
     AND coalesce(btrim(NEW.priority_reason), '') = '' THEN
    RAISE EXCEPTION 'Prioritas ini wajib disertai alasan' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER priority_reason BEFORE INSERT OR UPDATE OF priority_id, priority_reason ON projects
  FOR EACH ROW EXECUTE FUNCTION check_priority_reason();

CREATE TABLE packages (                  -- unit yang dilacak: 1 paket = 1 RF = 1 PO/SPK
  id              uuid7 PRIMARY KEY DEFAULT uuidv7(),
  project_id      uuid7 NOT NULL REFERENCES projects,
  package_type_id uuid7 NOT NULL REFERENCES package_types,
  workflow_id     uuid7 NOT NULL REFERENCES workflows,
  name            text NOT NULL,
  split_from_id   uuid7 REFERENCES packages,
  UNIQUE (id, project_id)
);
SELECT make_soft_deletable('packages');
CREATE UNIQUE INDEX packages_name_key ON packages (project_id, lower(name)) WHERE deleted_at IS NULL;

CREATE TABLE package_vendors (           -- vendor yang diundang dan penawarannya
  id            uuid7 PRIMARY KEY DEFAULT uuidv7(),
  package_id    uuid7 NOT NULL REFERENCES packages,
  vendor_id     uuid7 NOT NULL REFERENCES vendors,
  invited_on    date NOT NULL,
  responded_on  date,
  quoted_amount numeric(18,2) CHECK (quoted_amount >= 0),
  is_winner     boolean NOT NULL DEFAULT false,
  note          text,
  CHECK (responded_on >= invited_on)
);
SELECT make_soft_deletable('package_vendors');
CREATE UNIQUE INDEX package_vendors_key ON package_vendors (package_id, vendor_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX package_vendors_winner_key ON package_vendors (package_id) WHERE is_winner AND deleted_at IS NULL;

-- ---------------------------------------------------------------- RF, PO/SPK, BAST
-- Dokumen resmi dibatalkan, bukan dihapus.

CREATE TABLE requisitions (
  id            uuid7 PRIMARY KEY DEFAULT uuidv7(),
  package_id    uuid7 NOT NULL REFERENCES packages,
  number        text NOT NULL CHECK (btrim(number) <> ''),
  submitted_on  date NOT NULL,
  amount        numeric(18,2) CHECK (amount >= 0),
  cancelled_at  timestamptz,
  cancel_reason text,
  CHECK ((cancelled_at IS NULL) = (cancel_reason IS NULL))
);
SELECT make_soft_deletable('requisitions');
ALTER TABLE requisitions ADD CONSTRAINT requisitions_batalkan_bukan_hapus CHECK (deleted_at IS NULL);
CREATE UNIQUE INDEX requisitions_number_key ON requisitions (upper(number)) WHERE cancelled_at IS NULL;
CREATE UNIQUE INDEX requisitions_one_per_package ON requisitions (package_id) WHERE cancelled_at IS NULL;

CREATE TABLE purchase_orders (
  id             uuid7 PRIMARY KEY DEFAULT uuidv7(),
  requisition_id uuid7 NOT NULL REFERENCES requisitions,
  vendor_id      uuid7 NOT NULL REFERENCES vendors,
  kind           text NOT NULL CHECK (kind IN ('PO', 'SPK')),
  number         text NOT NULL CHECK (btrim(number) <> ''),
  issued_on      date NOT NULL,
  amount         numeric(18,2) CHECK (amount >= 0),
  delivery_due   date,
  cancelled_at   timestamptz,
  cancel_reason  text,
  CHECK ((cancelled_at IS NULL) = (cancel_reason IS NULL))
);
SELECT make_soft_deletable('purchase_orders');
ALTER TABLE purchase_orders ADD CONSTRAINT purchase_orders_batalkan_bukan_hapus CHECK (deleted_at IS NULL);
CREATE UNIQUE INDEX purchase_orders_number_key ON purchase_orders (upper(number)) WHERE cancelled_at IS NULL;
CREATE UNIQUE INDEX purchase_orders_one_per_rf ON purchase_orders (requisition_id) WHERE cancelled_at IS NULL;

CREATE TABLE handovers (                 -- BAST
  id                uuid7 PRIMARY KEY DEFAULT uuidv7(),
  purchase_order_id uuid7 NOT NULL REFERENCES purchase_orders,
  number            text NOT NULL CHECK (btrim(number) <> ''),
  signed_on         date NOT NULL,
  cancelled_at      timestamptz,
  cancel_reason     text,
  CHECK ((cancelled_at IS NULL) = (cancel_reason IS NULL))
);
SELECT make_soft_deletable('handovers');
ALTER TABLE handovers ADD CONSTRAINT handovers_batalkan_bukan_hapus CHECK (deleted_at IS NULL);
CREATE UNIQUE INDEX handovers_one_per_po ON handovers (purchase_order_id) WHERE cancelled_at IS NULL;

-- Begitu punya RF, project dan paket hanya bisa dibatalkan.
CREATE FUNCTION forbid_soft_delete_with_rf() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM requisitions r JOIN packages p ON p.id = r.package_id
             WHERE (TG_TABLE_NAME = 'packages' AND p.id = NEW.id)
                OR (TG_TABLE_NAME = 'projects' AND p.project_id = NEW.id)) THEN
    RAISE EXCEPTION 'Sudah ada RF. Batalkan, jangan dihapus.' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER keep_with_rf BEFORE UPDATE ON projects FOR EACH ROW
  WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL) EXECUTE FUNCTION forbid_soft_delete_with_rf();
CREATE TRIGGER keep_with_rf BEFORE UPDATE ON packages FOR EACH ROW
  WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL) EXECUTE FUNCTION forbid_soft_delete_with_rf();

-- ---------------------------------------------------------------- log project (readonly)

CREATE TABLE project_events (
  id                    uuid7 PRIMARY KEY DEFAULT uuidv7(),
  project_id            uuid7 NOT NULL REFERENCES projects,
  package_id            uuid7,           -- kosong = kejadian tingkat project
  stream_id             uuid GENERATED ALWAYS AS (coalesce(package_id::uuid, project_id::uuid)) STORED,
  seq                   int  NOT NULL,   -- nomor urut dalam rantai, diisi trigger
  prev_event_id         uuid7 REFERENCES project_events,
  event_type            text NOT NULL CHECK (event_type IN
                          ('created', 'transition', 'closed', 'followup', 'document', 'change', 'note', 'correction')),
  occurred_at           timestamptz NOT NULL,                     -- kapan benar-benar terjadi
  recorded_at           timestamptz NOT NULL,                     -- kapan diinput, diisi trigger
  recorded_by           uuid7 NOT NULL REFERENCES users,          -- diisi trigger
  summary               text NOT NULL CHECK (btrim(summary) <> ''),
  source_event_id       uuid7 REFERENCES project_events,          -- mis. perpindahan akibat sebuah follow up
  -- event_type = transition
  stage_id              uuid7 REFERENCES stages,
  party_id              uuid7 REFERENCES parties,
  reason_id             uuid7 REFERENCES reasons,
  is_paused             boolean NOT NULL DEFAULT false,
  sla_target_days       int,             -- salinan target saat tahap dimulai
  sla_warning_pct       int,
  -- event_type = closed
  outcome               text CHECK (outcome IN ('completed', 'cancelled')),
  -- event_type = correction
  corrects_event_id     uuid7 REFERENCES project_events,
  correction_action     text CHECK (correction_action IN ('amend', 'void')),
  corrected_occurred_at timestamptz,
  -- event_type = change / correction
  old_data              jsonb,
  new_data              jsonb,
  UNIQUE (stream_id, seq),
  UNIQUE (id, package_id),
  FOREIGN KEY (package_id, project_id) REFERENCES packages (id, project_id),
  CHECK (event_type <> 'transition' OR (package_id IS NOT NULL AND stage_id IS NOT NULL AND party_id IS NOT NULL)),
  CHECK ((event_type = 'closed') = (outcome IS NOT NULL)),
  CHECK (event_type <> 'closed' OR package_id IS NOT NULL),
  CHECK ((event_type = 'correction') = (corrects_event_id IS NOT NULL)),
  CHECK ((event_type = 'correction') = (correction_action IS NOT NULL))
);
SELECT make_append_only('project_events');
CREATE INDEX ON project_events (project_id, occurred_at DESC);
CREATE INDEX ON project_events (occurred_at DESC);
CREATE INDEX ON project_events (corrects_event_id) WHERE corrects_event_id IS NOT NULL;
CREATE INDEX ON project_events (package_id, seq) WHERE event_type IN ('transition', 'closed');

-- Perpindahan yang berlaku setelah koreksi terakhir diterapkan.
CREATE VIEW v_transitions AS
SELECT e.id AS event_id, e.project_id, e.package_id, e.seq, e.event_type, e.outcome,
       CASE WHEN c.id IS NULL THEN e.occurred_at     ELSE c.corrected_occurred_at END AS started_at,
       CASE WHEN c.id IS NULL THEN e.stage_id        ELSE c.stage_id        END AS stage_id,
       CASE WHEN c.id IS NULL THEN e.party_id        ELSE c.party_id        END AS party_id,
       CASE WHEN c.id IS NULL THEN e.reason_id       ELSE c.reason_id       END AS reason_id,
       CASE WHEN c.id IS NULL THEN e.is_paused       ELSE c.is_paused       END AS is_paused,
       CASE WHEN c.id IS NULL THEN e.sla_target_days ELSE c.sla_target_days END AS sla_target_days,
       CASE WHEN c.id IS NULL THEN e.sla_warning_pct ELSE c.sla_warning_pct END AS sla_warning_pct
FROM project_events e
LEFT JOIN LATERAL (
  SELECT * FROM project_events x WHERE x.corrects_event_id = e.id ORDER BY x.seq DESC LIMIT 1
) c ON true
WHERE e.event_type IN ('transition', 'closed') AND c.correction_action IS DISTINCT FROM 'void';

CREATE FUNCTION prepare_project_event() RETURNS trigger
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
  IF NEW.outcome = 'completed' AND NOT EXISTS (
       SELECT 1 FROM requisitions r
       JOIN purchase_orders o ON o.requisition_id = r.id AND o.cancelled_at IS NULL
       JOIN handovers h ON h.purchase_order_id = o.id AND h.cancelled_at IS NULL
       WHERE r.package_id = NEW.package_id AND r.cancelled_at IS NULL) THEN
    RAISE EXCEPTION 'Paket hanya bisa selesai setelah BAST dicatat' USING ERRCODE = 'check_violation';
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
CREATE TRIGGER prepare BEFORE INSERT ON project_events
  FOR EACH ROW EXECUTE FUNCTION prepare_project_event();

-- ---------------------------------------------------------------- follow up dan bukti (readonly)

CREATE TABLE followups (
  id                 uuid7 PRIMARY KEY DEFAULT uuidv7(),
  event_id           uuid7 NOT NULL UNIQUE,   -- waktu dan pencatat ada di project_events
  package_id         uuid7 NOT NULL,
  party_id           uuid7 NOT NULL REFERENCES parties,
  contact_id         uuid7 REFERENCES contacts,
  contact_name       text NOT NULL,           -- salinan nama saat follow up
  channel_id         uuid7 NOT NULL REFERENCES channels,
  question           text NOT NULL CHECK (btrim(question) <> ''),
  response           text NOT NULL CHECK (response IN ('answered', 'promised', 'no_response')),
  answer             text,
  next_action        text NOT NULL CHECK (btrim(next_action) <> ''),
  next_action_by     uuid7 NOT NULL REFERENCES users,
  next_followup_on   date,
  no_evidence_reason text,
  witness            text,
  FOREIGN KEY (event_id, package_id) REFERENCES project_events (id, package_id),
  CHECK (response = 'no_response' OR coalesce(btrim(answer), '') <> '')
);
SELECT make_append_only('followups');
CREATE INDEX ON followups (package_id);

CREATE TABLE commitments (               -- janji dari pihak luar
  id           uuid7 PRIMARY KEY DEFAULT uuidv7(),
  followup_id  uuid7 NOT NULL UNIQUE REFERENCES followups,
  what         text NOT NULL,
  promised_for date NOT NULL
);
SELECT make_append_only('commitments');

CREATE TABLE commitment_results (
  id            uuid7 PRIMARY KEY DEFAULT uuidv7(),
  commitment_id uuid7 NOT NULL UNIQUE REFERENCES commitments,
  fulfilled_on  date NOT NULL,
  note          text
);
SELECT make_append_only('commitment_results');

CREATE TABLE attachments (
  id               uuid7 PRIMARY KEY DEFAULT uuidv7(),
  event_id         uuid7 NOT NULL REFERENCES project_events,
  document_type_id uuid7 REFERENCES document_types,
  file_name        text   NOT NULL,
  storage_key      text   NOT NULL UNIQUE,
  mime_type        text   NOT NULL,
  size_bytes       bigint NOT NULL CHECK (size_bytes > 0),
  sha256           text   NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$')
);
SELECT make_append_only('attachments');
CREATE INDEX ON attachments (event_id);

CREATE FUNCTION has_evidence(ev uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM attachments WHERE event_id = ev)
      OR EXISTS (SELECT 1 FROM followups WHERE event_id = ev AND btrim(no_evidence_reason) <> '')
$$;

-- Diperiksa saat COMMIT, jadi urutan insert di dalam transaksi bebas.
CREATE FUNCTION check_followup_complete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT event_type FROM project_events WHERE id = NEW.event_id) <> 'followup' THEN
    RAISE EXCEPTION 'Isi follow up harus menempel ke kejadian follow up' USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW.response = 'promised') <> EXISTS (SELECT 1 FROM commitments WHERE followup_id = NEW.id) THEN
    RAISE EXCEPTION 'Respons "dijanjikan" harus punya tanggal janji' USING ERRCODE = 'check_violation';
  END IF;
  IF coalesce(setting('evidence.required')::boolean, true) AND NOT has_evidence(NEW.event_id) THEN
    RAISE EXCEPTION 'Follow up wajib punya bukti, atau alasan tidak ada bukti' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER complete AFTER INSERT ON followups
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_followup_complete();

CREATE FUNCTION check_event_complete() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE old_party uuid;
BEGIN
  IF NEW.event_type = 'followup' THEN
    IF NOT EXISTS (SELECT 1 FROM followups WHERE event_id = NEW.id) THEN
      RAISE EXCEPTION 'Kejadian follow up belum punya isi' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.event_type = 'transition' AND coalesce(setting('evidence.required')::boolean, true)
    AND (SELECT evidence_required FROM stages WHERE id = NEW.stage_id) THEN
    SELECT party_id INTO old_party FROM v_transitions
      WHERE package_id = NEW.package_id AND seq < NEW.seq ORDER BY seq DESC LIMIT 1;
    IF old_party <> NEW.party_id
       AND EXISTS (SELECT 1 FROM parties WHERE id IN (old_party, NEW.party_id) AND NOT is_internal)
       AND NOT has_evidence(NEW.id) AND NOT coalesce(has_evidence(NEW.source_event_id), false) THEN
      RAISE EXCEPTION 'Perpindahan bola ke atau dari pihak luar wajib punya bukti' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER complete AFTER INSERT ON project_events
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_event_complete();
