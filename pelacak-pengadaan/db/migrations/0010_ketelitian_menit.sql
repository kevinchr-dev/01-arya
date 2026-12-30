-- 0010: waktu kejadian dicatat sampai menit. Detik dari klien dibuang supaya sama dengan yang tampil di form.
-- recorded_at (waktu input) tetap lengkap sampai mikrodetik.

CREATE FUNCTION round_event_to_minute() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.occurred_at := date_trunc('minute', NEW.occurred_at);
  NEW.corrected_occurred_at := date_trunc('minute', NEW.corrected_occurred_at);
  RETURN NEW;
END $$;
-- Nama trigger menentukan urutan: harus jalan sebelum trigger "prepare".
CREATE TRIGGER a_round_to_minute BEFORE INSERT ON project_events
  FOR EACH ROW EXECUTE FUNCTION round_event_to_minute();
