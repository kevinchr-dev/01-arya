#!/bin/sh
# Backup penuh, lalu LANGSUNG dicoba dipulihkan. Backup hanya dianggap berhasil kalau pemulihannya terbukti.
set -eu
. "$(dirname "$0")/lib.sh"
KEEP="${BACKUP_KEEP_DAYS:-14}"
name=$(date -u +%Y%m%dT%H%M%SZ)
tmp="$BACKUP_DIR/base/.$name"
dst="$BACKUP_DIR/base/$name"

# earliest: backup dasar tertua yang masih disimpan, awal rentang yang bisa dipulihkan (ditampilkan di Admin > Umum).
record() {
  live -v outcome="$1" -v name="$name" -v note="$2" -v earliest="${3:-}" <<'SQL' || say "tidak bisa mencatat hasil ke database" >&2
INSERT INTO system_logs (log_class, source, action, outcome, detail)
VALUES ('write', 'worker', 'job', :'outcome', jsonb_strip_nulls(jsonb_build_object('job', 'backup', 'name', :'name', 'note', :'note',
        'earliest', nullif(:'earliest', ''))));
SQL
}
finish() {
  code=$?
  stop_scratch
  rm -rf "$tmp"
  [ $code -eq 0 ] || { say "GAGAL: backup $name, tahap: $step" >&2; record failed "$step"; }
}
step="persiapan"
trap finish EXIT
trap 'exit 1' INT TERM

exec 9> "$BACKUP_DIR/.lock"
flock -n 9 || die "backup lain sedang berjalan"

step="menyalin database"
pg_basebackup -D "$tmp" -Fp -X stream -c fast --manifest-checksums=SHA256
pg_verifybackup "$tmp" >/dev/null

# Penanda ini ditulis SESUDAH penyalinan. Kalau muncul di hasil pemulihan, arsip WAL terbukti bekerja.
step="mengarsipkan WAL"
marker=$(live -c "INSERT INTO system_logs (log_class, source, action, detail) VALUES ('write', 'worker', 'job', '{\"job\": \"backup_marker\"}') RETURNING id")
wal=$(live -c "SELECT pg_walfile_name(pg_switch_wal())")
i=0
until [ -e "$BACKUP_DIR/wal/$wal.gz" ]; do
  i=$((i + 1)); [ $i -le "${ARCHIVE_TIMEOUT:-120}" ] || { say "WAL $wal belum masuk arsip" >&2; exit 1; }
  sleep 1
done

step="uji pemulihan"
new_scratch
prepare_restore "$tmp" "$WORK_DIR/data" "" ""
{ start_scratch && wait_recovered; } || { tail -20 "$WORK_DIR/log" >&2; exit 1; }
[ "$(scratch -v id="$marker" <<'SQL'
SELECT count(*) FROM system_logs WHERE id = :'id';
SQL
)" = 1 ] || { say "penanda tidak ada di hasil pemulihan" >&2; exit 1; }
read_everything
events=$(scratch -c "SELECT count(*) FROM project_events")

# Lampiran disalin setiap menit; di sini dipastikan semuanya ada dan utuh sebelum backup dianggap berhasil.
step="memeriksa lampiran"
sh "$(dirname "$0")/lampiran.sh" salin
files=$(sh "$(dirname "$0")/lampiran.sh" periksa)

step="menyimpan"
mv "$tmp" "$dst"
date -u +%s > "$dst.siap"          # hanya backup dengan file .siap yang dipakai restore.sh
sync "$BACKUP_DIR/base"

step="membersihkan yang lama"
cutoff=$(( $(date +%s) - KEEP * 86400 ))
# Simpan juga satu backup tepat sebelum batas, supaya seluruh rentang KEEP hari tetap bisa dituju.
keep_from=""
for f in "$BACKUP_DIR"/base/*.siap; do [ "$(cat "$f")" -le "$cutoff" ] && keep_from="$f"; done
if [ -n "$keep_from" ]; then
  for f in "$BACKUP_DIR"/base/*.siap; do
    [ "$f" = "$keep_from" ] && break
    rm -f "$f"; rm -rf "${f%.siap}"
  done
  oldest=$(sed -n 's/^START WAL LOCATION:.*file \([0-9A-F]*\).*/\1/p' "${keep_from%.siap}/backup_label")
  # Bandingkan tanpa 8 digit pertama (nomor timeline).
  for w in "$BACKUP_DIR"/wal/*.gz; do
    b=$(basename "$w" .gz)
    case "$b" in *.history) continue ;; esac
    [ "$(printf '%s\n%s\n' "$(echo "$b" | cut -c9-24)" "$(echo "$oldest" | cut -c9-24)" | sort | head -1)" = "$(echo "$oldest" | cut -c9-24)" ] || rm -f "$w"
  done
fi

sh "$(dirname "$0")/lampiran.sh" rapikan

step="mencatat"
earliest=$(for f in "$BACKUP_DIR"/base/*.siap; do basename "$f" .siap; break; done)
record success "pemulihan teruji, $events kejadian terbaca, $files lampiran utuh" "$earliest"
say "backup $name siap dipulihkan ($events kejadian terbaca, $files lampiran utuh)"
