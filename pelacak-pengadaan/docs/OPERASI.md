# Lingkungan, versi, dan deploy

## 1. Mode aplikasi
Satu variabel, `APP_ENV`, dengan tiga nilai: `development`, `stage`, `production`.

- Wajib diisi. Nilai kosong atau lain membuat API, worker, dan skrip **berhenti saat mulai** dengan pesan yang jelas. Jangan pernah menganggapnya `development` secara diam-diam.
- `APP_ENV` dibaca saat container **berjalan**, bukan saat build. Image yang sama persis dipakai di stage lalu production. Web mengambil mode dari `GET /api/config`, bukan dari variabel Vite.
- `NODE_ENV` bukan penggantinya. Image hasil build selalu `NODE_ENV=production`, di stage sekalipun.
- Hanya satu modul yang membaca `process.env`. Bagian lain memakai objek konfigurasi yang sudah divalidasi.
- Setiap lingkungan punya database, volume, password, dan file `.env` sendiri.

| Perilaku | development | stage | production |
|---|---|---|---|
| `/dev` dan `/api/dev/info` | Ada | 404 | 404 |
| Tanda lingkungan di layar | "Development" | "Stage" | Tidak ada |
| Data contoh (`npm run seed:demo`) | Boleh | Ditolak | Ditolak |
| Detail error teknis di respons | Boleh | Tidak | Tidak |
| Cookie `Secure` dan HTTPS | Opsional | Wajib | Wajib |
| Deploy blue-green | Tidak, pakai hot reload | Ya | Ya |

Isi `.env` tidak pernah masuk ke image, log, atau halaman `/dev`.

## 2. Versi
- Nomor versi dari `package.json` di root, mengikuti SemVer.
- Saat build, image menerima versi, commit lengkap, nama cabang, waktu build (UTC), dan nama migrasi terakhir yang dibawanya.
- Image diberi tag commit. **Jangan memakai `latest`** untuk deploy.
- API mengirim header `X-App-Version`. Kalau berbeda dari versi web yang sedang terbuka, tampilkan "Versi baru tersedia" dengan tombol muat ulang. Jangan memuat ulang otomatis, karena form yang sedang diisi akan hilang.

## 3. Halaman `/dev` (mockup `19`)
Hanya saat `APP_ENV=development`. Di mode lain, rute web dan API menjawab 404 yang sama dengan alamat yang tidak ada. Pemeriksaannya di server.

| Kelompok | Isi |
|---|---|
| Aplikasi | Versi, waktu build, mode, commit dan cabang, cocok tidaknya versi API dan web, versi Node.js, menyala sejak |
| Database | Status dan lama respons, versi PostgreSQL, migrasi terakhir dan waktunya (`schema_migrations`), migrasi yang dibawa image tetapi belum dijalankan, ukuran |
| Pendukung | Worker aktif atau tidak, penyimpanan file bisa ditulis dan sisa ruang, backup terakhir dan hasilnya (`system_logs`, job `backup`) |
| Kalender SLA | Zona waktu, hari kerja, libur berikutnya |
| Riwayat build | 20 baris terakhir dari `deployments` |

- Tidak perlu login, jadi **tidak boleh** memuat password, token, isi `.env`, alamat database, atau data project.
- Bagian yang gagal diperiksa menampilkan "Gagal diperiksa" beserta alasannya, tanpa menjatuhkan bagian lain.
- "Salin info" menyalin semuanya sebagai teks untuk laporan bug.
- Di development, setiap `npm run dev` menambah satu baris `deployments`, bukan setiap kali hot reload. Yang menulis adalah container sekali jalan `record-build` (`db/record-deployment.sh`, akun pemilik database), karena `app_api` tidak boleh menulis ke tabel itu.

Di stage dan production, versi yang berjalan dilihat lewat `ops/status.sh`, dan oleh Admin di Admin > Umum.

## 4. Blue-green
Dua salinan aplikasi, **blue** dan **green**. Hanya satu yang menerima pengguna. Versi baru dipasang di salinan yang menganggur, diperiksa, lalu lalu lintas dipindahkan sekaligus.

