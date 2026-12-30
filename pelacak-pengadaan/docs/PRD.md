# Spesifikasi produk

Angka dan nama di mockup hanya contoh. Yang mengikat adalah perilaku di dokumen ini.

## Pengguna
| Role bawaan | Bisa |
|---|---|
| Admin | Semuanya |
| Staf | Melihat dan membuat project, mencatat follow up, mengoreksi entrinya sendiri |
| Viewer | Melihat project dan log project |

Kode memeriksa **izin** (`permissions.code`), bukan nama role. Pembagian izin diatur di admin panel.

## 1. Board (`01`, `02`, `03`)
- Satu kartu per paket yang belum selesai atau batal. Isi: nama project, nama paket dan dokumen (satu RF: nomor PO kalau ada, kalau tidak nomor RF; lebih dari satu: "2 RF"; belum ada: "belum ada RF"), kode prioritas, tahap, batang SLA, sisa atau lewat berapa hari, tombol **Follow up**.
- Dua pengelompokan: **Pemegang** (bawaan) dan **Tahap**. Kolom dibuat dari data, bukan ditulis tetap. Paket yang dijeda masuk kolom "Menunggu" pada tampilan Pemegang.
- Kalau ada beberapa alur kerja aktif, tampilan Tahap punya pilihan alur kerja.
- Urutan dalam kolom: `sla_rank, priority_level, remaining_seconds`.
- **Perlu di-follow up hari ini**: paket aktif yang `next_followup_on` sudah tiba atau lewat, atau tidak ada kejadian baru selama `followup.stale_days` hari kerja. Yang kedua diberi tanda "perlu dikonfirmasi".
- **Panduan prioritas** membuka panel berisi arti setiap prioritas dari database.
- Paket selesai dan batal dapat dilihat lewat saringan status.

Selesai jika: mengubah nama tahap, warna pihak, atau menambah prioritas di admin langsung terlihat di board tanpa mengubah kode.

## 2. Project baru (`17`)
- Wajib: nama, prioritas, PIC, jenis paket pertama, alur kerja. Opsional: kebutuhan, due date, estimasi nilai.
- Prioritas **tidak terisi otomatis**. Pertanyaan penentu tampil di bawah tiap pilihan; tabel contoh bisa disembunyikan. Prioritas dengan `requires_reason` meminta alasan.
- Setelah prioritas dipilih, tampilkan target SLA tahap yang relevan.
- Menyimpan membuat, dalam satu transaksi: project, paket, kejadian `created`, dan `transition` pertama ke tahap awal dengan pemegang bawaan tahap itu. Tanggal mulai bisa dimundurkan.

## 3. Detail paket (`05`)
- Kepala: nama project, paket, dokumen. Tombol Tunda atau Lanjutkan, Pindah tahap, Follow up.
- Ringkasan: bola di siapa, waktu terpakai dari target, batas waktu (`due_at`), pita waktu per segmen, total per pihak (waktu aktif, jumlah follow up, janji meleset). Waktu jeda ditampilkan terpisah.
- **Riwayat**: terbaru di atas, urut waktu kejadian. Saringan Semua, Follow up, Perpindahan. "Detail" membuka tindak lanjut, bukti, nomor entri, entri sebelumnya, pencatat, dan waktu input. Entri terlambat dan entri yang dikoreksi diberi tanda.
- Samping: janji, daftar RF beserta status PO/SPK dan BAST masing-masing (`v_requisitions`), informasi, vendor yang diundang, paket lain di project ini.

### Aksi
| Aksi | Aturan |
|---|---|
| Pindah tahap atau pemegang | Maju atau mundur ke tahap mana pun. Mundur wajib memilih alasan `return`. Dari atau ke pihak luar wajib bukti |
| Maju tahap saat ada RF tertinggal | Bola mengikuti RF yang paling belakang. Kalau misalnya dipindah ke Pengerjaan vendor padahal satu RF belum punya PO, tampilkan RF yang tertinggal dan tolak sampai semuanya sampai |
| Tunda | Alasan `hold`. SLA berhenti kalau alasannya `pauses_sla` |
| Lanjutkan | `transition` ke tahap dan pemegang yang sama tanpa alasan. Hitungan tidak mengulang |
| Isi RF, PO/SPK, BAST | Nomor, tanggal, nilai, lampiran. RF boleh lebih dari satu. PO/SPK diisi dari baris RF-nya, BAST dari baris PO-nya. Mencatat kejadian `document` dengan `requisition_id` |
| Batalkan RF, PO, BAST | Wajib alasan. Setelah itu nomor pengganti boleh diisi |
| Tandai janji terpenuhi | Mengisi `commitment_results` |
| Kelola vendor paket | Undang, tanggal balasan, harga, pemenang |
| Tambah paket | Paket baru di project yang sama, mulai dari tahap yang dipilih |
| Ubah prioritas | Mencatat kejadian `change`, lalu `transition` di tahap dan pemegang yang sama untuk setiap paket aktif supaya target baru berlaku |
| Selesai | Hanya kalau semua RF aktif sudah punya PO/SPK dan BAST |
| Batalkan paket | Wajib alasan `cancel` |
| Hapus project | Izin `project.delete`, hanya kalau belum punya RF |

## 4. Follow up (`04`, `06`, `07`)
- Dibuka dari tombol di kartu, daftar hari ini, atau detail paket. Muncul sebagai lembar di atas halaman, dengan URL sendiri supaya tombol kembali browser menutupnya.
- **Bagian atas**: "Follow up untuk project", nama project besar, paket dan nomor dokumen, prioritas, pemegang, SLA, follow up terakhir. Hanya dibaca.
- ID paket diambil dari URL. Server menolak kalau paket sudah selesai, batal, atau dihapus.

