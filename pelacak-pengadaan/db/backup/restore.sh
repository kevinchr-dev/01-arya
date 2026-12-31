#!/bin/sh
# Memulihkan database ke detik tertentu.
#
#   restore.sh rentang                          rentang waktu yang bisa dituju
#   restore.sh periksa "2026-12-30 14:05:33"    pulihkan ke tempat terpisah, tampilkan isinya. Database asli tidak disentuh
#   restore.sh buka    "2026-12-30 14:05:33"    sama, lalu buka psql untuk melihat atau menyalin data
#   restore.sh terapkan "2026-12-30 14:05:33"   ganti database asli. Database harus sudah dimatikan
#
# Waktu memakai zona TZ (bawaan Asia/Jakarta). Transaksi yang selesai sampai waktu itu ikut, sesudahnya tidak.
set -eu
. "$(dirname "$0")/lib.sh"
cmd="${1:-}"; want="${2:-}"

show() { date -d "@$1" '+%Y-%m-%d %H:%M:%S %Z'; }
first=""
for f in "$BACKUP_DIR"/base/*.siap; do [ -e "$f" ] && first="$f" && break; done
[ -n "$first" ] || die "belum ada backup yang teruji di $BACKUP_DIR/base"

if [ "$cmd" = rentang ]; then
  echo "Paling awal : $(show "$(cat "$first")")"
  last=$(ls -t "$BACKUP_DIR"/wal/*.gz 2>/dev/null | head -1)
  echo "Paling akhir: sekitar $(show "$(stat -c %Y "$last")"), atau sekarang kalau database masih hidup"
  exit 0
fi
case "$cmd" in periksa|buka|terapkan) ;; *) sed -n '2,10p' "$0"; exit 2 ;; esac
echo "$want" | grep -Eq '^[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}$' || die "tulis waktu lengkap sampai detik, contoh: \"2026-12-30 14:05:33\""
epoch=$(date -d "$want" +%s) || die "waktu tidak valid"
[ "$epoch" -le "$(date +%s)" ] || die "waktu di masa depan"
# Detik yang diminta ikut seluruhnya, sampai .999999
target="$(date -u -d "@$epoch" '+%Y-%m-%d %H:%M:%S').999999+00"

base=""
for f in "$BACKUP_DIR"/base/*.siap; do [ "$(cat "$f")" -le "$epoch" ] && base="${f%.siap}"; done
[ -n "$base" ] || die "waktu itu lebih awal dari backup pertama, $(show "$(cat "$first")")"

alive=no
if live -c "SELECT 1" >/dev/null 2>&1; then alive=yes; fi

if [ "$cmd" = terapkan ]; then
  [ $alive = no ] || die "database masih hidup. Jalankan \"periksa\" dulu, lalu matikan aplikasi dan database"
  : "${PGDATA:?PGDATA belum diisi}"
  [ ! -e "$PGDATA/postmaster.pid" ] || die "database tidak berhenti dengan bersih. Nyalakan lalu matikan lagi dengan \"docker compose stop db\""
  if [ "${YA:-}" != "$want" ]; then
    printf 'Database akan kembali ke %s. Ketik ulang waktunya untuk melanjutkan: ' "$(show "$epoch")"
    read -r answer; [ "$answer" = "$want" ] || die "dibatalkan"
  fi
  stamp=$(date -u +%Y%m%dT%H%M%SZ)
  new="$PGDATA.baru-$stamp"
  prepare_restore "$base" "$new" "$target" promote
  # Server baru: belum ada database lama yang perlu disimpan.
  old="(server baru, tidak ada data lama)"
  if [ -e "$PGDATA" ]; then mv "$PGDATA" "$PGDATA.sebelum-$stamp"; old="$PGDATA.sebelum-$stamp"; fi
  mv "$new" "$PGDATA"
  echo "$(date '+%Y-%m-%d %H:%M:%S %Z') dipulihkan ke $want, base $(basename "$base"), data lama $old" >> "$BACKUP_DIR/riwayat-restore.log"
  say "siap. Nyalakan database; pemulihan berjalan saat mulai. Data lama: $old"
  say "lalu kembalikan lampiran: docker compose run --rm restore-files"
  exit 0
fi

if [ $alive = yes ]; then
  # Satu transaksi kosong menandai "sekarang", lalu WAL terakhir didorong ke arsip.
  live -c "SELECT pg_current_xact_id()" >/dev/null
  wal=$(live -c "SELECT pg_walfile_name(pg_switch_wal())")
  i=0; until [ -e "$BACKUP_DIR/wal/$wal.gz" ]; do i=$((i + 1)); [ $i -le 120 ] || die "WAL $wal belum masuk arsip"; sleep 1; done
fi
trap stop_scratch EXIT
trap 'exit 1' INT TERM
say "memulihkan dari $(basename "$base") ke $(show "$epoch")"
note=""
new_scratch; prepare_restore "$base" "$WORK_DIR/data" "$target" pause
if ! { start_scratch && wait_recovered; }; then
  grep -q "before configured recovery target was reached" "$WORK_DIR/log" || { tail -20 "$WORK_DIR/log" >&2; die "pemulihan tidak berhasil"; }
  # Tidak ada transaksi setelah waktu itu di arsip, jadi pakai semua yang ada.
  note="PERHATIAN: arsip berakhir sebelum waktu yang diminta. Transaksi sesudah transaksi terakhir di bawah tidak ada di arsip."
  new_scratch; prepare_restore "$base" "$WORK_DIR/data" "" ""
  { start_scratch && wait_recovered; } || { tail -20 "$WORK_DIR/log" >&2; die "pemulihan tidak berhasil"; }
fi
read_everything
[ -z "$note" ] || echo "$note"
scratch -v tz="${TZ:-Asia/Jakarta}" <<'SQL'
SET timezone = :'tz';
SELECT 'Project           : ' || count(*) FROM projects WHERE deleted_at IS NULL;
SELECT 'Kejadian          : ' || count(*) FROM project_events;
SELECT 'Input terakhir    : ' || coalesce(to_char(max(recorded_at), 'YYYY-MM-DD HH24:MI:SS'), '-') FROM project_events;
SELECT 'Perubahan terakhir: ' || coalesce(to_char(max(occurred_at), 'YYYY-MM-DD HH24:MI:SS'), '-') FROM system_logs WHERE log_class = 'write';
SQL
say "terbaca seluruhnya. Database asli tidak diubah"
if [ "$cmd" = buka ]; then PGHOST="$WORK_DIR" PGPORT="$SCRATCH_PORT" psql -X; fi
