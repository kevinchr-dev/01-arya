# Pelacak Pengadaan

Web app internal satu departemen di kampus untuk melacak proses tender: spesifikasi, vendor, RF, PO/SPK, sampai BAST. Tujuan utamanya menjawab **pekerjaan sedang tertahan di siapa dan sudah berapa lama**, dengan bukti.

Tampilan dan pesan error memakai **Bahasa Indonesia**. Nama kode, tabel, dan kolom memakai bahasa Inggris.

## Baca sesuai kebutuhan
- `docs/KEPUTUSAN.md`: keputusan yang sudah dikunci. **Baca sebelum mengusulkan perubahan apa pun.**
- `docs/PRD.md`: perilaku setiap fitur dan kriteria selesainya
- `docs/ARSITEKTUR.md`: stack, struktur folder, API, transaksi, keamanan
- `docs/OPERASI.md`: mode `APP_ENV`, versi, halaman `/dev`, deploy blue-green, backup dan pemulihan
- `docs/DESAIN.md` dan `docs/mockup/*.png`: tampilan
- `docs/RENCANA.md`: tahap pengerjaan dan status
- `db/migrations/*.sql`: sumber kebenaran skema

## Istilah
- **Project**: satu kebutuhan. Berisi satu atau lebih **paket**.
- **Paket** (`packages`): unit yang dilacak. Kartu di board = paket. Satu paket bisa punya **beberapa RF**, dan setiap RF tepat satu PO/SPK.
- **Bola / pemegang** (`parties`): pihak yang sedang harus bekerja: Internal, Vendor, Finance.
- **RF**: Requisition Form ke finance. **BAST**: berita acara serah terima, akhir pelacakan.

## Aturan yang tidak boleh dilanggar
1. **Jangan menghapus permanen.** Tidak ada `DELETE` di kode aplikasi. Hapus = isi `deleted_at`. RF, PO, dan BAST dibatalkan lewat `cancelled_at` dan `cancel_reason`.
2. **Tabel log dan bukti hanya bisa ditambah**: `project_events`, `followups`, `commitments`, `commitment_results`, `attachments`, `attachment_redactions`, `deployments`, `system_logs`. Perbaikan = kejadian `correction` baru.
3. **Semua ID adalah UUIDv7.** Biarkan database membuatnya. Jangan pakai `crypto.randomUUID()` untuk ID tabel, karena itu versi 4 dan akan ditolak.
4. **Tidak ada nilai bisnis di kode.** Tahap, pihak, prioritas, SLA, kanal, alasan, hari libur, dan batas-batas dibaca dari database dan bisa diubah di admin panel. Kode membaca penanda (`is_internal`, `pauses_sla`, `level`), **bukan nama** seperti `'Finance'` atau `'P1'`.
5. **Durasi dan SLA dibaca dari view** `v_board`, `v_segments`, `v_party_time`, dalam **detik waktu kerja**. 1 hari kerja = 86.400 detik. Jangan menghitung waktu kerja di TypeScript, cukup memformatnya.
6. **Setiap transaksi** dimulai dengan mengisi `app.user_id` dan `app.request_id`. Lihat pola `withTx` di `docs/ARSITEKTUR.md`.
7. **Setiap read juga dicatat** ke `system_logs` oleh API. Write dicatat otomatis oleh trigger.
8. **Form follow up selalu terikat ke satu paket** dari kartu yang diklik. Jangan membuat pilihan paket di dalam form, dan jangan membuat tombol follow up global.
9. API login ke database sebagai `app_api`. Akun pemilik database hanya untuk migrasi dan perawatan.
10. **Jangan mengubah file migrasi yang sudah ada.** Buat file bernomor berikutnya, dan tambahkan ujinya di `db/tests/uji_skema.sql`.

11. **`APP_ENV` wajib** `development`, `stage`, atau `production`, dan dibaca saat berjalan, bukan saat build. `/dev` menjawab 404 di luar development.
12. **Migrasi harus aman untuk versi aplikasi sebelumnya**, karena blue dan green memakai satu database. Lihat `docs/OPERASI.md`.
13. **Semua perubahan data lewat `withTx`.** Satu tindakan pengguna = satu transaksi. Jangan melakukan hal yang tidak bisa dibatalkan, misalnya menghapus file, sebelum `COMMIT` berhasil.
14. **Jangan mematikan** `archive_mode`, `fsync`, `full_page_writes`, atau `synchronous_commit`, dan jangan menghapus isi folder backup.

