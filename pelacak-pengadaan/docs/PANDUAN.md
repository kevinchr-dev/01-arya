# Panduan pemasangan dan pemulihan

Untuk petugas server. Semua perintah dijalankan dari folder `pelacak-pengadaan/` di server. Penjelasan mode, deploy, dan backup ada di `docs/OPERASI.md`.

## Yang harus disimpan di luar server
Tanpa ketiga hal ini, server yang hilang tidak bisa dipulihkan. Simpan di brankas password departemen, bukan di server:
1. **File `.env`** setiap lingkungan (stage, production). Berisi password database dan password salinan backup.
2. **`OFFSITE_PASSWORD`**. Salinan backup di luar server terenkripsi, dan tanpa password ini isinya tidak bisa dibuka siapa pun.
3. **Commit yang sedang dipakai.** Ada di Admin > Umum dan di `ops/status.sh`.

## A. Memasang pertama kali
Butuh Docker Engine dengan Compose v2, git, dan akses ke repo.

1. Ambil kode: `git clone <repo>` lalu masuk ke folder `pelacak-pengadaan/`.
2. Buat `.env` dari `.env.example`:
   - `APP_ENV=production` (atau `stage`), password acak untuk setiap akun database (`openssl rand -hex 24`), `APP_ORIGIN` = alamat publik HTTPS (atau `https://*.domain` kalau subdomainnya bisa berganti), `TRUST_PROXY=2`.
   - `BACKUP_PATH` di disk lain daripada database kalau ada.
   - Salinan di luar server: `OFFSITE_REPOSITORY` dan `OFFSITE_PASSWORD`. Untuk folder (NAS lewat NFS, disk USB), pasang dulu di server lalu isi `OFFSITE_PATH` dengan foldernya dan `OFFSITE_REPOSITORY=/offsite/pelacak`. Untuk S3/MinIO: `OFFSITE_REPOSITORY=s3:https://<alamat>/<bucket>` dengan `OFFSITE_S3_KEY_ID` dan `OFFSITE_S3_SECRET`. Kosong = belum ada salinan di luar server.
   - Simpan salinan `.env` di luar server (lihat di atas).
3. `docker compose up -d`: database, migrasi, backup otomatis (backup pertama langsung dibuat), dan proxy.
4. `ops/deploy.sh <commit>`: deploy pertama.
5. Admin pertama: `docker exec -it pelacak-<env>-blue-api-1 node apps/api/dist/cli.js buat-admin --username <u> --nama "<nama>"`. Password diketik, lalu diganti saat login pertama.
6. Minta pengelola proxy kampus mengarahkan alamat HTTPS ke `PROXY_BIND:PROXY_PORT` server ini (lihat bagian D).
7. Periksa: `ops/status.sh`, lalu di Admin > Umum pastikan backup terakhir berhasil. Kalau salinan di luar server diatur, `docker compose run --rm offsite daftar` menampilkan salinan pertama dalam satu jam.

## B. Memulihkan di server yang sama
Data salah atau rusak, tetapi server dan folder backupnya masih ada. Ikuti `docs/OPERASI.md` bagian 5 ("Memulihkan"). Setelah `terapkan`, jalankan juga `docker compose run --rm restore-files` sebelum menyalakan aplikasi. Perintah ini mengembalikan lampiran yang sudah dipindah ke sampah.

## C. Memulihkan di server baru
Server lama hilang. Yang dibutuhkan hanya `.env` yang tersimpan dan salah satu dari:
- **folder backup** (misalnya disk backup yang dipindah, atau salinan folder `BACKUP_PATH/<env>`), atau
- **salinan di luar server** (`OFFSITE_REPOSITORY` di `.env`).

Langkah ini diuji utuh oleh `ops/uji/server-baru.sh`.

1. Pasang Docker, ambil kode seperti langkah A.1, dan checkout commit yang terakhir dipakai.
2. Taruh `.env` yang tersimpan. `BACKUP_PATH` harus menunjuk ke folder yang **belum berisi file**.
3. Siapkan folder backup tanpa menyalakan database:
   ```sh
   docker compose run --rm init
   ```
   Jangan jalankan `docker compose up` dulu. Database baru yang kosong akan mengisi folder arsip dengan riwayat yang bukan milik server lama.
4. Ambil backupnya, salah satu:
   ```sh
   # dari salinan di luar server (yang terbaru)
   docker compose run --rm offsite ambil
   # atau dari folder backup: salin isinya ke BACKUP_PATH/<env>, lalu samakan pemiliknya
   sudo cp -a /mnt/disk-backup/production/. ./backup/production/ && sudo chown -R 999:999 ./backup/production
   ```
5. Lihat rentang yang tersedia, lalu pilih detiknya (WIB):
   ```sh
   docker compose run --rm restore rentang
   docker compose run --rm --no-deps restore terapkan "2026-12-30 14:05:33"
   ```
   Ketik ulang waktunya saat diminta. Di server baru tidak ada data lama yang perlu disisihkan.
6. Nyalakan database, lalu kembalikan lampiran. Lampiran diperiksa sidik jarinya terhadap database:
   ```sh
   docker compose up -d --wait db
   docker compose run --rm restore-files
   ```
   Perintah ini berhenti dengan pesan kalau ada lampiran yang tercatat tetapi hilang atau berbeda.
7. Nyalakan sisanya, deploy, lalu buat backup baru:
   ```sh
   docker compose up -d
   ops/deploy.sh <commit>
   docker compose exec maintenance sh /db/backup/backup.sh
   ```
8. Periksa di aplikasi: login, buka beberapa paket dan lampirannya, Admin > Umum. Riwayatnya tercatat di `riwayat-restore.log` di folder backup.
9. Arahkan proxy kampus ke server baru.

Data yang tersimpan sesudah salinan terakhir hilang. Salinan di luar server diperbarui setiap jam, folder backup setiap menit (WAL dan lampiran).

## D. HTTPS
HTTPS dipegang proxy kampus. Yang harus diatur di proxy kampus:
- Meneruskan ke `http://<server>:<PROXY_PORT>` dengan header `X-Forwarded-For` dan `X-Forwarded-Proto: https`.
- Mengalihkan HTTP ke HTTPS.
- Tidak memotong unggahan besar (batasnya dibaca aplikasi dari pengaturan) dan batas waktu baca paling tidak 300 detik untuk ekspor.

Yang sudah diatur di aplikasi:
- Cookie sesi `Secure`, `HttpOnly`, dan `SameSite=Lax` di stage dan production.
- `Strict-Transport-Security` dikirim proxy aplikasi. Browser hanya memakainya kalau halaman diterima lewat HTTPS.
- Permintaan yang mengubah data harus berasal dari `APP_ORIGIN`.
- `TRUST_PROXY=2`: IP di log adalah IP pengguna, dan tidak bisa dipalsukan dengan header buatan.

Pemeriksaan setelah dipasang: `curl -sI https://<alamat>/login` harus menampilkan `strict-transport-security` dan `content-security-policy`, dan login lewat alamat HTTPS harus berhasil.

## E. Pemeriksaan rutin
- Setiap minggu: Admin > Umum menunjukkan backup terakhir berhasil. Log > Sistem dengan jenis "Otomatis" menunjukkan tugas `offsite` (salinan di luar server, setiap jam) dan `files` (pembersihan folder file, harian) berhasil.
- Setiap bulan: `docker compose run --rm restore periksa "<kemarin siang>"` menampilkan data dengan benar.
- Setiap tahun, atau setelah mengganti lokasi salinan: jalankan langkah C di server cadangan.
