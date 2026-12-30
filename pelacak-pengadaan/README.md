# Pelacak Pengadaan

Melacak proses pengadaan dari spesifikasi sampai BAST: sedang tertahan di siapa, dan sudah berapa lama.

Status: tahap 1 (fondasi). Login, kerangka tampilan, dan halaman `/dev` sudah ada. Board dan fitur lain menyusul sesuai `docs/RENCANA.md`.

- **Membangun dengan Claude Code:** mulai dari `PROMPT.md`
- **Aturan project:** `CLAUDE.md`
- **Spesifikasi, desain, rencana:** `docs/`
- **Lingkungan, deploy blue-green, backup, dan pemulihan:** `docs/OPERASI.md`

# Menjalankan dari nol (development)

Yang dibutuhkan: Docker (dengan Compose v2), Git, dan Node.js 26 (`nvm install` di folder ini, membaca `.nvmrc`).

```sh
cp .env.example .env
# Isi DB_OWNER_PASSWORD dan APP_DB_PASSWORD dengan password acak, misalnya hasil: openssl rand -hex 16
# APP_ENV sudah development. Ubah DB_PORT atau WEB_PORT kalau port itu sudah dipakai.
npm run dev
```

`npm run dev` menyalakan database, migrasi, backup, API, worker, dan web dengan hot reload. Pertama kali memakan waktu beberapa menit karena memasang dependensi di dalam container. Setelah selesai:

- Aplikasi: http://localhost:5173
- Info development (versi, database, worker, backup): http://localhost:5173/dev

Buat admin pertama. Password diketik tanpa tampil (atau dikirim lewat stdin), tidak lewat argumen:

```sh
npm run cli -- buat-admin --username dimas --nama "Dimas"
```

Lalu login dengan username dan password itu. Pengguna berikutnya dibuat dari menu Admin (tahap 5).

Perintah lain: `npm run dev:logs` (log), `npm run dev:stop` (berhenti, data tetap ada).

## Menguji

```sh
npm ci                     # sekali, di host
npm run ci                 # lint, typecheck, pemindai aturan, uji unit dan API (butuh Docker)
E2E_ADMIN_USER=dimas E2E_ADMIN_PASSWORD=... npm run test:e2e   # Playwright, terhadap npm run dev yang sedang jalan
```

Uji infrastruktur di `ops/uji/` berjalan di project compose terpisah, jadi database development tidak tersentuh. Lihat keterangan di awal setiap file.

Stage dan production (blue-green, `ops/deploy.sh`): lihat `docs/OPERASI.md` bagian 4, termasuk cara memasang pertama kali.

# Database

PostgreSQL 18. File di `db/migrations` adalah sumber kebenaran skema.

## Menjalankan

```sh
cp .env.example .env      # isi APP_ENV dan kedua password
docker compose up -d
docker compose logs migrate
```

Menguji aturan skema (datanya dibatalkan lagi di akhir). Jalankan di database kosong yang baru dimigrasi:

```sh
docker compose exec -T db sh -c 'psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SET ROLE app_rw" -f -' < db/tests/uji_skema.sql
```

## Aturan untuk kode aplikasi

1. Login ke database sebagai `app_api`, jangan sebagai pemilik.
2. Setiap transaksi dimulai dengan `SELECT set_config('app.user_id', $1, true), set_config('app.request_id', $2, true)`.
3. Hapus = `UPDATE ... SET deleted_at = now()`. Baca data dengan `WHERE deleted_at IS NULL`.
4. Log write dibuat otomatis oleh trigger. Log **read** harus ditulis API ke `system_logs` (`log_class = 'read'`).
5. Durasi dan SLA dibaca dari `v_board`, `v_segments`, dan `v_party_time` (dalam detik waktu kerja). Jangan dihitung ulang di aplikasi.
6. Follow up yang memindahkan bola = dua kejadian dalam satu transaksi. Isi `source_event_id` perpindahan dengan ID kejadian follow up supaya buktinya dipakai bersama.
7. Prioritas berubah di tengah tahap: catat perpindahan baru dengan tahap dan pihak yang sama. Target ikut berubah, hitungan hari tidak mengulang.

## Jenis tabel

| Jenis | Tabel | Perilaku |
|---|---|---|
| Soft delete | users, sessions, roles, role_permissions, user_roles, semua data master, projects, packages, vendors, contacts, package_vendors | Hapus permanen ditolak |
| Dibatalkan | requisitions, purchase_orders, handovers | Isi `cancelled_at` dan alasannya |
| Readonly | project_events, followups, commitments, commitment_results, attachments, attachment_redactions, deployments, system_logs, permissions | Hanya bisa ditambah. Salah input diperbaiki dengan kejadian `correction` |

`schema_migrations` adalah tabel teknis, satu-satunya yang tidak memakai UUID.

## Batasnya

Pemilik database (superuser) tetap bisa mematikan trigger. Simpan passwordnya terpisah, dan salin folder backup ke server lain. Cara memulihkan database ke detik tertentu ada di `docs/OPERASI.md` bagian 5.
