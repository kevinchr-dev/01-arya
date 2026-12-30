#!/bin/sh
# Dipanggil PostgreSQL untuk setiap potongan WAL (jurnal transaksi). $1 = path file, $2 = nama file.
# Selama skrip ini gagal, PostgreSQL menyimpan WAL-nya dan mencoba lagi.
set -eu
dir="${BACKUP_DIR:-/backup}/wal"
dst="$dir/$2.gz"
if [ -e "$dst" ]; then
  gzip -dc "$dst" | cmp -s - "$1" && exit 0
  echo "arsip $2 sudah ada dengan isi berbeda" >&2
  exit 1
fi
tmp="$dir/.$2.$$"
trap 'rm -f "$tmp"' EXIT
gzip -1 -c "$1" > "$tmp"
sync "$tmp"
mv "$tmp" "$dst"
sync "$dir"
