#!/bin/sh
# Setiap hari pukul BACKUP_AT: rawat partisi log, lalu backup dan uji pemulihannya.
# Kalau backup terakhir lebih tua dari 24 jam (mis. server mati pukul 03.00), langsung jalan saat mulai.
set -u
here=$(dirname "$0")
. "$here/lib.sh"
AT="${BACKUP_AT:-03:00}"
case "${APP_ENV:-}" in
  development|stage|production) ;;
  *) die "APP_ENV wajib diisi dengan development, stage, atau production. Nilai sekarang: '${APP_ENV:-}'" ;;
esac
[ -e "/usr/share/zoneinfo/${TZ:-}" ] || die "zona waktu TZ='${TZ:-}' tidak dikenal, jam backup akan salah"

run() {
  live -c "SELECT ensure_log_partitions(3), drop_expired_read_logs()" >/dev/null || say "GAGAL: perawatan log" >&2
  sh "$here/backup.sh"
}
last=0
for f in "$BACKUP_DIR"/base/*.siap; do [ -e "$f" ] && last=$(cat "$f"); done
if [ $(( $(date +%s) - last )) -gt 86400 ]; then run || true; fi
while :; do
  next=$(date -d "today $AT" +%s)
  [ "$next" -gt "$(date +%s)" ] || next=$(date -d "tomorrow $AT" +%s)
  say "backup berikutnya $(date -d "@$next" '+%Y-%m-%d %H:%M %Z')"
  while [ "$(date +%s)" -lt "$next" ]; do
    left=$(( next - $(date +%s) )); [ $left -gt 60 ] && left=60
    sleep "$left" & wait $!
  done
  run || { say "mencoba lagi dalam 15 menit"; sleep 900 & wait $!; run || true; }
done
