# Rencana pengerjaan

Kerjakan berurutan. Setelah tiap tahap: jalankan semua uji, perbarui status di sini, laporkan, lalu **berhenti**.

Selesai berarti kriterianya terbukti lewat uji atau dilihat langsung, bukan sekadar kodenya sudah ditulis.

| Tahap | Status |
|---|---|
| 0. Skema database | Selesai. Diuji di PostgreSQL 18 lewat Docker (`db/migrate.sh` asli dan `uji_skema.sql`) |
| 1. Fondasi | Selesai 2026-12-30. CI GitHub belum pernah berjalan (repo belum punya remote) |
| 2. Blue-green | Selesai 2026-12-30. Diuji di komputer pengembang, belum di server sungguhan |
| 3. Project dan board | Selesai 2026-12-30, menunggu persetujuan pemilik. Tambah paket baru ada di API; tombolnya ikut halaman detail di tahap 4 |
| 4. Follow up dan detail | Selesai 2026-12-31, menunggu persetujuan pemilik. Layar yang belum ada di mockup perlu dilihat pemilik dulu (DESAIN.md) |
| 5. Admin | Selesai 2026-12-31, menunggu persetujuan pemilik. Vendor dan kontak serta Role dan izin belum ada di mockup dan perlu dilihat pemilik dulu (DESAIN.md) |
| 6. Log, laporan, ekspor | Selesai 2026-12-31, menunggu persetujuan pemilik. Halaman Laporan belum ada di mockup dan perlu dilihat pemilik dulu (DESAIN.md) |
| 7. Siap dipakai | Sebagian: menunggu lokasi salinan di luar server |

## 1. Fondasi
- Buktikan bagian yang sudah ada: `docker compose up` dari nol, migrasi, uji skema, dan pemulihan. Perintah di `docs/OPERASI.md` bagian 5 belum pernah dijalankan lewat Docker.
- Struktur monorepo, lint, format, tipe database, `withTx`, pemetaan error, interceptor log, pemeriksaan izin.
- Login, logout, ganti password, `cli` untuk membuat admin pertama.
- Kerangka web: token, komponen dasar, sidebar, halaman login.
- `APP_ENV`, penyematan versi saat build, `/dev`, pemeriksaan kesehatan, `compose.dev.yaml`. CI menjalankan semua uji.

**Selesai jika**
- [x] Dari folder bersih, mengikuti README sampai bisa login. `ops/uji/folder-bersih.sh`
- [x] Lewat Docker: backup berhasil, `periksa` dan `buka` menampilkan keadaan sebelum data sengaja dirusak, `terapkan` mengembalikannya, dan backup berikutnya tetap berhasil. `ops/uji/pemulihan.sh`
- [x] Database dimatikan paksa (`docker kill`) di tengah transaksi: yang sudah tersimpan tetap ada, yang belum selesai tidak ada. `ops/uji/kill-db.sh`
- [x] Backup pukul 03.00 memakai zona WIB, dan kegagalannya tercatat. `ops/uji/jadwal-backup.sh`
- [x] `APP_ENV` kosong atau salah membuat aplikasi berhenti dengan pesan jelas. `apps/api/test/config.test.ts`, `ops/uji/app-env.sh`
- [x] `/dev` sama dengan gambar `19` di development, dan 404 di stage serta production. `tests/e2e/dev.spec.ts`, `apps/api/test/dev.test.ts`, `apps/web/server/serve.test.mjs`
- [x] `GET` berhasil, login gagal, dan akses ditolak masing-masing menghasilkan satu baris di `system_logs`. `apps/api/test/logging.test.ts`
- [x] Uji membuktikan endpoint tanpa deklarasi izin ditolak. `apps/api/test/access.test.ts`
- [x] Uji membuktikan `app.user_id` tidak bocor antar request yang memakai koneksi yang sama. `apps/api/test/tx.test.ts`

