-- 0011: password awal wajib diganti, dan batas login serta masa sesi diatur lewat settings.
-- Aman untuk versi sebelumnya: kolom baru dengan nilai bawaan, dan baris settings baru.

ALTER TABLE users ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;

INSERT INTO settings (key, value, description) VALUES
  ('auth.session_hours',          '12', 'Masa berlaku sesi login (jam). Setelah itu harus login lagi'),
  ('auth.login_max_failures',     '5',  'Batas login gagal per akun dalam rentang waktu di bawah'),
  ('auth.login_max_failures_ip',  '20', 'Batas login gagal per alamat IP dalam rentang waktu di bawah'),
  ('auth.login_window_minutes',   '15', 'Rentang waktu hitungan login gagal (menit)'),
  ('auth.password_min_length',    '10', 'Panjang password minimal');
