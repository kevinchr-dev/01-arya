#!/bin/sh
# Bukti: APP_ENV kosong atau salah membuat api, worker, cli, web, migrate, dan compose berhenti dengan pesan jelas.
#   sh ops/uji/app-env.sh <tag image>     (tag dari scripts/build-images.sh)
set -u
cd "$(dirname "$0")/../.."
TAG="${1:?tag image, mis. 0.1.0-abc1234}"
gagal=0
cek() { # cek <judul> <perintah...>: perintah harus keluar ≠ 0 dan menyebut APP_ENV wajib
  judul="$1"; shift
  out=$("$@" 2>&1); kode=$?
  if [ "$kode" -ne 0 ] && printf '%s' "$out" | grep -q 'APP_ENV wajib'; then
    echo "ok   $judul (exit $kode): $(printf '%s' "$out" | grep 'APP_ENV' | head -1)"
  else
    echo "GAGAL $judul (exit $kode): $out"; gagal=1
  fi
}
for v in "" "prod"; do
  label="APP_ENV='$v'"
  cek "api $label"    docker run --rm -e APP_ENV="$v" "pelacak-api:$TAG"
  cek "worker $label" docker run --rm -e APP_ENV="$v" "pelacak-api:$TAG" node apps/api/dist/worker.js
  cek "cli $label"    docker run --rm -e APP_ENV="$v" "pelacak-api:$TAG" node apps/api/dist/cli.js buat-admin --username a --nama A
  cek "web $label"    docker run --rm -e APP_ENV="$v" "pelacak-web:$TAG"
  cek "migrate.sh $label" docker run --rm -e APP_ENV="$v" -e APP_DB_PASSWORD=x -v "$PWD/db:/db:ro" postgres:18 sh /db/migrate.sh
  cek "maintenance.sh $label" docker run --rm -e APP_ENV="$v" -e TZ=Asia/Jakarta -v "$PWD/db:/db:ro" postgres:18 sh /db/backup/maintenance.sh
done
# Tanpa APP_ENV sama sekali (variabel tidak ada).
cek "api tanpa variabel" docker run --rm "pelacak-api:$TAG"
cek "web tanpa variabel" docker run --rm "pelacak-web:$TAG"
# compose menolak sebelum menyalakan apa pun.
out=$(env -i PATH="$PATH" HOME="$HOME" APP_ENV= docker compose --env-file /dev/null -p pelacak-uji-appenv config 2>&1); kode=$?
if [ $kode -ne 0 ]; then echo "ok   compose APP_ENV kosong ditolak (exit $kode): $(printf '%s' "$out" | head -1)"; else echo "GAGAL compose menerima APP_ENV kosong"; gagal=1; fi
[ $gagal -eq 0 ] && echo "SEMUA UJI APP_ENV LULUS" || { echo "ADA UJI APP_ENV GAGAL"; exit 1; }
