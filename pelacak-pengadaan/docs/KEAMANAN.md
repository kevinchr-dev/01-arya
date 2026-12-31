# Pemeriksaan keamanan (tahap 7, 2026-12-31)

Hasil pemeriksaan sebelum dipakai. Setiap butir menyebut buktinya. "Diperbaiki" = diubah di tahap ini.

## Login dan sesi
| Butir | Keadaan | Bukti |
|---|---|---|
| Password disimpan | Argon2id (`@node-rs/argon2`), tidak pernah ditulis ke log | `apps/api/src/auth/password.ts` |
| Token sesi | 256 bit acak; yang disimpan hanya SHA-256-nya | `apps/api/src/auth/sessions.ts` |
| Cookie | `HttpOnly`, `SameSite=Lax`, `Secure` di stage dan production | `auth.test.ts` "berhasil: cookie HttpOnly, SameSite=Lax" |
| Tebak password | Dibatasi per akun dan per IP (angka di admin panel), pesan gagal sama untuk username dan password salah | `auth.test.ts` |
| Sesi lama | Kedaluwarsa, dicabut saat logout, ganti password, atau pengguna dinonaktifkan | `auth.test.ts` |
| CSRF | Permintaan yang mengubah data harus ber-`Origin` `APP_ORIGIN` (alamat persis, atau satu tingkat subdomain untuk `https://*.domain`), ditambah `SameSite=Lax` | `auth.test.ts` "POST tanpa Origin aplikasi ditolak" |

## Hak akses
| Butir | Keadaan | Bukti |
|---|---|---|
| Endpoint tanpa deklarasi izin | Ditolak, walaupun pengguna punya semua izin. Setiap rute diperiksa punya deklarasi | `access.test.ts` |
| Database | API login sebagai `app_api`: tanpa `DELETE`, tanpa `UPDATE` di tabel log, tanpa DDL | `db/migrations/0006_hak_akses_database.sql`, `db/tests/uji_skema.sql` |
| `/dev` | 404 identik dengan alamat acak di stage dan production | `dev.test.ts`, `serve.test.mjs` |
| Log | Setiap read, write, login, dan penolakan tercatat dengan pengguna, IP, dan request id | `logging.test.ts` |

## Masukan dan keluaran
| Butir | Keadaan | Bukti |
|---|---|---|
| SQL injection | Semua kueri berparameter (Kysely `sql` template). Nama kolom dinamis di admin hanya dari daftar tetap di kode (`spec.columns`) | pemeriksaan kode `apps/api/src/manage/rows.ts` |
| XSS | React meng-escape semua teks; tidak ada `dangerouslySetInnerHTML`, `innerHTML`, atau `eval` | pemeriksaan kode |
| Content-Security-Policy | **Diperbaiki.** Web mengirim CSP `'self'` saja, tanpa script inline dan tanpa eval. Zod dijalankan tanpa JIT supaya tidak mencoba `Function('')` | `serve.test.mjs`; build produksi dibuka di Chromium tanpa satu pun pelanggaran CSP (halaman login) |
| Dibingkai situs lain | `X-Frame-Options: DENY` dan `frame-ancestors 'none'` di web, `SAMEORIGIN` di API (**diperbaiki**) | `serve.test.mjs` |
| Unggahan | Jenis dikenali dari isi file, bukan ekstensi; ukuran diperiksa sambil menerima; nama file asli tidak dipakai di disk | `packages.test.ts` "file diperiksa dari isinya" |
| Unduhan | Lewat API dengan izin, `nosniff`, CSP `sandbox`, hanya gambar dan PDF yang tampil langsung | `packages.test.ts` "unduh: nosniff, gambar inline" |
| Path traversal | Kunci file dibuat server (`YYYY/MM/<hex>`); server web menolak `..` | `serve.test.mjs` "tidak bisa keluar dari folder build" |
| Pesan error | Tanpa stack trace dan tanpa nama tabel; constraint diterjemahkan | `db-errors.test.ts` |

## Jaringan dan server
| Butir | Keadaan |
|---|---|
| HTTPS | Dipegang proxy kampus. Proxy aplikasi mengirim `Strict-Transport-Security` (**diperbaiki**). Lihat `docs/PANDUAN.md` bagian D |
| IP pengguna | `TRUST_PROXY=2` (jumlah hop), jadi `X-Forwarded-For` buatan pengguna tidak dipercaya |
| Port | Hanya proxy aplikasi yang dibuka (`PROXY_BIND`). Database hanya di `127.0.0.1` |
| Rahasia | `.env` tidak masuk git; password dibaca dari stdin oleh CLI, tidak dari argumen |
| Backup | Folder backup berisi seluruh data: batasi aksesnya. Salinan di luar server terenkripsi (restic, `OFFSITE_PASSWORD`) |

## Dependensi (`npm audit`, 2026-12-31)
| Paket | Tingkat | Keputusan |
|---|---|---|
| `unzipper` ≤ 0.12.4 (lewat `exceljs`) | tinggi | **Diterima.** Celahnya di ekstraksi zip. `exceljs` hanya memakai `unzipper` di pembaca stream (`stream/xlsx/workbook-reader`), sedangkan aplikasi hanya menulis Excel. Perbaikan resmi = turun ke `exceljs` 1.7 (2019), lebih berisiko |
| `uuid` < 11.1.1 (lewat `exceljs`) | sedang | **Diterima.** Celahnya di v3/v5/v6 dengan buffer; `exceljs` hanya memanggil `v4()` |
| `minimatch` (lewat alat build) | sedang | Hanya di development (ESLint, swc), tidak ada di image produksi |

Diperiksa ulang setiap kali `exceljs` merilis versi baru.

## Belum diperiksa
- Uji penetrasi oleh pihak lain.
- CSP di halaman setelah login hanya diperiksa lewat pemeriksaan isi build (tanpa script inline, eval, atau alamat luar). Halaman login diperiksa langsung di Chromium. Halaman setelah login belum dibuka dengan CSP aktif.
- Konfigurasi proxy kampus (sertifikat, pengalihan HTTP ke HTTPS): di luar server ini.