```
              +--> blue  (web, api, worker)  versi lama, tetap menyala
pengguna --> proxy
              +--> green (web, api, worker)  versi baru, diperiksa dulu
                       |
          database dan penyimpanan file: SATU, dipakai bersama
```

### Susunan
- `compose.yaml`: `db`, `migrate`, `maintenance`, `proxy`. Tidak disentuh saat deploy aplikasi. `proxy` (nginx) hanya menyala dengan `COMPOSE_PROFILES=bluegreen`, jadi tidak ikut di development.
- HTTPS dipegang **proxy kampus** di depan. Proxy aplikasi cukup HTTP di `PROXY_BIND:PROXY_PORT`. `TRUST_PROXY=2` (proxy aplikasi + proxy kampus) supaya IP di log adalah IP pengguna dan tidak bisa dipalsukan.
- `compose.app.yaml`: `web`, `api`, `worker` untuk satu slot, dijalankan sebagai project `pelacak-<env>-blue` dan `pelacak-<env>-green`, menempel ke network milik `compose.yaml`.
- Slot aktif ditentukan satu file konfigurasi proxy. Penggantiannya atomik (tulis file baru, periksa konfigurasinya, `mv`, lalu reload tanpa memutus koneksi).

### `ops/deploy.sh <commit>`
Berhenti di langkah pertama yang gagal. Sampai langkah 7, pengguna tidak terpengaruh.
1. Ambil kunci supaya tidak ada dua deploy bersamaan. Tolak kalau `APP_ENV` bukan `stage` atau `production`.
2. Untuk production: pastikan commit ini pernah berhasil di stage. Kalau tidak, minta `--force` beserta alasan.
3. Pastikan backup terakhir yang berhasil berumur di bawah 26 jam dan pengarsipan WAL sehat. Kalau tidak, jalankan `db/backup/backup.sh` dulu. Lalu catat waktu saat ini sampai detik: itulah titik pemulihan kalau migrasinya merusak data.
4. Jalankan migrasi.
5. Nyalakan slot yang menganggur dengan image baru, **tanpa worker**.
6. Tunggu `GET /api/health/ready`, lalu uji singkat langsung ke slot itu: halaman web, login akun uji, `GET /api/auth/me`, dan `GET /api/board` setelah board ada. Akun uji (`DEPLOY_CHECK_USER`, tanpa izin apa pun) dibuat otomatis saat deploy pertama dan tidak pernah diubah dari skrip.
7. Pindahkan proxy, lalu periksa sekali lagi lewat proxy aplikasi bahwa `X-App-Version` dan `X-App-Slot` sudah yang baru. Alamat publik (proxy kampus) tidak diperiksa dari skrip, karena belum tentu terjangkau dari server.
8. Matikan worker lama, nyalakan worker baru.
9. Catat ke `deployments`. Kegagalan juga dicatat.

Slot lama **tetap menyala** sampai deploy berikutnya, supaya bisa kembali dalam hitungan detik.

### `ops/rollback.sh`
Pindahkan proxy ke slot sebelumnya, tukar worker, catat. **Database tidak ikut mundur.** Karena itu ada aturan migrasi di bawah. Kalau datanya yang rusak, pakai pemulihan di bagian 5.

### `ops/status.sh`
Slot aktif, versi dan kesehatan kedua slot, migrasi terakhir, lima deploy terakhir.

### Memasang pertama kali (stage atau production)
```sh
cp .env.example .env    # APP_ENV=stage atau production, password acak, dan bagian "Stage dan production"
docker compose up -d    # db, migrate, maintenance, proxy (menjawab 503 sampai deploy pertama)
ops/deploy.sh <commit>  # deploy pertama ke blue
docker exec -it pelacak-<env>-blue-api-1 node apps/api/dist/cli.js buat-admin --username <u> --nama "<nama>"
```
Stage dan production di server yang sama: dua folder (atau dua file `.env` dengan `ENV_FILE=...`), masing-masing dengan `DB_PORT`, `PROXY_PORT`, dan `BACKUP_PATH` sendiri.

