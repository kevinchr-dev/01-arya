# Keputusan

## Dikunci oleh pemilik project
Jangan diubah tanpa persetujuannya.

| Topik | Keputusan |
|---|---|
| Akses | Hanya internal departemen. Finance dan vendor belum punya akses; kejadian di pihak mereka dicatat staf lewat follow up |
| Unit yang dilacak | Paket. Satu project bisa punya beberapa paket, misalnya Barang dan Jasa |
| RF dan PO | 1 paket bisa punya beberapa RF. 1 nomor RF = tepat 1 nomor PO/SPK |
| Hitungan SLA | Sampai ke jam. 1 hari kerja = 24 jam pada hari kerja: masuk pukul 17.00, genap 1 hari pada pukul 17.00 hari kerja berikutnya |
| Hari kerja | Senin sampai Jumat. Sabtu, Minggu, dan hari libur dilewati. Berlaku untuk semua hitungan durasi |
| Beberapa RF dalam satu paket | Satu bola dan satu SLA per paket, mengikuti RF yang posisinya paling belakang |
| Jam mulai SLA | Waktu kejadian yang diisi di form, teliti sampai menit |
| Backup | Otomatis setiap hari pukul 03.00 WIB dan terbukti bisa dipulihkan |
| Pemulihan | Bisa ke tanggal, jam, menit, dan detik tertentu |
| Perubahan data | Selalu dalam transaksi database |
| Mode aplikasi | `APP_ENV`: `development`, `stage`, `production` |
| Info development | `/dev` menampilkan versi, waktu build, database, dan lainnya. Hanya di development |
| Deploy | Blue-green |
| Akhir pelacakan | BAST |
| Konfigurasi | Tidak ada nilai yang di-hardcode, semua lewat admin panel |
| Log | Dua jenis: log sistem (semua read dan write) dan log project (berantai, bisa dicari) |
| Follow up | Tombol ada di tiap kartu. Form terkunci ke kartu yang diklik dan menampilkan nama project di atas. Tidak ada pilihan paket |
| Prioritas | Empat tingkat, P1 sampai P4, dengan panduan saat memilih. Tidak ada nilai bawaan |
| Urutan kartu | Status SLA, lalu prioritas, lalu sisa hari |
| Tampilan | Sederhana dan elegan, mengikuti prinsip Human Interface Guidelines Apple. Navigasi memakai sidebar |
| Teknologi | Node.js untuk backend dan frontend, PostgreSQL, Docker |
| ID | UUIDv7 di semua tabel |
| Penghapusan | Soft delete untuk yang boleh dihapus, readonly untuk log |

## Sementara, menunggu konfirmasi pemilik
Kerjakan sesuai kolom ini. Buat supaya mudah diubah.

| Topik | Dipakai sekarang |
|---|---|
| Isi bukti yang salah unggah | Pengguna dengan izin `attachment.redact` boleh menghapus isi file dengan alasan. Catatannya tetap ada |
| Hak koreksi | Staf mengoreksi entrinya sendiri, Admin semua entri |
| Masa simpan backup | 14 hari. Pemulihan ke detik tertentu hanya bisa di dalam rentang ini |
| Salinan backup di luar server | Belum ada, menunggu lokasi dari pemilik |
| Kejadian di hari libur | Hitungan mulai pukul 00.00 hari kerja berikutnya |
| Server | Stage dan production boleh satu server, dengan database terpisah |
| Pengingat | Hanya di dalam aplikasi. Email dan WhatsApp belum dibuat |
| Data lama | Tidak ada fitur impor. Pengadaan yang sedang berjalan diinput manual dengan tanggal mundur |
| Angka target SLA | Contoh, akan diisi pemilik lewat admin panel |

## Keputusan teknis
| Topik | Keputusan | Alasan |
|---|---|---|
| Akses database | Kysely, bukan Prisma | Skema memakai view, domain, partisi, dan trigger yang ditulis langsung dalam SQL |
| Penjadwalan | Proses `worker` dengan jadwal sederhana, tanpa pg-boss atau Redis | Hanya ada sedikit pekerjaan harian. Tabel antrean butuh hapus permanen, bertentangan dengan aturan data |
| Login | Akun lokal dulu, kolom OIDC sudah tersedia | Server auth terpusat belum ada |
| Backup | Alat bawaan PostgreSQL (`pg_basebackup` dan arsip WAL) | Sudah ada di image resmi, tanpa layanan tambahan |
| Durasi | Dihitung dari log lewat view | Tidak mungkin berbeda dari log |

