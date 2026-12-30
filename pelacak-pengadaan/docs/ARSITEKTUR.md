# Arsitektur

## Stack
| Bagian | Pilihan |
|---|---|
| Bahasa | TypeScript `strict` di semua sisi, Node.js LTS terbaru, npm workspaces |
| API | NestJS |
| Web | React + Vite, React Router, TanStack Query |
| Validasi | Zod, skema dipakai bersama API dan web |
| Database | PostgreSQL 18, Kysely, driver `pg`. Tipe dibuat dari database dengan `kysely-codegen` |
| Uji | Vitest, Testcontainers dengan `postgres:18`, Playwright |
| Infrastruktur | Docker Compose |

Periksa versi stabil terbaru saat memasang, jangan menebak dari ingatan. Tambah dependensi lain hanya kalau benar-benar perlu.

## Struktur
```
apps/api        NestJS. Titik masuk: main.ts (API), worker.ts (tugas harian), cli.ts (buat admin)
apps/web        React
packages/shared Skema Zod dan tipe bersama
db/             Migrasi, uji skema, perawatan (sudah ada)
docs/
ops/            deploy.sh, rollback.sh, status.sh
compose.yaml      db, migrate, maintenance (sudah ada) + proxy
compose.app.yaml  web, api, worker untuk satu slot blue/green
compose.dev.yaml  development dengan hot reload
```
Hanya `proxy` yang membuka port ke luar. Susunan blue-green ada di `docs/OPERASI.md`.

## Database
`db/migrations` adalah sumber kebenaran. Jangan memakai fitur migrasi dari Kysely atau alat lain.

Semua akses lewat satu pola:
```ts
await withTx(ctx, async (trx) => { /* query */ });

// Isi withTx, sebelum callback:
await sql`SELECT set_config('app.user_id', ${ctx.userId ?? ''}, true),
                 set_config('app.request_id', ${ctx.requestId}, true)`.execute(trx);
```
Parameter ketiga `true` membuat nilainya hanya berlaku di transaksi itu, jadi tidak bocor lewat connection pool. Jangan mengekspor objek database yang bisa dipakai tanpa `withTx`.

`requestId` harus UUID. Kolom ini bukan ID tabel, jadi boleh versi 4.

### Aturan transaksi
- Satu tindakan pengguna = satu `withTx`. Kalau satu langkah gagal, semuanya batal dan database kembali seperti semula.
- Jangan memanggil layanan luar atau menunggu pengguna di dalam transaksi. Database memutus transaksi yang menganggur 60 detik.
- Jawaban "tersimpan" hanya dikirim **setelah** `COMMIT` berhasil. Setelah itu datanya tetap ada walaupun server mati.
- Kalau koneksi putus saat `COMMIT`, hasilnya tidak diketahui. Ulangi dengan `Idempotency-Key` yang sama, jangan menebak.
- Ulangi otomatis, paling banyak tiga kali, hanya untuk `40001` dan `40P01`.
- Mengubah data yang sudah ada: `UPDATE ... WHERE id = $1 AND updated_at = $2`. Kalau tidak ada baris yang berubah, jawab 409.

Hal yang dikerjakan database, jangan ditulis ulang di API:
- `created_*`, `updated_*`, `deleted_by`, `recorded_at`, `recorded_by`, `seq`, `prev_event_id`
- Salinan target SLA, `is_paused`, urutan waktu perpindahan
- Kelengkapan bukti dan janji, diperiksa saat `COMMIT`
- Log write

API tetap memvalidasi input supaya pesannya jelas di tiap isian. Database adalah penjaga terakhir.

### Menyimpan follow up
Urutan dalam satu transaksi:
1. `project_events` (`followup`), dengan `requisition_id` kalau membahas satu RF
2. `followups`
3. `commitments`, kalau dijanjikan
4. `attachments`
5. Kalau bola berpindah: `project_events` (`transition`) dengan `source_event_id` = ID langkah 1

### Pemetaan error
| SQLSTATE | HTTP | Keterangan |
|---|---|---|
| `23505` | 409 | Sudah ada. Terjemahkan nama constraint ke pesan yang jelas, mis. `purchase_orders_one_per_rf` |
| `23514` | 422 | Melanggar aturan. Pesan dari `RAISE EXCEPTION` buatan kita boleh ditampilkan |
| `23001` | 409 | Data tidak boleh dihapus atau diubah |
| `23503` | 422 | Rujukan tidak ditemukan |
| `42501` | 500 | Bug: API mencoba hal yang dilarang, atau `app.user_id` kosong |

Jangan mengirim pesan mentah dari constraint biasa ke pengguna.