### Kenapa proxy tanpa keep-alive ke klien
Saat reload, nginx menutup koneksi keep-alive yang sedang menganggur. Request yang dikirim klien tepat pada saat itu hilang; ini terbukti di `ops/uji/bluegreen.sh` (6 dari sekitar 20.000 request). Karena yang terhubung ke proxy aplikasi adalah proxy kampus, bukan browser, setiap request memakai koneksi sendiri (`keepalive_timeout 0`). Koneksi ke slot tetap keep-alive, dengan batas 3 detik, lebih pendek dari keep-alive Node (5 detik), supaya tidak ada 502 karena koneksi yang baru ditutup Node.

### Aturan migrasi
Versi lama masih berjalan saat migrasi sudah masuk. Setiap migrasi harus **aman untuk versi sebelumnya**:
- Boleh langsung: tabel baru, kolom baru yang boleh kosong atau punya nilai bawaan, view baru, indeks baru.
- Menghapus atau mengganti nama kolom, tabel, atau view, dan memperketat aturan: bagi menjadi dua rilis. Rilis pertama menambah yang baru dan berhenti memakai yang lama. Rilis berikutnya baru menghapus.
- Uji otomatis: jalankan uji API **versi rilis sebelumnya** terhadap database yang sudah dimigrasi. Belum ada rilis sebelumnya, jadi uji ini dibuat bersama migrasi pertama sesudah rilis pertama.

Migrasi yang dibuat sebelum rilis pertama (0001 sampai 0011) belum terikat aturan ini. Walaupun begitu, 0011 sudah ditulis aman: hanya menambah kolom dengan nilai bawaan dan baris `settings`.

### Pemeriksaan kesehatan
- `GET /api/health/live`: proses hidup.
- `GET /api/health/ready`: database terjangkau, semua migrasi yang dibawa image sudah dijalankan, penyimpanan file bisa ditulis. Jawabannya hanya siap atau tidak, tanpa rincian.

### Berhenti dengan rapi
Saat menerima `SIGTERM`: berhenti menerima request baru, selesaikan yang berjalan termasuk unggahan (maksimum 30 detik), tutup koneksi database.

Worker memegang advisory lock PostgreSQL, jadi tidak mungkin dua worker mengerjakan tugas yang sama. Kunci yang sama dipakai `/dev` untuk mengetahui worker aktif.

### Batasnya
- Kedua slot berada di satu server. Ini mencegah gangguan saat deploy, **bukan** saat servernya rusak.
- Pembaruan PostgreSQL atau proxy tetap butuh jeda singkat.
- Memori untuk aplikasi perlu sekitar dua kali lipat.

## 5. Backup dan pemulihan
Tiga lapis perlindungan:

| Kejadian | Yang melindungi | Data yang hilang |
|---|---|---|
| Aplikasi gagal di tengah penyimpanan | Transaksi: semuanya batal | Tidak ada |
| Server mati mendadak | WAL: saat menyala lagi, PostgreSQL menyelesaikan sendiri | Tidak ada yang sudah berstatus "tersimpan" |
| Salah ubah data, migrasi merusak, disk rusak | Backup penuh + arsip WAL | Bisa kembali ke detik mana pun. Kalau disk database hancur, paling banyak sekitar 1 menit terakhir |

**WAL** adalah jurnal semua perubahan. PostgreSQL menulisnya ke jurnal sebelum ke tabel. Backup penuh ditambah jurnalnya bisa diputar ulang sampai detik yang diminta.