## Dipilih saat pengerjaan
_Claude Code menambahkan di sini: tanggal, pilihan, dan alasannya._

### 2026-12-30, tahap 1
- **Akar git tetap di `01-arya`** (dipilih pemilik). Workflow CI ada di `01-arya/.github/workflows/ci.yml`, dan semua path diberi awalan `pelacak-pengadaan/`.
- **Node 26 LTS**, dikunci lewat `.nvmrc` dan `engines`. Image memakai `node:26-slim`.
- **TypeScript 6.0.3**, bukan 7.x, karena typescript-eslint 8.79 baru mendukung TypeScript di bawah 6.1.
- **Kolom `users.must_change_password` dan batas login di `settings`** (migrasi 0011): `auth.session_hours` 12, `auth.login_max_failures` 5 per akun, `auth.login_max_failures_ip` 20 per IP, `auth.login_window_minutes` 15, `auth.password_min_length` 10. Hitungan gagal dibaca dari `system_logs` (login gagal), jadi tidak perlu tabel baru dan tetap benar untuk dua slot.
- **Sesi berlaku tetap**, tidak diperpanjang otomatis, supaya GET tidak memicu UPDATE dan baris audit. Token terdiri dari 32 byte acak. Yang disimpan di database hanya hash SHA-256-nya. Cookie `pelacak_sesi` memakai HttpOnly dan SameSite=Lax, ditambah Secure di luar development.
- **Ganti password mencabut semua sesi**, lalu menerbitkan sesi baru untuk perangkat yang dipakai, dalam satu transaksi.
- **Pesan login gagal selalu sama**, apa pun sebabnya: "Username atau password salah." Waktu prosesnya disamakan dengan memverifikasi hash tiruan kalau username tidak ada. Kalau terkena batas, jawabannya 429.
- **401 dan 403 dicatat** dengan `log_class='write'`, `action='denied'`, `outcome='denied'`, ditambah `detail.reason` (`no_session`, `no_permission`, `no_declaration`, `bad_origin`, `password_change_required`).
- **`APP_ORIGIN` boleh berisi beberapa alamat dipisah koma.** Development mengisi `http://localhost:5173` dan `http://127.0.0.1:5173`, karena browser menganggap keduanya asal yang berbeda dan pemeriksaan Origin akan menolak salah satunya. Stage dan production cukup satu alamat publik.
- **`GET /api/config` tanpa login** hanya berisi `appName`, `appEnv`, `version`, dan `timezone`, karena halaman login dan `/dev` perlu tahu modenya. Data master ikut setelah login (tahap 3).
- **Admin = pengguna aktif yang punya izin `user.manage`**, bukan nama role. `cli buat-admin` memberi role yang memiliki *semua* izin, dicari lewat izinnya. CLI menolak dipakai kalau admin sudah ada. Password dibaca dari stdin, tidak lewat argumen.
- **`deployments` di development** ditulis container sekali jalan `record-build` (`db/record-deployment.sh`, akun pemilik), sekali per `npm run dev`. Info build yang sama tidak dicatat dua kali.
- **Server web** berupa skrip kecil `node:http` (`apps/web/server/serve.mjs`) dengan daftar rute dari `packages/shared/src/routes.json`. Alamat lain, termasuk `/dev` di luar development, mendapat 404 dari server dengan isi dan header yang sama.
- **`int8` dari pg dibaca sebagai `number`** (detik kerja jauh di bawah 2^53). `numeric` dan `date` tetap string, supaya tidak bergeser zona.
- **Pemeriksaan bentrok edit memakai `updated_at::text`**, karena `Date` di JavaScript membuang mikrodetik.
- **Argon2id lewat `@node-rs/argon2`**: sudah punya binary jadi, jadi tidak perlu dikompilasi di image.
- **Font Inter disajikan sendiri** lewat `@fontsource-variable/inter`, tanpa CDN.
- **Worker tahap 1 hanya memegang advisory lock** (`WORKER_LOCK_KEY`), supaya `/dev` bisa menampilkan statusnya. Tugas hariannya dibuat di tahap 7.
- **Pemindai aturan `scripts/scan-kode.mjs`** menolak `DELETE FROM`, `.deleteFrom(`, `randomUUID()` di luar pembuat request id, dan nama data master yang ditulis sebagai string. Daftar nama dibaca dari database. Pengecualian per baris harus menulis alasannya: `// scan-ok: <alasan>`. Saat ini ada tiga, yaitu label menu dan judul halaman "Admin" (yang sama dengan nama role) dan satu request id.
- **Uji infrastruktur (`ops/uji/`) berjalan di project compose terpisah** dengan port, password, dan folder backup sendiri. Volume dan folder ujinya dibiarkan (tidak ada `down -v`), dan namanya dicetak di akhir.
- **Dependensi di container development** dipasang ke volume `node_modules` terpisah oleh service `install`, karena `node_modules` di host berisi binary untuk sistem operasi host. `npm ci` hanya dijalankan kalau hash `package-lock.json` berubah, karena `npm ci` menghapus `node_modules` dan `tsx watch` yang sedang berjalan akan jatuh. Setelah itu `scripts/cek-native.mjs` memastikan binary native benar-benar bisa dimuat, karena npm diam-diam melewatkan dependensi opsional yang gagal diunduh. Kalau belum lengkap, `install` mencoba sekali lagi, lalu gagal dengan pesan jelas.