## 2. Blue-green
Dikerjakan selagi aplikasinya masih kecil, supaya setiap tahap berikutnya sudah melewati jalur deploy yang sama. Ikuti `docs/OPERASI.md`.

**Selesai jika**
- [x] Deploy dari blue ke green selagi ada request terus-menerus, **tanpa satu pun request gagal**, termasuk request lambat (20 detik) yang sedang berjalan. `ops/uji/bluegreen.sh`
- [x] Versi yang sengaja dirusak berhenti sebelum proxy dipindah, dan pengguna tetap di versi lama. `ops/uji/bluegreen.sh`
- [x] Rollback mengembalikan versi lama, dan pengguna tidak perlu login ulang. `ops/uji/bluegreen.sh`
- [x] Dua `deploy.sh` bersamaan: yang kedua ditolak. `ops/uji/bluegreen.sh`
- [x] Hanya satu worker yang bekerja, sebelum, selama, dan sesudah deploy. `ops/uji/bluegreen.sh`
- [x] `status.sh` dan tabel `deployments` sesuai dengan yang terjadi. `ops/uji/bluegreen.sh`

## 3. Project dan board
- `GET /config`, board kedua tampilan, panduan prioritas, form project baru, tambah paket.

**Selesai jika**
- [x] Urutan kartu terbukti dengan data: P2 terlewat, P1 aman, P3 aman, lalu yang dijeda. `apps/api/test/board.test.ts`
- [x] Mengubah nama tahap dan warna pihak di database mengubah board tanpa perubahan kode. `apps/api/test/board.test.ts`, termasuk menambah prioritas
- [x] Project P1 tanpa alasan ditolak di form dan di API. `tests/e2e/board.spec.ts`, `apps/api/test/projects.test.ts`
- [x] Sama dengan gambar `01`, `02`, `03`, `17`. `ops/uji/tampilan-board.sh`, juga `18` di 390 px

## 4. Follow up dan detail
- Form follow up, lampiran, detail paket, pindah tahap, tunda, lanjutkan, RF, PO/SPK, BAST, selesai, batal, janji, vendor paket, koreksi, hapus isi bukti.

**Selesai jika**
- [x] Playwright: klik Follow up di dua kartu berbeda, masing-masing tersimpan di paket yang benar. `tests/e2e/paket.spec.ts`
- [x] Gagal di tengah penyimpanan tidak meninggalkan entri maupun file. `apps/api/test/packages.test.ts`
- [x] Klik Simpan dua kali hanya membuat satu entri. Tiga klik dalam satu tick di `tests/e2e/paket.spec.ts`, dua request bersamaan dengan kunci yang sama di `apps/api/test/packages.test.ts`
- [x] Unggahan 20 MB yang sedang berjalan tetap berhasil saat deploy blue-green. `ops/uji/bluegreen.sh`: dikirim 45 detik, proxy pindah di tengahnya, file diunduh lagi lewat green dengan SHA-256 sama
- [x] Contoh di `db/tests/uji_skema.sql` tampil sama dengan gambar `05`: 3 hari, 6 hari, 2 hari 5 jam, 8 hari, 18 jam. `apps/api/test/durations.test.ts`
- [x] Kejadian Jumat 17.00 menampilkan genap 1 hari pada Senin 17.00. `apps/api/test/durations.test.ts`
- [x] Paket dengan dua RF: PO untuk salah satunya tidak membuat paket bisa ditutup, dan follow up tanpa memilih RF ditolak. `apps/api/test/packages.test.ts`, form di `tests/e2e/paket.spec.ts`
- [x] Satu paket dijalankan dari spesifikasi sampai BAST lewat UI. `tests/e2e/paket.spec.ts`
- [x] Sama dengan gambar `04` sampai `07`. `ops/uji/tampilan-board.sh` di 1440, 1024, 390 px. Perbedaan yang disengaja tercatat di KEPUTUSAN.md tahap 4