| Isian | Wajib | Keterangan |
|---|---|---|
| RF yang dibahas | Kalau RF aktif lebih dari satu | Pilih salah satu atau "Semua RF", tanpa nilai bawaan. Disembunyikan kalau RF hanya satu dan diisi otomatis |
| Tanggal dan jam | Ya | Teliti sampai menit (`step=60`), format 24 jam. Bawaan sekarang, bisa mundur, tidak bisa masa depan |
| Kontak | Ya | Kontak pihak pemegang bola di urutan atas. Bisa tambah kontak baru di tempat |
| Kanal | Ya | Kalau `needs_written_summary`, tampilkan saran mengirim ringkasan tertulis |
| Yang ditanyakan | Ya | |
| Respons | Ya | Dijawab, Dijanjikan, Belum direspons |
| Jawaban | Kecuali belum direspons | |
| Yang dijanjikan dan tanggalnya | Kalau dijanjikan | Beri tahu kalau tanggalnya hari libur, tetap boleh disimpan |
| Bukti | Ya | Banyak file, tarik, pilih, foto dari HP, atau paste screenshot |
| Tidak ada bukti | | Sakelar. Alasan wajib, saksi opsional |
| Langkah berikutnya, oleh siapa | Ya | |
| Follow up lagi tanggal | Tidak | Kalau jatuh di hari libur, tawarkan hari kerja berikutnya |
| Bola berpindah | Tidak | Sakelar. Pilih pemegang dan tahap baru |

- Semuanya tersimpan dalam satu transaksi atau tidak sama sekali.
- Isian tidak hilang kalau penyimpanan gagal. Menutup form yang sudah terisi meminta konfirmasi.
- Klik Simpan dua kali tidak membuat dua entri.

## Menampilkan durasi
Satu fungsi bersama untuk semua layar, dari detik waktu kerja ke teks. Dibulatkan ke bawah.

| Nilai | Kartu board | Tempat lain |
|---|---|---|
| 1 hari atau lebih | "4 hari" | "4 hari 1 jam" |
| Kurang dari 1 hari | "18 jam" | "18 jam" |
| Kurang dari 1 jam | "25 menit" | "25 menit" |

Terlewat ditentukan dari detiknya (`sla_status`), bukan dari teks yang sudah dibulatkan.

## 5. Koreksi
- Dari "Detail" pada riwayat. `event.correct_own` untuk entri sendiri, `event.correct_any` untuk semua.
- Bisa memperbaiki waktu, tahap, atau pemegang, atau membatalkan entri. Isi teks diperbaiki dengan catatan koreksi berisi nilai baru. Penjelasan selalu wajib.
- Entri asli tetap terlihat bersama koreksinya.

## 6. Bukti
- Batas ukuran dari `attachment.max_mb`. Jenis yang diterima: JPG, PNG, WebP, HEIC, PDF, dan dokumen Office. Periksa isi file, bukan hanya ekstensinya.
- Hapus isi file (`attachment.redact`): wajib alasan. File dihapus dari penyimpanan, catatan dan sidik jarinya tetap ada.

## 7. Log (`08`, `09`)
- **Project** (`project.read`): dari `v_project_log`. Satu kotak pencarian lewat `search_text`, ditambah saringan jenis, rentang tanggal, pihak, dan pencatat.
- **Sistem** (`log.system.read`): dari `system_logs`. Saringan jenis aksi, pengguna, hasil, rentang tanggal.
- Halaman dimuat bertahap. Ekspor Excel mengikuti saringan yang aktif, dan ekspornya sendiri dicatat.

## 8. Laporan
Belum ada di mockup. Ikuti gaya halaman lain. Untuk rentang waktu tertentu: rata-rata dan total waktu kerja per pihak, rata-rata per tahap, persentase yang memenuhi SLA, dan janji yang meleset per pihak. Bisa diekspor ke Excel.

## 9. Admin (`10` sampai `16`)
SLA, Prioritas, Alur kerja, Kalender, Data master, Pengguna, Umum. Ditambah pengelolaan vendor, kontak, role, dan izin, yang belum ada di mockup.
- Setiap data master bisa ditambah, diubah, dinonaktifkan, dihapus (soft delete), dan dipulihkan.
- Tampilkan peringatan kalau data yang akan dinonaktifkan masih dipakai paket aktif.
- Kalau kombinasi tahap, pemegang, dan prioritas belum punya SLA, tampilkan sebagai kekurangan.
- Admin terakhir yang aktif tidak bisa dinonaktifkan atau dicabut rolenya.
- **Umum** menampilkan versi aplikasi dan keadaan backup: kapan terakhir berhasil, rentang waktu yang bisa dipulihkan, kegagalan terakhir. Pemulihan sendiri **tidak** bisa dijalankan dari web.
- Pengguna dengan `admin.manage` melihat peringatan di semua halaman kalau backup terakhir yang berhasil lebih tua dari 26 jam, atau pengarsipan WAL sedang gagal (`pg_stat_archiver`).
- Dua orang mengedit data yang sama: penyimpanan kedua ditolak dengan pesan untuk memuat ulang (bandingkan `updated_at`).

## 10. Login
Username dan password. Belum ada di mockup. Admin pertama dibuat lewat perintah CLI, bukan akun bawaan. Pengguna baru wajib mengganti password awalnya.

## 11. Halaman `/dev` (`19`)
Lihat `docs/OPERASI.md`.

## Di luar lingkup
Akses finance atau vendor, pembayaran, SSO, notifikasi email atau WhatsApp, impor data, aplikasi HP.
