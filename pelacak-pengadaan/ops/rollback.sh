#!/bin/sh
# Kembali ke slot sebelumnya: pindahkan proxy, tukar worker, catat. Database TIDAK ikut mundur.
# Kalau datanya yang rusak, pakai pemulihan di docs/OPERASI.md bagian 5.
. "$(dirname "$0")/lib.sh"
step="persiapan"; INFO=""; TARGET=""; SWITCHED=0
finish() {
  code=$?
  if [ $code -ne 0 ] && [ "${LOCK_HELD:-0}" = 1 ]; then
    say "GAGAL di langkah: $step" >&2
    [ "$SWITCHED" = 1 ] || say "pengguna tidak terpengaruh: proxy tetap di slot ${ACTIVE:-kosong}" >&2
    [ -n "$INFO" ] && record rollback failed "$TARGET" "$INFO" "gagal: $step"
  fi
  release_lock
  exit $code
}
trap finish EXIT
trap 'exit 1' INT TERM

take_lock rollback
case "$APP_ENV" in stage|production) ;; *) die "rollback hanya untuk stage dan production" ;; esac
ACTIVE=$(active_slot) || die "proxy tidak menyala atau konfigurasinya tidak dikenal"
case "$ACTIVE" in blue|green) ;; *) die "belum ada slot aktif" ;; esac
TARGET=$(other "$ACTIVE")
TAG=$(slot_tag "$TARGET")
[ -n "$TAG" ] || die "slot $TARGET belum pernah dipasang, tidak ada yang bisa dituju"
INFO=$(build_info "$TAG")
VERSION=$(printf '%s' "$INFO" | json_get version)
say "rollback $APP_ENV: slot $ACTIVE -> $TARGET (versi $VERSION, $TAG)"

step="cek slot $TARGET"
slot_running "$TARGET" || die "slot $TARGET tidak menyala (mungkin karena deploy terakhir ke slot itu gagal). Rollback tidak bisa; deploy versi yang benar"
cek siap "http://$TARGET-api:3000" 30
cek uji "http://$TARGET-api:3000" "http://$TARGET-web:8080" "$VERSION"

step="memindahkan proxy"
switch_proxy "$TARGET"
SWITCHED=1
say "proxy dipindah ke $TARGET"
cek lewat "http://proxy:80" "$VERSION" "$TARGET" 30

step="menukar worker"
swap_worker "$ACTIVE" "$TARGET" "$TAG" || die "worker $TARGET tidak memegang kunci dalam 60 detik"

step="mencatat"
record rollback success "$TARGET" "$INFO"
say "SELESAI: $APP_ENV kembali ke versi $VERSION di slot $TARGET. Database tidak ikut mundur."
