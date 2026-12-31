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
| Isi bukti yang salah unggah | Pengguna dengan izin `attachment.redact` boleh menghapus isi file dengan alasan. Catatannya tetap ada |
| Hak koreksi | Staf mengoreksi entrinya sendiri, Admin semua entri |
| Masa simpan backup | 14 hari. Pemulihan ke detik tertentu hanya bisa di dalam rentang ini |
| Kejadian di hari libur | Hitungan mulai pukul 00.00 hari kerja berikutnya |
| Server | Stage dan production boleh satu server, dengan database terpisah |
| Pengingat | Hanya di dalam aplikasi. Email dan WhatsApp belum dibuat |
| Data lama | Tidak ada fitur impor. Pengadaan yang sedang berjalan diinput manual dengan tanggal mundur |
| Angka target SLA | Contoh, akan diisi pemilik lewat admin panel |

## Sementara, menunggu konfirmasi pemilik
Kerjakan sesuai kolom ini. Buat supaya mudah diubah. Delapan butir lainnya dikunci pemilik apa adanya pada 2026-12-31 (tahap 7).

| Topik | Dipakai sekarang |
|---|---|
| Salinan backup di luar server | Mekanismenya siap (restic, terenkripsi, setiap jam), lokasinya belum ada. Diatur lewat `OFFSITE_REPOSITORY` di `.env` saat pemilik menentukan lokasi |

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
- **`APP_ORIGIN` boleh berisi beberapa alamat dipisah koma.** Development mengisi `http://localhost:5173` dan `http://127.0.0.1:5173`, karena browser menganggap keduanya asal yang berbeda dan pemeriksaan Origin akan menolak salah satunya. Stage dan production cukup satu alamat publik, atau `https://*.domain` (lihat tahap 7).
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

### 2026-12-30, tahap 3
- **"Perlu di-follow up hari ini" dibaca dari view baru `v_followup_due`** (migrasi `0012`, hanya menambah view). `is_scheduled` = `next_followup_on` sudah tiba di zona `app.timezone`; `is_stale` = waktu kerja sejak kejadian terakhir paket (`occurred_at`, semua jenis kejadian) mencapai `followup.stale_days` hari kerja. "Paket aktif" = belum ditutup; paket yang dijeda tetap ikut, supaya penundaan yang lama juga dikonfirmasi.
- **Data master ikut `GET /config` hanya untuk sesi yang sah dan sudah mengganti password awal.** Isinya alur kerja, tahap, pihak, prioritas, jenis paket, pengguna aktif (nama saja, untuk PIC), dan target SLA aktif. Yang tidak aktif ikut dengan tanda `isActive`, supaya kolom board tetap muncul selama masih ada paket di sana. Di web, cache config mengikuti pengguna yang login, jadi berganti sendiri setelah login dan logout.
- **Warna label prioritas mengikuti urutan `level`**, bukan kodenya: level paling mendesak gelap, berikutnya abu-abu, sisanya terang.
- **Setiap paket baru mendapat kejadian `created` di rantai paketnya**, baik dari project baru maupun dari tambah paket, lalu `transition` pertama. Nama paket bawaan = nama jenis paketnya.
- **Tahap awal project baru = tahap aktif dengan `position` terkecil di alur kerja**, pemegangnya `default_party_id` tahap itu. Tahap tanpa pemegang bawaan ditolak dengan pesan untuk admin.
- **Tanggal mulai** diisi lewat `datetime-local` dan dibaca sebagai jam di zona `app.timezone`, bukan zona browser. Kosong = waktu transaksi database. Masa depan ditolak (toleransi 5 menit, sama dengan trigger).
- **Target SLA di form project baru** ditampilkan untuk semua tahap aktif di alur kerja terpilih, dengan pemegang bawaan tiap tahap. Mockup hanya menyebut satu tahap; PRD tidak menentukan tahap mana yang "relevan".
- **Saringan status board** (Berjalan, Selesai, Batal) berupa pilihan di samping Pemegang/Tahap. Paket selesai dan batal tampil sebagai daftar, bukan kolom, karena tidak punya pemegang lagi. Belum ada di mockup.
- **Teks panduan prioritas** memakai `guide_question` dari database apa adanya. Mockup menulisnya sebagai pernyataan ("Ada layanan yang berhenti sekarang"); database menyimpannya sebagai pertanyaan.
- **Tombol Follow up di kartu** sudah tampil seperti mockup, tetapi baru memberi tahu "Form follow up belum tersedia di versi ini." Formnya tahap 4. Judul kartu juga belum menjadi tautan, karena halaman detail paket baru ada di tahap 4.
- **Tambah paket baru tersedia di API** (`POST /projects/:id/packages`). Tombolnya berada di halaman detail paket (PRD §3), jadi baru tampil di tahap 4.
- **`Idempotency-Key` belum dibuat** untuk `POST /projects`. Kriteria "klik Simpan dua kali hanya membuat satu entri" ada di tahap 4, bersama tabelnya. Sampai saat itu, tombol Simpan dinonaktifkan selama menyimpan.
- **Uji tampilan memakai stack terpisah** (`ops/uji/tampilan-board.sh`) berisi data contoh `ops/uji/contoh-board.sql`, supaya database development tidak terisi data contoh. Uji Playwright biasa (`tests/e2e/board.spec.ts`) membuat project "Uji e2e …" di database yang dituju, sama seperti uji login membuat pengguna uji.
- **Folder uji `ops/uji` memakai path asli (`pwd -P`).** Di macOS, `TMPDIR` bawaan ada di `/var/folders`, dan `/var` adalah symlink. Docker Desktop tidak mengikuti symlink untuk bind mount, jadi backup uji tertulis di dalam VM Docker dan `bluegreen.sh` menunggu backup yang tidak pernah muncul. Ditemukan saat menjalankan ulang uji blue-green di tahap 3.

