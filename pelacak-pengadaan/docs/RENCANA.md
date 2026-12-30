# Rencana pengerjaan

Kerjakan berurutan. Setelah tiap tahap: jalankan semua uji, perbarui status di sini, laporkan, lalu **berhenti**.

Selesai berarti kriterianya terbukti lewat uji atau dilihat langsung, bukan sekadar kodenya sudah ditulis.

| Tahap | Status |
|---|---|
| 0. Skema database | Selesai diuji di PostgreSQL 18. **Belum pernah dijalankan lewat Docker** |
| 1. Fondasi | Belum |
| 2. Blue-green | Belum |
| 3. Project dan board | Belum |
| 4. Follow up dan detail | Belum |
| 5. Admin | Belum |
| 6. Log, laporan, ekspor | Belum |
| 7. Siap dipakai | Belum |

## 1. Fondasi
- Buktikan bagian yang sudah ada: `docker compose up` dari nol, migrasi, uji skema, dan pemulihan. Perintah di `docs/OPERASI.md` bagian 5 belum pernah dijalankan lewat Docker.
- Struktur monorepo, lint, format, tipe database, `withTx`, pemetaan error, interceptor log, pemeriksaan izin.
- Login, logout, ganti password, `cli` untuk membuat admin pertama.
- Kerangka web: token, komponen dasar, sidebar, halaman login.
- `APP_ENV`, penyematan versi saat build, `/dev`, pemeriksaan kesehatan, `compose.dev.yaml`. CI menjalankan semua uji.

**Selesai jika**
- [ ] Dari folder bersih, mengikuti README sampai bisa login
- [ ] Lewat Docker: backup berhasil, `periksa` dan `buka` menampilkan keadaan sebelum data sengaja dirusak, `terapkan` mengembalikannya, dan backup berikutnya tetap berhasil
- [ ] Database dimatikan paksa (`docker kill`) di tengah transaksi: yang sudah tersimpan tetap ada, yang belum selesai tidak ada
- [ ] Backup pukul 03.00 memakai zona WIB, dan kegagalannya tercatat
- [ ] `APP_ENV` kosong atau salah membuat aplikasi berhenti dengan pesan jelas
- [ ] `/dev` sama dengan gambar `19` di development, dan 404 di stage serta production
- [ ] `GET` berhasil, login gagal, dan akses ditolak masing-masing menghasilkan satu baris di `system_logs`
- [ ] Uji membuktikan endpoint tanpa deklarasi izin ditolak
- [ ] Uji membuktikan `app.user_id` tidak bocor antar request yang memakai koneksi yang sama

## 2. Blue-green
Dikerjakan selagi aplikasinya masih kecil, supaya setiap tahap berikutnya sudah melewati jalur deploy yang sama. Ikuti `docs/OPERASI.md`.

**Selesai jika**
- [ ] Deploy dari blue ke green selagi ada request terus-menerus, **tanpa satu pun request gagal**, termasuk request lambat (20 detik) yang sedang berjalan
- [ ] Versi yang sengaja dirusak berhenti sebelum proxy dipindah, dan pengguna tetap di versi lama
- [ ] Rollback mengembalikan versi lama, dan pengguna tidak perlu login ulang
- [ ] Dua `deploy.sh` bersamaan: yang kedua ditolak
- [ ] Hanya satu worker yang bekerja, sebelum, selama, dan sesudah deploy
- [ ] `status.sh` dan tabel `deployments` sesuai dengan yang terjadi

## 3. Project dan board
- `GET /config`, board kedua tampilan, panduan prioritas, form project baru, tambah paket.

**Selesai jika**
- [ ] Urutan kartu terbukti dengan data: P2 terlewat, P1 aman, P3 aman, lalu yang dijeda
- [ ] Mengubah nama tahap dan warna pihak di database mengubah board tanpa perubahan kode
- [ ] Project P1 tanpa alasan ditolak di form dan di API
- [ ] Sama dengan gambar `01`, `02`, `03`, `17`

## 4. Follow up dan detail
- Form follow up, lampiran, detail paket, pindah tahap, tunda, lanjutkan, RF, PO/SPK, BAST, selesai, batal, janji, vendor paket, koreksi, hapus isi bukti.

**Selesai jika**
- [ ] Playwright: klik Follow up di dua kartu berbeda, masing-masing tersimpan di paket yang benar
- [ ] Gagal di tengah penyimpanan tidak meninggalkan entri maupun file
- [ ] Klik Simpan dua kali hanya membuat satu entri
- [ ] Unggahan 20 MB yang sedang berjalan tetap berhasil saat deploy blue-green
- [ ] Contoh di `db/tests/uji_skema.sql` tampil sama dengan gambar `05`: 3 hari, 6 hari, 2 hari 5 jam, 8 hari, 18 jam
- [ ] Kejadian Jumat 17.00 menampilkan genap 1 hari pada Senin 17.00
- [ ] Paket dengan dua RF: PO untuk salah satunya tidak membuat paket bisa ditutup, dan follow up tanpa memilih RF ditolak
- [ ] Satu paket dijalankan dari spesifikasi sampai BAST lewat UI
- [ ] Sama dengan gambar `04` sampai `07`

## 5. Admin
- Semua menu admin, termasuk vendor, kontak, role, dan izin.

**Selesai jika**
- [ ] Menambah prioritas P5, tahap baru, dan kanal baru lewat UI, lalu memakainya sampai tersimpan, tanpa menyentuh kode
- [ ] Mengubah target SLA tidak mengubah hitungan tahap yang sedang berjalan
- [ ] Admin terakhir tidak bisa dinonaktifkan
- [ ] Sama dengan gambar `10` sampai `16`

## 6. Log, laporan, ekspor
**Selesai jika**
- [ ] Mencari nomor PO menemukan seluruh riwayat paketnya, termasuk sebelum PO terbit
- [ ] Angka laporan cocok dengan hitungan manual untuk tiga paket contoh
- [ ] Dengan 50.000 kejadian, pencarian log selesai di bawah 1 detik. Kalau tidak, tambahkan indeks lewat migrasi baru
- [ ] Ekspor Excel terbuka benar dan ekspornya tercatat

## 7. Siap dipakai
- Tugas harian, backup lampiran, salinan backup di luar server, HTTPS, panduan pemasangan dan pemulihan, uji tiga lebar layar, uji keyboard, pemeriksaan keamanan.

**Selesai jika**
- [ ] Server baru bisa dipulihkan ke detik tertentu hanya dari folder backup dengan mengikuti panduan, termasuk lampirannya
- [ ] Peninjauan `docs/KEPUTUSAN.md` bersama pemilik: semua yang "sementara" sudah diputuskan
