# Pelacak Pengadaan

Melacak proses pengadaan dari spesifikasi sampai BAST: sedang tertahan di siapa, dan sudah berapa lama.

Saat ini repo berisi skema database, spesifikasi, dan desain. Aplikasinya belum dibuat.

- **Membangun dengan Claude Code:** mulai dari `PROMPT.md`
- **Aturan project:** `CLAUDE.md`
- **Spesifikasi, desain, rencana:** `docs/`
- **Lingkungan, deploy blue-green, backup, dan pemulihan:** `docs/OPERASI.md`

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
