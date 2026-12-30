#!/bin/sh
# Bukti: backup -> periksa/buka menampilkan data asli -> terapkan mengembalikan database -> backup berikutnya berhasil.
# Mengikuti langkah di docs/OPERASI.md "Memulihkan" apa adanya, di project compose terpisah.
UJI_NAMA=pulih . "$(dirname "$0")/_proyek.sh"
BK="$UJI_DIR/backup/development"
tx() { printf "BEGIN; SELECT set_config('app.request_id', gen_random_uuid()::text, true) \\\\g /dev/null\n%s\nCOMMIT;\n" "$1" | api_sql; }
lihat="SELECT name || CASE WHEN deleted_at IS NULL THEN '' ELSE ' (dihapus)' END FROM vendors ORDER BY created_at;"

langkah "menyalakan db, migrate, maintenance (backup pertama otomatis saat mulai)"
dc up -d --wait db >/dev/null 2>&1
dc up -d maintenance >/dev/null 2>&1
i=0; until ls "$BK"/base/*.siap >/dev/null 2>&1; do i=$((i+1)); [ $i -le 180 ] || { echo "GAGAL: backup pertama tidak siap"; dc logs maintenance | tail; exit 1; }; sleep 1; done
dc logs maintenance 2>&1 | grep -E 'siap dipulihkan|berikutnya' | tail -2

langkah "data asli"
tx "INSERT INTO vendors (name) VALUES ('CV Sumber Asli'), ('PT Kedua Asli');"
echo "$lihat" | api_sql
sleep 2
T=$(TZ=Asia/Jakarta date '+%Y-%m-%d %H:%M:%S')
echo "waktu T = $T (WIB)"
sleep 2

langkah "data dirusak sesudah T (nama diubah, satu vendor dihapus)"
tx "UPDATE vendors SET name = 'NAMA RUSAK' WHERE name = 'CV Sumber Asli';
UPDATE vendors SET deleted_at = now() WHERE name = 'PT Kedua Asli';"
echo "$lihat" | api_sql

langkah "restore rentang"
dc run --rm -T restore rentang 2>&1 | grep -v -E 'Container|Creating|Created|Starting|Started|Waiting'

langkah "restore periksa T (database asli tidak disentuh)"
dc run --rm -T restore periksa "$T" 2>&1 | grep -v -E 'Container|Creating|Created|Starting|Started|Waiting' | tail -8

langkah "restore buka T: isi vendor pada detik T"
buka=$(echo "$lihat" | dc run --rm -T restore buka "$T" 2>/dev/null | grep -E 'Asli|RUSAK' | sed 's/^ *//')
echo "$buka"
[ "$buka" = "$(printf 'CV Sumber Asli\nPT Kedua Asli')" ] || { echo "GAGAL: buka tidak menampilkan data asli"; selesai_uji; exit 1; }
echo "database aktif masih:"; echo "$lihat" | api_sql

langkah "terapkan T: stop maintenance db, terapkan, up"
dc stop maintenance db >/dev/null 2>&1
dc run --rm -T --no-deps -e YA="$T" restore terapkan "$T" 2>&1 | grep -v -E 'Container|Creating|Created|Starting|Started|Waiting'
dc up -d --wait db >/dev/null 2>&1
dc up -d maintenance >/dev/null 2>&1
setelah=$(echo "$lihat" | api_sql)
echo "$setelah"
cat "$BK/riwayat-restore.log"
[ "$setelah" = "$(printf 'CV Sumber Asli\nPT Kedua Asli')" ] || { echo "GAGAL: data tidak kembali ke T"; selesai_uji; exit 1; }

langkah "backup baru setelah pemulihan"
dc exec -T maintenance sh /db/backup/backup.sh 2>&1 | tail -3
echo "SELECT occurred_at, detail->>'job', outcome FROM system_logs WHERE detail->>'job' = 'backup' ORDER BY occurred_at;" | owner_sql
n=$(ls "$BK"/base/*.siap | wc -l | tr -d ' ')
[ "$n" -ge 2 ] || { echo "GAGAL: backup sesudah pemulihan tidak siap"; selesai_uji; exit 1; }
echo "LULUS: $n backup siap, data kembali ke $T, backup sesudah pemulihan berhasil"
selesai_uji
dc stop >/dev/null 2>&1
