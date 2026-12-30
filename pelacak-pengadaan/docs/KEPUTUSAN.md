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
