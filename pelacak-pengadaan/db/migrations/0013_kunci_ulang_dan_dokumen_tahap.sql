-- 0013: kunci pengulangan request (Idempotency-Key), dan dokumen yang harus sudah ada sebelum masuk tahap.
-- Aman untuk versi sebelumnya: tabel baru dan kolom baru yang boleh kosong.

-- ---------------------------------------------------------------- Idempotency-Key
-- Satu baris per tindakan yang berhasil. Ditulis di akhir transaksi tindakan itu, jadi hanya ada kalau
-- tindakannya tersimpan. Pengulangan dengan kunci yang sama, juga dari slot lain, mendapat jawaban yang sama.
-- Pengulangan yang berjalan bersamaan menunggu di indeks unik sampai yang pertama selesai.
CREATE TABLE idempotency_keys (
  id              uuid7 PRIMARY KEY DEFAULT uuidv7(),
  user_id         uuid7 NOT NULL REFERENCES users,
  key             text NOT NULL CHECK (length(key) BETWEEN 8 AND 200),
  request_hash    text NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),  -- alamat dan isi request
  response_status int  NOT NULL CHECK (response_status BETWEEN 200 AND 299),
  response_body   jsonb NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (user_id, key)
);
SELECT make_append_only('idempotency_keys');
GRANT SELECT, INSERT ON idempotency_keys TO app_rw;

-- ---------------------------------------------------------------- dokumen per tahap
-- Bola mengikuti RF yang paling belakang: paket hanya boleh masuk tahap ini kalau setiap RF aktif sudah
-- punya dokumen ini. rf = paket sudah punya RF; po = setiap RF aktif punya PO/SPK; handover = punya BAST.
ALTER TABLE stages ADD COLUMN requires_document text CHECK (requires_document IN ('rf', 'po', 'handover'));
COMMENT ON COLUMN stages.requires_document IS 'Dokumen yang harus dimiliki setiap RF aktif sebelum paket masuk tahap ini';

UPDATE stages SET requires_document = 'rf' WHERE name = 'Proses finance';
UPDATE stages SET requires_document = 'po' WHERE name IN ('PO/SPK terbit', 'Pengerjaan vendor', 'BAST');