## Log sistem
Interceptor global menulis satu baris untuk setiap request:
- `GET` yang berhasil: `log_class = 'read'`, `source = 'api'`, dengan `resource_type` dan `resource_id`
- Login berhasil dan gagal, akses ditolak, unduh, dan ekspor: `log_class = 'write'`, supaya tidak ikut kedaluwarsa
- `INSERT`, `UPDATE`, soft delete: sudah dicatat trigger, jangan digandakan

Log read ditulis sebelum respons dikirim. Kalau penulisannya gagal, request gagal. Pemeriksaan kesehatan tidak dicatat. Password, token, dan isi cookie tidak pernah dicatat, termasuk di log container.

## Autentikasi dan keamanan
- Password: argon2id. Token sesi acak 256 bit, disimpan di database sebagai hash SHA-256.
- Cookie `HttpOnly`, `Secure`, `SameSite=Lax`. Untuk request yang mengubah data, periksa header `Origin`.
- Pembatasan percobaan login per akun dan per IP. Pesan gagal sama untuk username salah dan password salah.
- Setiap endpoint menyebutkan izinnya. Endpoint tanpa deklarasi izin ditolak, dan ada uji yang memeriksanya.
- Menonaktifkan pengguna atau mengganti password mencabut semua sesinya.
- Percayai `X-Forwarded-For` hanya dari proxy sendiri.

## Lampiran
- Disimpan di volume Docker lewat antarmuka `Storage`, supaya bisa diganti ke S3. Kunci file acak, tidak memakai nama asli.
- Diunggah bersama isi form dalam satu request `multipart`. Ukuran diperiksa sambil menerima, SHA-256 dihitung server.
- Kalau transaksi gagal, file yang terlanjur tersimpan dihapus. Worker memindahkan file tanpa catatan yang lebih tua dari satu hari ke folder `sampah`, dan baru menghapusnya setelah `BACKUP_KEEP_DAYS` hari. Tanpa jeda ini, memulihkan database ke masa lalu bisa membuat file yang masih dibutuhkan terhapus.
- Diunduh lewat API dengan pemeriksaan izin, `X-Content-Type-Options: nosniff`, dan hanya gambar serta PDF yang boleh tampil langsung di browser.
- File tidak pernah berubah setelah disimpan, jadi backupnya cukup menyalin file baru. Salin ke folder backup setiap menit, supaya tidak tertinggal dari database. File yang isinya dihapus lewat `attachment.redact` juga dihapus dari backup.

## Endpoint utama
Semua di bawah `/api`.

| Endpoint | Izin |
|---|---|
| `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/password` | publik / login |
| `GET /config` (data master untuk form dan board) | login |
| `GET /board`, `GET /packages/:id`, `GET /packages/:id/events` | `project.read` |
| `POST /projects`, `PATCH /projects/:id`, `POST /projects/:id/packages` | `project.write` |
| `DELETE /projects/:id` (soft delete) | `project.delete` |
| `POST /packages/:id/followups` | `followup.write` |
| `POST /packages/:id/transitions`, `/close`, `/requisitions`, `/purchase-orders`, `/handovers`, `/vendors` | `project.write` |
| `POST /events/:id/corrections` | `event.correct_own` atau `event.correct_any` |
| `POST /commitments/:id/result` | `followup.write` |
| `GET /attachments/:id` | `project.read` |
| `POST /attachments/:id/redaction` | `attachment.redact` |
| `GET /logs/project`, `GET /reports/sla` | `project.read` |
| `GET /logs/system` | `log.system.read` |
| `GET /health/live`, `GET /health/ready` | publik |
| `GET /dev/info` | publik, hanya `APP_ENV=development` |
| `/admin/...` | `admin.manage` atau `user.manage` |

`POST` yang membuat kejadian menerima `Idempotency-Key`. Kunci yang sama tidak membuat entri kedua, juga kalau pengulangannya diterima slot lain. Ini butuh migrasi baru, dan tabelnya mengikuti aturan UUIDv7 serta readonly.

## Waktu
Simpan `timestamptz`, kirim ISO 8601. Tampilkan dalam zona `app.timezone` dengan format Indonesia, misalnya "23 Des 2026, 10.15". Tanggal tanpa jam dikirim sebagai `YYYY-MM-DD` dan tidak boleh lewat `new Date()`. Atur parser `pg` supaya kolom `date` tetap berupa string.

## Uji yang wajib
- `db/tests/uji_skema.sql` di PostgreSQL 18 asli.
- API terhadap database asli sebagai `app_api`, bukan mock.
- Pemindaian kode: tidak ada `DELETE FROM`, `deleteFrom(`, atau nama data master di `apps/`.
- Halaman `/dev` dan `/api/dev/info` menjawab 404 pada `stage` dan `production`, dan isinya tidak memuat rahasia pada `development`.
- Playwright: login, buat project, follow up dari kartu tertentu masuk ke paket yang benar, bola berpindah, koreksi, sampai BAST dan selesai.