### 2026-12-31, tahap 4
- **Migrasi `0013` menambah dua hal.** Pertama, tabel `idempotency_keys` (hanya bisa ditambah): kunci unik per pengguna, hash isi request, dan jawaban yang disimpan, ditulis dalam transaksi yang sama dengan tindakannya. Kunci yang sama dengan isi berbeda ditolak 422. Kedua, penanda tahap `stages.requires_document` (`rf`, `po`, `handover`). Masuk ke tahap itu ditolak kalau ada RF aktif yang belum punya dokumen tersebut, dan pesannya menyebut RF yang tertinggal. Data awal: Proses finance butuh RF; PO/SPK terbit, Pengerjaan vendor, dan BAST butuh PO. Kode membaca penanda, bukan nama tahap.
- **Kunci pengulangan di web dibuat per isian form**, dipertahankan selama koneksi putus atau error server, dan diganti setelah ditolak 4xx (isian sudah berubah). Tombol Simpan dikunci lewat ref, jadi beberapa klik dalam satu tick hanya mengirim satu request.
- **Batas lampiran `attachment.max_mb` inklusif**: file tepat 20 MB diterima, satu byte lebih ditolak. Busboy menandai batas saat ukuran mencapai `fileSize`, jadi API memberinya batas + 1 byte. Ditemukan oleh uji unggahan di `bluegreen.sh`.
- **Follow up yang memindahkan bola tidak boleh mundur tahap.** Mundur memerlukan alasan `return`, dan itu lewat Pindah tahap.
- **Dokumen dibatalkan berurutan dari ujung rantai**: BAST dulu, lalu PO, lalu RF. Membatalkan RF yang masih punya PO aktif ditolak dengan pesan yang menyebut dokumennya.
- **Kontak baru dari form follow up** menjadi milik pihak yang sedang memegang bola. Kontak pihak itu tampil paling atas di pilihan.
- **"Yang dijanjikan" menjadi isian sendiri** di bawah jawaban saat respons Dijanjikan, karena `commitments.what` wajib. Gambar 06 hanya menampilkan tanggal.
- **Saran untuk kanal yang butuh ringkasan tertulis** berbunyi "Kirim ringkasan pembicaraan secara tertulis ke kontak, lalu lampirkan screenshot-nya." Gambar 07 menyebut "WhatsApp atau email", tetapi nama kanal adalah data master.
- **Pemeriksaan hari libur di form** (tanggal janji dan follow up lagi) hanya berupa peringatan, dengan tombol "Pakai <hari kerja berikutnya>". Hitungan waktu kerja tetap di database.
- **Judul panel janji di detail adalah "Janji"**, bukan "Janji Finance" seperti gambar 05, karena satu paket bisa punya janji dari beberapa pihak. Pihak dan kontak ditulis di bawah setiap janji.
- **Total per pihak di ringkasan detail** dimulai dari pemegang sekarang, lalu yang paling lama memegang, seperti gambar 05.
- **Subjudul RF di detail adalah tanggal pengajuan** ("Diajukan 24 Nov"). Gambar 05 menampilkan keterangan barang, tetapi tabel `requisitions` tidak punya kolom keterangan.
- **Tombol yang tidak ada di gambar 05** (Tandai selesai, Batalkan paket, Ubah project atau prioritas, Hapus project) dikumpulkan di menu "Lainnya" di samping Follow up. Bagian "Vendor diundang" (undang vendor, tanggapan, nilai, pemenang) ditambahkan di panel samping, di atas "Paket lain".
- **Ringkasan riwayat = catatan pengguna kalau ada**, kalau tidak teks yang dibuat dari kejadiannya ("Pindah ke …, …").
- **Koreksi**: teks pengganti disimpan di `new_data` kejadian `correction`. Tahap dan pemegang hanya bisa dikoreksi pada perpindahan. Koreksi atas koreksi ditolak; perbaiki entri aslinya lagi.
- **Mengunduh bukti dicatat sebagai `write`/`download`** di `system_logs`, dalam transaksi yang sama dengan pembacaan metadatanya. Jawaban unduhan memakai `nosniff`, CSP `sandbox`, `no-store`, dan `Content-Disposition: inline` hanya untuk gambar dan PDF.
- **Hapus isi bukti** menghapus file dari penyimpanan setelah `COMMIT`. Salinannya di folder backup **tidak** dihapus, karena CLAUDE.md aturan 14 melarang menyentuh isi folder backup. Cara menanganinya ditunda ke tahap 7 dan perlu keputusan pemilik.
- **`v_party_time.followup_count` masih menghitung follow up yang dibatalkan lewat koreksi** (dicatat sejak tahap 1). Angka "N follow up" di detail ikut view apa adanya. Perbaikannya perlu migrasi view baru dan persetujuan pemilik.
- **Lembar (sheet) memakai `<dialog>` bawaan browser**: Escape, klik di luar, dan tombol kembali menutupnya. Isian yang belum disimpan meminta konfirmasi "Buang" dulu. Menu "Lainnya" menutup sendiri saat salah satu tindakannya dipilih.
- **Data contoh `ops/uji/contoh-board.sql` sekarang memuat perjalanan gambar 05** (waktu sama dengan `uji_skema.sql`). Karena dibuat hari ini untuk kejadian yang sudah lewat, setiap entri berlabel "Diinput terlambat" dan janji 30 Des tampil meleset. Itu perilaku yang benar untuk data itu, bukan beda tampilan.

