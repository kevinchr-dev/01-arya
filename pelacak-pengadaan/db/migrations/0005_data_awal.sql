-- 0005: nilai awal. Semuanya bisa diubah lewat admin panel.
-- ANGKA SLA DI BAWAH ADALAH CONTOH, sesuaikan sebelum dipakai sungguhan.

INSERT INTO settings (key, value, description) VALUES
  ('app.name',                   '"Pelacak Pengadaan"', 'Nama aplikasi'),
  ('app.timezone',               '"Asia/Jakarta"',      'Zona waktu untuk menghitung hari kerja'),
  ('attachment.max_mb',          '20',                  'Batas ukuran lampiran per file (MB)'),
  ('evidence.required',          'true',                'Bukti wajib untuk follow up dan perpindahan ke/dari pihak luar'),
  ('followup.stale_days',        '5',                   'Tandai perlu dikonfirmasi setelah sekian hari kerja tanpa update'),
  ('reminder.time',              '"07:00"',             'Jam pengingat harian'),
  ('log.read_retention_months',  '12',                  'Masa simpan log read (bulan). Log write disimpan permanen');

INSERT INTO work_days (iso_day, is_working) SELECT d, d <= 5 FROM generate_series(1, 7) d;
INSERT INTO holidays (day, name, kind) VALUES
  ('2026-12-25', 'Hari Raya Natal', 'national'), ('2027-01-01', 'Tahun Baru', 'national');

INSERT INTO parties (name, is_internal, color, position) VALUES
  ('Internal', true, '#5452C4', 1), ('Finance', false, '#F59A23', 2), ('Vendor', false, '#4DB8A6', 3);

INSERT INTO priorities (code, name, level, guide_question, guide_example, guide_avoid, requires_reason) VALUES
  ('P1', 'Mendesak',  1, 'Apakah ada layanan yang berhenti sekarang?',      'UPS ruang server mati',                      'Hanya karena diminta cepat',       true),
  ('P2', 'Tinggi',    2, 'Apakah ada tanggal pasti yang tidak boleh lewat?', 'Access point untuk awal semester',           'Tanggalnya masih bisa digeser',    false),
  ('P3', 'Terjadwal', 3, 'Apakah dibutuhkan, tetapi tanggalnya fleksibel?',  'Proyektor pengganti yang sudah direncanakan', 'Ada layanan yang sudah terganggu', false),
  ('P4', 'Rendah',    4, 'Apakah tidak ada dampak kalau ditunda?',           'Kursi tambahan untuk lab',                   'Sudah ada jadwal pemakaiannya',    false);

INSERT INTO package_types (name) VALUES ('Barang'), ('Jasa'), ('Lisensi');
INSERT INTO channels (name, needs_written_summary, position) VALUES
  ('WhatsApp', false, 1), ('Email', false, 2), ('Telepon', true, 3), ('Rapat', true, 4), ('Datang langsung', true, 5);
INSERT INTO document_types (name) VALUES
  ('Penawaran'), ('Pembanding'), ('RF'), ('PO/SPK'), ('BAST'), ('Bukti follow up'), ('Lainnya');
INSERT INTO reasons (kind, name, pauses_sla) VALUES
  ('hold', 'Menunggu paket lain', true), ('hold', 'Ditunda', true),
  ('return', 'Dokumen kurang lengkap', false), ('return', 'Revisi harga atau spesifikasi', false),
  ('cancel', 'Kebutuhan dibatalkan', false), ('cancel', 'Anggaran tidak tersedia', false);

INSERT INTO workflows (name) VALUES ('Tender');
INSERT INTO stages (workflow_id, name, position, default_party_id, evidence_required)
SELECT w.id, v.name, v.pos, p.id, v.ev
FROM workflows w, (VALUES
  ('Spesifikasi', 1, 'Internal', false), ('Penawaran vendor', 2, 'Vendor', true),
  ('Pembanding', 3, 'Internal', true),   ('Pengajuan RF', 4, 'Internal', true),
  ('Proses finance', 5, 'Finance', true), ('PO/SPK terbit', 6, 'Finance', true),
  ('Pengerjaan vendor', 7, 'Vendor', true), ('BAST', 8, 'Internal', true)
) v(name, pos, party, ev) JOIN parties p ON p.name = v.party;

INSERT INTO sla_policies (stage_id, party_id, priority_id, target_days)
SELECT s.id, s.default_party_id, p.id, v.days[p.level]
FROM (VALUES
  ('Spesifikasi', ARRAY[2,3,5,7]), ('Penawaran vendor', ARRAY[4,6,7,10]), ('Pembanding', ARRAY[3,4,5,7]),
  ('Pengajuan RF', ARRAY[1,2,2,3]), ('Proses finance', ARRAY[5,10,14,20]), ('PO/SPK terbit', ARRAY[2,5,5,7]),
  ('Pengerjaan vendor', ARRAY[14,30,30,45]), ('BAST', ARRAY[2,3,3,5])
) v(stage, days) JOIN stages s ON s.name = v.stage CROSS JOIN priorities p;

INSERT INTO permissions (code, description) VALUES
  ('project.read', 'Melihat project dan log project'), ('project.write', 'Membuat dan mengubah project'),
  ('project.delete', 'Menghapus project yang belum punya RF'), ('followup.write', 'Mencatat follow up'),
  ('log.system.read', 'Melihat log sistem'), ('admin.manage', 'Mengubah pengaturan'), ('user.manage', 'Mengelola pengguna');
INSERT INTO roles (name) VALUES ('Admin'), ('Staf'), ('Viewer');
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON r.name = 'Admin'
  OR (r.name = 'Staf' AND p.code IN ('project.read', 'project.write', 'followup.write'))
  OR (r.name = 'Viewer' AND p.code = 'project.read');