### 2026-12-30, tahap 2
- **HTTPS dipegang proxy kampus di depan** (dipilih pemilik). Proxy aplikasi cukup HTTP di `PROXY_BIND:PROXY_PORT`. `TRUST_PROXY` boleh berupa jumlah hop: `2` = proxy aplikasi + proxy kampus. Jumlah hop dipakai, bukan daftar subnet, supaya alamat pengguna di jaringan privat kampus tidak ikut dipercaya.
- **Proxy aplikasi: nginx 1.30 (cabang stable)**, dikunci ke `nginx:1.30.9-alpine`. Slot aktif ada di satu file (`/etc/nginx/aktif/slot.conf`, volume `proxy_aktif`). Penggantian: tulis `.baru`, `nginx -t` terhadap salinan konfigurasi yang memuat file baru, `mv`, lalu `nginx -s reload`. Baris `# slot: <nama>` di file itu adalah satu-satunya sumber "slot aktif".
- **Proxy tanpa keep-alive ke klien; keep-alive ke slot dibatasi 3 detik.** Alasannya ada di `docs/OPERASI.md`: request hilang saat reload, dan 502 karena koneksi yang ditutup Node.
- **`proxy` memakai profile `bluegreen`** (`COMPOSE_PROFILES=bluegreen` di `.env` stage dan production), supaya `compose.yaml` yang sama tetap dipakai development tanpa proxy.
- **Image dibangun di server dari commit** (`scripts/build-images.sh <commit>` lewat git worktree sementara), tanpa registry. Image dengan tag yang sama tidak dibangun ulang.
- **Migrasi saat deploy memakai file migrasi yang dibawa image baru**, bukan isi folder checkout. Setelahnya diperiksa bahwa tidak ada migrasi image yang belum tercatat di `schema_migrations`.
- **Akun uji deploy** (`cli pastikan-akun-cek`): dibuat tanpa role kalau belum ada. Kalau sudah ada, tidak diubah, termasuk password-nya. Akun nonaktif tidak diaktifkan diam-diam.
- **Kunci deploy** berupa symlink `.deploy/<project>/lock` yang menunjuk ke pid pemegangnya. Pembuatannya atomik di Linux dan macOS, tanpa `flock`. Kunci yatim (prosesnya sudah mati) dibersihkan otomatis. Rollback memakai kunci yang sama.
- **Deploy yang ditolak karena kunci tidak dicatat** di `deployments`, karena belum ada yang dikerjakan. Deploy yang gagal di langkah mana pun sesudah image ada dicatat `failed` beserta langkahnya.
- **Slot baru yang gagal diuji dimatikan** (`stop api web`), supaya tidak terus mencoba menyala. Akibatnya, slot itu tidak bisa dituju rollback sampai ada deploy yang berhasil ke sana. `rollback.sh` menolak dengan pesan jelas kalau slot tujuan tidak menyala.
- **Worker ditukar dengan urutan: matikan yang lama, baru nyalakan yang baru**, lalu ditunggu sampai yang baru memegang kunci. Akibatnya ada jeda beberapa detik tanpa worker. Itu tidak masalah, karena tugasnya harian (tahap 7).
- **Header `X-App-Slot`** di setiap respons API dan `application_name` `pelacak-<slot>-api/worker` di koneksi database, supaya uji dan `status.sh` tahu slot mana yang melayani dan memegang kunci.
- **Pemeriksaan "pernah berhasil di stage"** untuk production membaca tabel `deployments` milik stage lewat `STAGE_ENV_FILE`. Kalau stage tidak terbaca, deploy production butuh `--force "alasan"`, dan alasannya ikut dicatat.
