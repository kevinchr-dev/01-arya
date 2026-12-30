# Prompt untuk Claude Code

## Persiapan
1. Buka folder ini di terminal, lalu jalankan `git init && git add -A && git commit -m "Skema dan dokumen awal"`. Dengan begitu setiap perubahan bisa diperiksa dan dibatalkan.
2. Pastikan Docker menyala.
3. Jalankan `claude`. File `CLAUDE.md` terbaca otomatis.
4. Mulai setiap tahap di sesi baru (`/clear`), dan gunakan mode plan supaya rencananya Anda setujui dulu.

## Prompt pertama
Salin semuanya.

```
Kita akan membangun Pelacak Pengadaan. Skema database, spesifikasi, dan desainnya sudah ada di repo ini.

Baca dulu, berurutan: docs/KEPUTUSAN.md, docs/PRD.md, docs/ARSITEKTUR.md, docs/OPERASI.md, docs/DESAIN.md, docs/RENCANA.md, semua file di db/migrations, dan db/tests/uji_skema.sql. Lihat juga gambar 01, 04, 05, 06, dan 19 di docs/mockup.

Setelah itu, jangan menulis kode dulu. Berikan:
1. Ringkasan pemahamanmu tentang tujuan aplikasi dan alur satu paket dari awal sampai BAST, maksimal 15 baris.
2. Pertentangan atau celah yang kamu temukan di antara dokumen, skema, dan mockup. Sebutkan file dan bagiannya.
3. Pertanyaan yang jawabannya benar-benar mengubah pekerjaan tahap 1. Untuk hal lain, pilih yang paling sederhana dan sebutkan pilihanmu.
4. Rencana tahap 1 dari docs/RENCANA.md: file yang dibuat, urutannya, dan cara membuktikan setiap kriteria selesainya.

Tunggu persetujuanku sebelum mulai.
```

## Prompt untuk setiap tahap berikutnya
Ganti angka tahapnya.

```
Kerjakan tahap 2 di docs/RENCANA.md.

Mulai dengan membaca CLAUDE.md, docs/KEPUTUSAN.md, bagian PRD dan DESAIN yang terkait, serta kode yang sudah ada. Berikan rencananya dan tunggu persetujuanku.

Setelah disetujui, kerjakan sampai semua kriteria "Selesai jika" terbukti. Tulis ujinya bersama kodenya. Untuk layar, buka di browser, ambil screenshot pada lebar 1440 dan 390, lalu bandingkan dengan gambar di docs/mockup dan perbaiki perbedaannya.

Di akhir, laporkan: hasil tiap kriteria beserta buktinya, apa yang belum teruji, dan keputusan yang kamu tambahkan ke docs/KEPUTUSAN.md. Lalu berhenti, jangan lanjut ke tahap berikutnya.
```

## Prompt pemeriksaan
Jalankan di **sesi baru** setelah tiap tahap, supaya pemeriksanya tidak menilai pekerjaannya sendiri.

```
Periksa hasil tahap 2 sebagai peninjau yang belum pernah melihat kodenya. Jangan mengubah apa pun.

Bandingkan perubahan sejak commit terakhir sebelum tahap ini dengan CLAUDE.md, docs/PRD.md, dan kriteria tahap 2. Jalankan semua uji sendiri. Cari khususnya:
- hapus permanen, atau upaya mengubah tabel readonly
- nama tahap, pihak, prioritas, atau angka bisnis yang tertulis di kode
- query di luar withTx, endpoint tanpa izin, request yang tidak masuk log sistem
- uji yang dilemahkan, dilewati, atau hanya memeriksa mock
- follow up yang bisa masuk ke paket yang salah
- perubahan data di luar transaksi, atau file yang dihapus sebelum COMMIT
- migrasi yang merusak versi aplikasi sebelumnya, atau rahasia yang terlihat di /dev

Urutkan temuan dari yang paling parah, dengan file, baris, dan cara mengulanginya. Kalau sebuah bagian bersih, katakan begitu.
```

## Kalau hasilnya melenceng
- **Melanggar aturan:** "Ini melanggar aturan nomor X di CLAUDE.md. Perbaiki, lalu cari tempat lain dengan masalah yang sama."
- **Tampilan berbeda:** tempelkan screenshot, lalu tulis "Bandingkan dengan docs/mockup/01-board-pemegang.png dan perbaiki perbedaannya."
- **Anda berubah pikiran:** minta Claude mengubah `docs/KEPUTUSAN.md` dan `docs/PRD.md` dulu, baru kodenya. Sesi berikutnya membaca dokumen, bukan percakapan lama.