### 2026-12-31, tahap 5
- **Satu Simpan = satu transaksi untuk seluruh halaman admin**, dengan kunci pengulangan. Setiap baris lama membawa versinya (`updated_at` sampai mikrodetik). Kalau orang lain sudah mengubah baris itu, seluruh simpanan ditolak 409 dengan pesan "Muat ulang halaman". Jawaban simpan memuat halaman yang sudah diperbarui dari transaksi yang sama.
- **Hapus hanya untuk data yang belum pernah dipakai**; sisanya hanya bisa dinonaktifkan (pesan "Sudah pernah dipakai…"). Data yang dihapus tetap terbaca di admin lewat "Tampilkan yang dihapus" dan bisa dipulihkan. Tidak ada `DELETE`. Kolom Hapus/Pulihkan di ujung baris tidak ada di mockup.
- **Peringatan saat menonaktifkan yang masih dipakai** muncul di bawah baris ("… masih dipakai N paket aktif"), dihitung dari `v_board`. Simpanan tetap diizinkan; yang sudah berjalan tetap memakainya.
- **SLA**: satu baris per tahap untuk pemegang awalnya, ditambah baris untuk pasangan tahap dan pemegang lain lewat "Tambah aturan". Peringatan (%) dan status berlaku untuk semua prioritas di baris itu. Angka dikosongkan = target dihapus. Kombinasi tahap aktif × pemegang awal × prioritas aktif tanpa target dihitung sebagai kekurangan dan ditandai merah. Kalau ada lebih dari satu alur kerja, muncul pilihan alur kerja.
- **Prioritas baru** mendapat level setelah yang terakhir; urutan tidak bisa diubah. Kode hanya bisa diisi untuk baris baru. `guide_avoid` tidak ditampilkan (tidak ada di gambar 11).
- **Alur kerja** mendapat kolom "Dokumen wajib" untuk `requires_document` (tidak ada di gambar 12). Alur kerja baru dibuat di Data master.
- **Kalender**: ketujuh hari tampil sebagai "Setiap Senin" sampai "Setiap Minggu"; sakelar menyala = hari nonaktif. Keterangan "Akhir pekan" di gambar 13 tidak disimpan, karena `work_days` tidak punya kolom itu. Hari libur tidak punya `is_active`, jadi sakelarnya berarti hapus/pulihkan. Hari libur yang lewat lebih dari setahun tidak ditampilkan. Minimal satu hari kerja dalam seminggu.
- **Data master**: penanda bisa diubah per kelompok: pemegang (internal atau pihak luar, dan warna), kanal (butuh ringkasan tertulis), alasan tunda (menghentikan SLA atau tidak). Jenis alasan dipilih saat membuat dan tidak bisa diubah. "Menutup paket" untuk BAST di gambar 14 tidak punya kolom; jenis dokumen tampil "Tanpa penanda". Ada saringan kelompok.
- **Pengguna**: kolom Role berupa pilihan. "Lihat log sistem" dan "Ubah pengaturan" hanya menunjukkan isi role yang dipilih (`log.system.read`, `admin.manage`), tidak bisa diubah per orang, karena izin melekat ke role. Di gambar 15 keduanya sakelar biasa. Pengguna baru diisi username dan password awal (wajib diganti). Pengguna lama bisa "Atur ulang password". Menonaktifkan atau mengatur ulang password mengakhiri semua sesinya. Pengguna dengan beberapa role dari sebelum admin panel ada diberi tahu bahwa menyimpan role baru menggantikan semuanya.
- **Admin = pengguna aktif yang punya izin `user.manage`** (sejak tahap 1). Setiap simpanan Pengguna atau Role diperiksa di akhir transaksi, di bawah advisory lock, dan dibatalkan kalau tidak ada admin tersisa. Admin tidak bisa menonaktifkan dirinya sendiri.
- **Halaman baru di luar mockup**: "Vendor dan kontak" (dua tabel, kontak pihak internal tanpa vendor) dan "Role dan izin" (sakelar izin per role, label dari `permissions.description`). Keduanya memakai komponen tabel admin yang sama.
- **Umum** menampilkan semua baris `settings` dengan label dan satuan per kunci; kunci baru tanpa label memakai keterangannya dari database. Aturan isian per kunci ada di `SETTING_RULES` (kunci = kontrak kode, seperti kode izin). "Urutan kartu di board" di gambar 16 bukan pengaturan (urutannya tetap, PRD §2), jadi tidak ditampilkan. Ditambah bagian "Versi dan backup": versi, commit, cabang, waktu build, slot, backup berhasil terakhir, awal rentang yang bisa dipulihkan, arsip WAL terakhir, dan backup gagal terakhir. Pemulihan tidak bisa dijalankan dari web.
- **Awal rentang pemulihan** dicatat oleh `db/backup/backup.sh` (`detail.earliest` = backup dasar tertua yang masih disimpan) bersama catatan backup berhasil.
- **Peringatan backup di semua halaman** untuk pengguna dengan `admin.manage`: `GET /admin/status` diperiksa setiap 10 menit. Muncul kalau backup berhasil terakhir lebih tua dari 26 jam (atau belum ada) atau `pg_stat_archiver` mencatat kegagalan setelah arsip terakhir yang berhasil.
- **Menu admin** muncul sebagai sub menu di sidebar saat berada di `/admin/...`, disaring menurut izin: `user.manage` saja hanya melihat Pengguna dan Role dan izin. `/admin` membuka menu pertama yang boleh dibuka.
- **Pindah halaman dengan isian admin yang belum disimpan** meminta konfirmasi "Buang", sama dengan lembar di tahap 4.