### Yang berjalan otomatis
- Setiap potongan WAL disalin ke folder backup, paling lambat tiap 60 detik selama ada perubahan.
- Setiap pukul 03.00 WIB: backup penuh, periksa sidik jarinya, lalu **pulihkan ke server sementara dan baca seluruh isinya**. Hanya yang lolos yang ditandai siap (`.siap`). Hasilnya dicatat di `system_logs`.
- Kalau gagal, dicoba lagi 15 menit kemudian. Kalau server mati pada pukul 03.00, backup jalan saat menyala.
- Disimpan 14 hari (`BACKUP_KEEP_DAYS`).
- **Lampiran**: setiap menit, file baru disalin ke `lampiran/` di folder backup. File tidak pernah berubah, jadi yang sudah ada tidak disalin lagi. File yang isinya dihapus (`attachment.redact`) ikut dihapus dari backup. Backup harian memeriksa bahwa setiap lampiran yang tercatat ada di backup dengan sidik jari yang sama; kalau tidak, backup dianggap gagal.
- **Folder file** dibersihkan worker setiap hari: file tanpa catatan yang lebih tua dari satu hari dipindah ke `sampah/`, dan baru dihapus setelah `BACKUP_KEEP_DAYS` hari. File yang ternyata dirujuk lagi (setelah pemulihan) dikembalikan. Hasilnya dicatat di `system_logs` (`job = files`).
- **Salinan di luar server** (kalau `OFFSITE_REPOSITORY` diisi): setiap jam dan setelah backup harian, seluruh folder backup dikirim dengan restic, terenkripsi dengan `OFFSITE_PASSWORD`. Hanya bagian yang berubah yang dikirim. Salinan yang lebih tua dari `BACKUP_KEEP_DAYS` hari dibuang, lalu repositorinya diperiksa. Hasilnya dicatat di `system_logs` (`job = offsite`). `docker compose run --rm offsite daftar` menampilkan salinan yang ada.

### Memulihkan
```sh
# 1. Rentang yang tersedia
docker compose run --rm restore rentang

# 2. Lihat isinya pada detik itu. Database asli tidak disentuh dan aplikasi tetap jalan
docker compose run --rm restore periksa "2026-12-30 14:05:33"

# Kalau hanya sebagian data yang salah, buka lalu salin yang diperlukan. Biasanya ini cukup
docker compose run --rm restore buka "2026-12-30 14:05:33"

# 3. Mengganti seluruh database. Matikan kedua slot aplikasi dulu
docker compose stop maintenance db
docker compose run --rm --no-deps restore terapkan "2026-12-30 14:05:33"
docker compose up -d --wait db
docker compose run --rm restore-files   # lampiran yang sudah dipindah ke sampah dikembalikan dari backup
docker compose up -d
```
- Semua yang tersimpan **sesudah** detik itu hilang dari database aktif, termasuk lognya. Karena itu data lama tidak dihapus, tetapi disimpan di sebelahnya sebagai `docker.sebelum-<waktu>`. Hapus manual setelah yakin.
- Setiap pemulihan dicatat di `riwayat-restore.log` di folder backup.
- Setelah pemulihan, jalankan backup baru: `docker compose exec maintenance sh /db/backup/backup.sh`.
- Untuk kembali ke cabang waktu sebelum pemulihan terdahulu, tambahkan `-e TIMELINE=1` (nomor cabangnya) setelah `run --rm`.
- Untuk salah hapus satu data, biasanya tidak perlu semua ini: soft delete tinggal dipulihkan, dan nilai lama ada di `system_logs.old_data`.

### Batasnya
- Bawaannya, folder backup ada di server yang sama. **Kalau servernya hilang, backupnya ikut hilang**, kecuali salinan di luar server diatur. Pemulihan di server baru: `docs/PANDUAN.md` bagian C.
- Salinan di luar server tertinggal paling lama satu jam dari folder backup.
- Folder backup berisi seluruh data. Batasi aksesnya. Salinan di luar server sudah terenkripsi; password-nya (`OFFSITE_PASSWORD`) harus disimpan di luar server, karena tanpa itu salinannya tidak bisa dibuka.
- Kalau pengarsipan WAL gagal terus, WAL menumpuk di disk database. Peringatan di Admin harus ditindaklanjuti.
- Upgrade ke versi utama PostgreSQL berikutnya butuh backup baru. Backup lama hanya bisa dipulihkan dengan versi 18.