Kalau sebuah aturan tampak menghalangi pekerjaan, berhenti dan tanyakan. Jangan mematikan trigger, melonggarkan hak akses database, atau menghapus uji.

## Cara bekerja
- Kerjakan satu tahap di `docs/RENCANA.md`, lalu berhenti dan laporkan. Jangan lanjut sendiri ke tahap berikutnya.
- Sebelum menyatakan selesai, jalankan seluruh uji dan tunjukkan hasilnya. Untuk UI, buka halamannya di browser dan bandingkan dengan mockup.
- Kalau ada yang belum teruji, katakan terus terang.
- Hal yang belum diatur di dokumen: pilih yang paling sederhana, lalu catat di `docs/KEPUTUSAN.md` bagian "Dipilih saat pengerjaan".
- Jangan menambah fitur di luar PRD.

## Perintah
Node 26 (`.nvmrc`). Jalankan dari folder `pelacak-pengadaan/`.
- **Menjalankan:** `npm run dev` (database, migrasi, backup, api, worker, web di http://localhost:5173, `/dev` untuk info). `npm run dev:logs`, `npm run dev:stop`. Admin pertama: `npm run cli -- buat-admin --username <u> --nama "<nama>"` (password lewat stdin).
- **Semua uji cepat:** `npm run ci` = `npm run lint` (ESLint + Prettier) + `npm run typecheck` + `npm run scan` (pemindai aturan, butuh database development yang menyala) + `npm test` (Vitest; uji API memakai Testcontainers PostgreSQL 18, termasuk `db/tests/uji_skema.sql`).
- **Uji browser:** `E2E_ADMIN_USER=.. E2E_ADMIN_PASSWORD=.. npm run test:e2e` terhadap `npm run dev` yang menyala. Screenshot ada di `test-results/screens/`.
- **Uji infrastruktur** (project compose terpisah, tidak menyentuh development): `sh ops/uji/folder-bersih.sh`, `pemulihan.sh`, `kill-db.sh`, `jadwal-backup.sh` (menunggu sekitar 2 menit), `app-env.sh <tag image>`, dan `tampilan-board.sh` (screenshot board, project baru, detail paket, follow up, admin, log, laporan, dan layar yang belum ada di mockup, berisi data contoh, di 1440, 1024, 390 px; `tampilan-board.sh tests/e2e` menjalankan semua uji browser di stack itu, termasuk `admin.spec.ts` yang mengubah data master dan karena itu tidak berjalan terhadap `npm run dev`).
- **Uji server baru:** `sh ops/uji/server-baru.sh` (sekitar 5 menit): server A membuat data dan lampiran lalu mengirim salinan ke luar server; server B kosong dipulihkan ke detik T dari salinan itu (`docs/PANDUAN.md` bagian C). Uji keyboard ada di `tests/e2e/keyboard.spec.ts`.
- **Backup lampiran dan luar server:** `docker compose run --rm restore-files` (kembalikan lampiran setelah `terapkan`), `docker compose run --rm offsite daftar|ambil`, `docker compose exec maintenance sh /db/backup/offsite.sh` (kirim sekarang).
- **Format:** `npm run format`.
- **Image produksi:** `npm run build:images` (isi folder sekarang) atau `sh scripts/build-images.sh <commit>`. Tag-nya `<versi>-<commit pendek>`, tidak pernah `latest`.
- **Stage/production:** `ops/deploy.sh <commit>`, `ops/rollback.sh`, `ops/status.sh` (lingkungan dari `ENV_FILE`, bawaannya `.env`). Uji lengkapnya `sh ops/uji/bluegreen.sh` (sekitar 5 menit).
- **Migrasi baru:** buat `db/migrations/NNNN_nama.sql` dengan nomor berikutnya, tambahkan ujinya di `db/tests/uji_skema.sql`, terapkan dengan `docker compose run --rm migrate`, lalu perbarui tipe dengan `npm run db:types` (hasilnya `apps/api/src/db/types.ts`, di-commit).
