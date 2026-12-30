# Desain

Acuan visual: gambar di `docs/mockup/`. Nilai CSS persisnya ada di `docs/mockup/sumber/*.dc.html`.

File sumber itu **hanya acuan tampilan**. Jangan menyalin kodenya: formatnya khusus alat desain, gayanya inline, dan datanya tertulis tetap. Kalau mockup dan `PRD.md` berbeda, ikuti `PRD.md`.

| Gambar | Layar |
|---|---|
| `01`, `02`, `03` | Board per pemegang, per tahap, panduan prioritas |
| `04`, `06`, `07` | Follow up di atas board, form lengkap, keadaan telepon dan bola berpindah |
| `05` | Detail paket |
| `08`, `09` | Log project, log sistem |
| `10` sampai `16` | Admin |
| `17` | Project baru |
| `18` | Board di HP, isinya benar tetapi sidebar harus menjadi menu buka-tutup |
| `19` | Halaman `/dev` |

## Prinsip
1. **Satu warna aksi.** Biru hanya untuk yang bisa ditekan.
2. **Yang terpenting paling besar.** Detail paket menjawab "bola di siapa" sebelum yang lain.
3. **Detail muncul saat dibutuhkan.** Isian tambahan baru tampil ketika pilihannya aktif.
4. **Warna tidak pernah sendirian.** Selalu ada teks, misalnya "Terlewat 4 hari".
5. **Tenang.** Tanpa gradien, bayangan tebal, emoji, atau hiasan.

Jangan memakai logo, ikon, atau font milik Apple. Font San Francisco hanya muncul lewat font bawaan perangkat.

## Token
Tulis sebagai variabel CSS di satu tempat.

| Token | Nilai |
|---|---|
| Latar halaman | `#F5F5F7` |
| Permukaan kartu | `#FFFFFF` |
| Sidebar, item aktif | `#EBEBEF`, `#DCDCE1` |
| Teks utama, sekunder | `#1D1D1F`, `#6E6E73` (di atas sidebar: `#5F5F64`) |
| Garis | `#E5E5EA`, kepala tabel `#D2D2D7` |
| Aksi, latar aksi lembut | `#0066CC`, `#F0F5FB` |
| Tombol netral, isian | `#E4E4E9`, `#F0F0F3` |
| Terlewat | teks `#C4281C`, batang `#D93025` |
| Mendekati batas | teks `#945000`, batang `#F59A23` |
| Sakelar aktif, mati | `#248A3D`, `#8E8E93` |
| Fokus keyboard | garis 3 px `#66A3E0`, jarak 2 px |
| Label P1, P2, lainnya | `#1D1D1F` teks putih, `#D6D6DC`, `#F0F0F3` |

Warna pihak berasal dari kolom `parties.color`, bukan dari CSS. Pilih warna teks di atasnya berdasarkan kontras.

**Font:** `-apple-system, BlinkMacSystemFont, 'Inter', system-ui, sans-serif`. Inter disajikan dari server sendiri, bukan dari CDN.

| Teks | Ukuran, tebal |
|---|---|
| Judul halaman | 40, 700, spasi huruf -0.02em |
| Judul bagian | 22, 600 |
| Judul kartu dan baris form | 17, 600 / 400 |
| Isi | 15, 400, tinggi baris 1.45 |
| Keterangan | 14 / 13, 400 |

**Sudut:** kartu 18, panel besar 22, isian 10, tombol berbentuk pil 22. **Jarak:** kelipatan 4, antar bagian 28 sampai 36. **Lebar isi:** maksimum 1280, form 680.

## Komponen
Bangun sekali di `apps/web/src/ui`, lalu pakai di semua layar:
`Button` (utama, netral, teks), `SegmentedControl`, `Switch`, `GroupedList` dan `Row`, `Sheet`, `Popover`, `PriorityBadge`, `PartyDot`, `SlaBar`, `DataTable`, `Field`, `EmptyState`, `Toast`.

## Setiap layar wajib punya
- Keadaan memuat, kosong, gagal dengan tombol coba lagi, dan tanpa izin
- Teks panjang tidak terpotong tanpa cara membacanya
- Tampilan benar di lebar 1440, 1024, dan 390 px. Sidebar bisa disembunyikan di laptop, menjadi menu buka-tutup di HP. Tabel lebar digulir di dalam kotaknya

## Aksesibilitas
- Kontras teks minimal 4,5:1. Area tekan minimal 44 x 44 px, termasuk tombol teks.
- Semua bisa dipakai dengan keyboard. `Sheet` mengunci fokus, ditutup dengan Escape, dan mengembalikan fokus ke tombol asal.
- Elemen asli (`button`, `a`, `input`, `label`), bukan `div` yang diberi `onClick`.
- Pesan error terhubung ke isiannya. Hormati pengaturan Reduce Motion.

## Tanda lingkungan
Di development dan stage, tampilkan label kecil di atas nama aplikasi pada sidebar: latar `#FFE99A`, teks `#1D1D1F`. Di development, label itu membuka `/dev`. Production tidak menampilkan apa pun. Mockup lain digambar seperti production.

## Bahasa
Kalimat pendek dan langsung. Tombol menyebut tindakannya: "Simpan", "Tunda". Pesan error menjelaskan cara memperbaiki: "RF ini sudah punya PO-2026-0101. Batalkan dulu kalau ingin menggantinya."

## Belum ada di mockup
Rancang dengan komponen dan token yang sama, lalu tunjukkan ke pemilik sebelum dianggap selesai: login, ganti password, laporan, vendor dan kontak, role dan izin, pindah tahap, tunda, input RF/PO/BAST, koreksi, hapus isi bukti.