## 5. Admin
- Semua menu admin, termasuk vendor, kontak, role, dan izin.

**Selesai jika**
- [x] Menambah prioritas P5, tahap baru, dan kanal baru lewat UI, lalu memakainya sampai tersimpan, tanpa menyentuh kode. `tests/e2e/admin.spec.ts` (project dengan prioritas level 5, pindah ke tahap baru, follow up lewat kanal baru), API di `apps/api/test/admin.test.ts`. Kode prioritas uji dibuat acak, bukan "P5", supaya tidak tertinggal sebagai nama data master
- [x] Mengubah target SLA tidak mengubah hitungan tahap yang sedang berjalan. `apps/api/test/admin.test.ts`: target 4 tetap 4 setelah diubah ke 9; tahap berikutnya memakai 9
- [x] Admin terakhir tidak bisa dinonaktifkan. Diri sendiri tidak bisa dinonaktifkan; role admin terakhir tidak bisa diganti dan izin `user.manage` tidak bisa dicabut dari role-nya; dengan dua admin, satu boleh turun. API dan `tests/e2e/admin.spec.ts`
- [x] Sama dengan gambar `10` sampai `16`. `ops/uji/tampilan-board.sh` di 1440, 1024, 390 px. Perbedaan yang disengaja tercatat di KEPUTUSAN.md tahap 5

## 6. Log, laporan, ekspor
**Selesai jika**
- [x] Mencari nomor PO menemukan seluruh riwayat paketnya, termasuk sebelum PO terbit. `apps/api/test/logs.test.ts` (follow up dan kejadian "dibuat" ikut ketemu), cari dan saring lewat UI di `tests/e2e/log.spec.ts`
- [x] Angka laporan cocok dengan hitungan manual untuk tiga paket contoh. `apps/api/test/report.test.ts`: tiga paket di alur kerja sendiri dengan waktu pasti di November 2026 (termasuk jeda, tahap yang masih berjalan, janji meleset, dan rentang yang memotong sebagian), hitungannya ditulis di komentar uji
- [x] Dengan 50.000 kejadian, pencarian log selesai di bawah 1 detik. `apps/api/test/log-load.test.ts` di database sendiri (`pengadaan_beban`): paket dengan follow up, lampiran, RF, vendor, PO, ditambah catatan sampai 50.000. Lewat HTTP, terlama sekitar 660 ms (kata yang tidak ada di mana pun). Tidak perlu indeks baru: `search_text` disusun di view, jadi indeks tidak bisa dipakai; yang dipercepat adalah kuerinya (lihat KEPUTUSAN.md tahap 6)
- [x] Ekspor Excel terbuka benar dan ekspornya tercatat. File dibuka ulang dengan exceljs di `logs.test.ts` dan `report.test.ts` (judul kolom, jumlah baris, tanggal sebagai tanggal Excel, angka hari kerja), lalu `system_logs` diperiksa: satu baris `write`/`export` dengan saringan dan jumlah barisnya. Unduhan dari browser dan barisnya di log sistem di `tests/e2e/log.spec.ts`

## 7. Siap dipakai
- Tugas harian, backup lampiran, salinan backup di luar server, HTTPS, panduan pemasangan dan pemulihan, uji tiga lebar layar, uji keyboard, pemeriksaan keamanan.

**Selesai jika**
- [x] Server baru bisa dipulihkan ke detik tertentu hanya dari folder backup dengan mengikuti panduan, termasuk lampirannya. `docs/PANDUAN.md` bagian C, `ops/uji/server-baru.sh` (lewat salinan di luar server, restic ke folder lokal), `ops/uji/pemulihan.sh`
- [ ] Peninjauan `docs/KEPUTUSAN.md` bersama pemilik: semua yang "sementara" sudah diputuskan. Delapan butir dikunci apa adanya (2026-12-31); tersisa lokasi salinan di luar server