### 2026-12-31, tahap 6
- **Log project** dibaca dari `v_project_log`. Pencarian bebas = `search_text ILIKE` (huruf `%`, `_`, `\` dicari apa adanya). Karena `search_text` memuat semua nomor RF, PO, dan BAST paketnya, mencari nomor PO juga menemukan kejadian sebelum PO terbit. Saringan pihak memakai pihak follow up kalau ada, kalau tidak pihak kejadiannya. "Perpindahan" mencakup `transition` dan `closed`. Tanggal dibaca di zona waktu aplikasi, akhir inklusif.
- **Kecepatan pencarian**: tidak ada migrasi indeks. `search_text` disusun dari beberapa tabel di view, jadi indeks trigram tidak bisa dipakai tanpa kolom tersimpan, dan kolom itu berarti mengubah tabel log yang hanya-tambah. Yang lambat ternyata kuerinya: total dan halaman masing-masing memindai semua kejadian. Sekarang, dengan kata pencarian, id yang cocok dicari sekali (`MATERIALIZED`) lalu dipakai untuk total dan halaman, dan rincian (janji, status dibatalkan, pemegang sebelumnya) hanya dihitung untuk baris di halaman. Tanpa kata pencarian, halaman diambil lewat indeks `occurred_at`. Di 50.000 kejadian, terlama sekitar 660 ms. Kalau suatu saat melewati 1 detik, langkah berikutnya adalah kolom pencarian tersimpan di tabel terpisah lewat migrasi baru.
- **Dimuat bertahap** dengan cursor (waktu kejadian dan id baris terakhir), 50 baris per halaman, tombol "Muat lagi". Total hanya dihitung di halaman pertama.
- **Log sistem** bawaannya 30 hari terakhir, karena tumbuh cepat (setiap read dicatat). Log project tidak punya rentang bawaan, supaya pencarian nomor menemukan seluruh riwayat. Jenis "Write" = `log_class` write selain login dan tugas otomatis; "Otomatis" = worker atau `action = 'job'`. Nama data di kolom "Data yang diakses" diambil dari baris aslinya (paket, project, file, pengguna) atau dari `new_data`. Perubahan menampilkan paling banyak 6 kolom yang berbeda, tanpa `updated_at`. Perangkat dibaca kasar dari user agent ("Chrome, Windows").
- **Teks log sama di layar dan di Excel** (`packages/shared/src/log-format.ts`). Perpindahan ditulis "Internal ke Finance" dengan keterangan "…, 18 jam di Internal" seperti gambar 08; lamanya dari `v_segments`, seperti riwayat di detail paket.
- **Laporan** (PRD §8) per alur kerja (bawaannya alur aktif pertama), rentang tanggal bawaannya awal bulan sampai hari ini:
  - Waktu per pihak dan per tahap = bagian setiap rentang pegang (`v_segments`) yang jatuh di dalam rentang laporan, dihitung ulang dengan `working_seconds`. Waktu jeda tidak dihitung, rentang yang masih berjalan dihitung sampai sekarang. Rata-rata = total dibagi jumlah paket yang dipegang di rentang itu.
  - SLA dihitung per tahap yang **selesai** di dalam rentang dan punya target. Jeda lalu lanjut di tahap dan pemegang yang sama dihitung satu tahap, seperti board.
  - Janji meleset per pihak = janji yang tanggalnya di dalam rentang, berstatus meleset di `v_commitments`, tanpa follow up yang dibatalkan lewat koreksi.
  - Halamannya belum ada di mockup: tiga kotak ringkasan, tabel per pihak, dan tabel per tahap, dengan panel dan tabel yang sama dengan halaman Log. Menu "Laporan" di sidebar untuk `project.read`.
- **Ekspor Excel** (exceljs): mengikuti saringan yang aktif, paling banyak 50.000 baris (lebih dari itu ditolak dengan pesan untuk mempersempit saringan). Waktu ditulis sebagai jam lokal aplikasi, karena Excel tidak mengenal zona waktu. Durasi laporan ditulis sebagai angka hari kerja (2 desimal) supaya bisa dihitung, ditambah kolom teks seperti di layar. Ekspor dicatat sebagai `write`/`export` di transaksi yang sama dengan pembacaannya, dengan `detail` berisi saringan dan jumlah baris; permintaan ekspor tidak dicatat lagi sebagai read.
- **Tanpa login**: permintaan yang ditolak sebelum login ditulis "Tanpa login" di kolom Pengguna, bukan "Sistem".

### 2026-12-31, tahap 7
- **Tugas harian** di worker hanya pembersihan folder file (`job = files`). Pengingat tetap di dalam aplikasi lewat board (janji jatuh tempo, SLA), jadi tidak ada tugas pengingat. Tugas pertama berjalan saat worker mendapat kunci, lalu setiap 24 jam.
- **Backup lampiran** oleh container `maintenance`, bukan worker: menyalin file baru setiap menit ke `lampiran/` di folder backup (pola kunci `YYYY/MM/<32 hex>` saja), dan backup harian gagal kalau ada lampiran tercatat yang hilang atau berbeda di backup. Folder file dipasang read-only ke maintenance. Lampiran contoh di `ops/uji/contoh-board.sql` tidak punya file, jadi backup kedua di stack tampilan akan gagal; stack itu hanya menjalankan backup pertama, sebelum data contoh dimuat.
- **Sampah file**: file tanpa catatan dipindah ke `sampah/` setelah satu hari dan dihapus setelah `BACKUP_KEEP_DAYS` hari; file di sampah yang dirujuk lagi dikembalikan. Penyimpanan file sekarang menulis ke nama sementara (`*.sebagian`) lalu menautkannya, supaya file setengah jadi tidak pernah terlihat lengkap.
- **Salinan di luar server dengan restic**: satu alat untuk folder (NAS/NFS, disk lain) dan S3/MinIO, terenkripsi, hanya mengirim yang berubah, dan bisa diperiksa (`restic check`). Image `pelacak-backup:18` = `postgres:18` + restic dari paket Debian. Dikirim setiap jam dan setelah backup harian. Lokasi kosong = tidak dikirim, tanpa dianggap gagal. `offsite ambil` hanya mau menulis ke folder backup yang belum berisi file.
- **`terapkan` di server baru**: kalau folder data belum ada, tidak ada yang disisihkan. `restore-files` (root, karena menulis sebagai pemilik file aplikasi uid 1000) mengembalikan lampiran dari backup tanpa menimpa, lalu memeriksa sidik jari semua lampiran yang tercatat.
- **Di development** folder file ada di subfolder `files/` volume (`FILES_DIR=/data/files/files` untuk maintenance dan restore-files).
- **Uji server baru** (`ops/uji/server-baru.sh`) memakai volume Docker untuk folder backup dan lokasi luar server, bukan folder macOS. Di Docker Desktop, restic gagal membaca file lewat bind mount macOS (EIO pada pembacaan yang disela sinyal Go). Di server Linux, `BACKUP_PATH` tetap folder biasa. `offsite.sh` mematikan preemption async Go (`GODEBUG=asyncpreemptoff=1`) dan mengulang pengiriman yang tidak lengkap sampai 5 kali.
- **HTTPS** tetap di proxy kampus. Proxy aplikasi mengirim `Strict-Transport-Security` (1 tahun, tanpa `includeSubDomains`, karena domain kampus dipakai aplikasi lain). Web mengirim `Content-Security-Policy` (`'self'` saja, `style-src 'unsafe-inline'` untuk atribut `style` React). API menambah `Referrer-Policy` dan `X-Frame-Options`.
- **Dependensi**: `npm audit` melaporkan `unzipper` dan `uuid` lewat exceljs. Tidak diganti: `unzipper` hanya dipakai pembaca stream exceljs (aplikasi hanya menulis Excel) dan `uuid` hanya `v4()` tanpa buffer, sedangkan celahnya di v3/v5/v6 dengan buffer. Rincian di `docs/KEAMANAN.md`.
- **Uji keyboard** (`tests/e2e/keyboard.spec.ts`): login dan pindah halaman tanpa mouse, cincin fokus terlihat, follow up dari kartu dengan keyboard, konfirmasi "Isian belum disimpan" dengan keyboard, Escape menutup dan fokus kembali ke tombol kartu. Ditemukan dan diperbaiki: lembar yang memuat data dulu kehilangan fokus (jatuh ke `<body>`) saat isinya berganti; `Sheet` sekarang mengembalikannya ke elemen pertama di lembar. Setelah elemen terakhir di lembar, Tab memberi giliran ke kontrol browser lalu kembali ke lembar, seperti `<dialog>` bawaan; halaman di belakangnya tidak pernah mendapat fokus.
- **Skrip uji melepas jaringannya** (`ops/uji/_lepas.sh`): uji infrastruktur yang lulus menjalankan `docker compose down` tanpa `-v`, jadi container dan jaringan dihapus, volume dan folder uji tetap ada. Uji yang gagal membiarkan container untuk diperiksa dan mencetak perintah melepasnya. Stack tampilan selalu dilepas. Sebelumnya setiap uji meninggalkan jaringan, dan sekitar 30 jaringan menghabiskan rentang alamat Docker.
- **Server hanya butuh Docker dan git.** Ditemukan saat memasang stage di VM Debian bersih: `scripts/build-images.sh` dan `json_get` di `ops/lib.sh` memanggil `node` di host, jadi deploy pertama gagal di langkah build image. Sekarang info build dihitung dengan shell dan git, dan JSON dibaca dengan `node:26-slim` di container (seperti `cek-slot`). `ops/uji/bluegreen.sh` menjalankan deploy, rollback, status, dan build image dengan `node` palsu di PATH yang langsung gagal, supaya ketergantungan ini tidak muncul lagi.
- **`APP_ORIGIN` boleh `https://*.domain`**, supaya subdomain aplikasi bisa diganti tanpa mengubah `.env` (diminta untuk stage di belakang Cloudflare Tunnel, `https://*.kevinchr.com`). Cocok hanya untuk satu tingkat subdomain, hanya `https`, dan port yang sama. Domain induk, subdomain bertingkat, dan `https://*.com` ditolak. Uji singkat deploy memakai `https://cek-deploy.<domain>` sebagai Origin-nya. Situs di luar domain itu tetap ditolak, jadi perlindungan CSRF tetap ada, tetapi setiap subdomain di domain itu dipercaya: jangan pakai wildcard untuk domain yang subdomainnya dipegang pihak lain.
