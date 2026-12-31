#!/bin/sh
# Menyalin lampiran ke folder backup. Dijalankan maintenance setiap menit (ARSITEKTUR.md, Lampiran).
#
#   lampiran.sh salin      salin file baru, lalu hapus dari backup file yang isinya sudah dihapus (attachment.redact)
#   lampiran.sh periksa    setiap lampiran yang tercatat ada di backup dengan sidik jari yang sama (dipakai backup.sh)
#   lampiran.sh rapikan    hapus dari backup file yang tidak pernah dirujuk dan sudah hilang dari folder file
#                          lebih dari BACKUP_KEEP_DAYS hari (sama dengan isi sampah yang dihapus worker)
#
# File tidak pernah berubah setelah disimpan, jadi cukup menyalin yang belum ada. Nama sementara (*.sebagian)
# dan folder sampah dilewati.
set -eu
. "$(dirname "$0")/lib.sh"
SRC="${FILES_DIR:-/data/files}"
DST="$BACKUP_DIR/lampiran"
KEEP="${BACKUP_KEEP_DAYS:-14}"
valid() { echo "$1" | grep -Eq '^[0-9]{4}/[0-9]{2}/[0-9a-f]{32}$'; }

salin() {
  [ -d "$SRC" ] || die "folder file $SRC tidak terpasang"
  mkdir -p "$DST"
  n=0
  for f in "$SRC"/[0-9][0-9][0-9][0-9]/[0-9][0-9]/*; do
    [ -f "$f" ] || continue
    key=${f#"$SRC"/}
    valid "$key" || continue
    [ -e "$DST/$key" ] && continue
    mkdir -p "$DST/${key%/*}"
    # Ditulis ke nama sementara lalu dipindah: salinan setengah jadi tidak pernah dianggap lengkap.
    cp --preserve=timestamps "$f" "$DST/$key.sebagian" && mv "$DST/$key.sebagian" "$DST/$key"
    n=$((n + 1))
  done
  # Database tidak terjangkau: penyalinan tetap jalan, penghapusan ditunda ke menit berikutnya.
  keys=$(live -c "SELECT a.storage_key FROM attachment_redactions r JOIN attachments a ON a.id = r.attachment_id" 2>/dev/null) || { [ $n -eq 0 ] || say "lampiran: $n file disalin"; return 0; }
  r=0
  for key in $keys; do
    valid "$key" || continue
    if [ -e "$DST/$key" ]; then rm -f "$DST/$key"; r=$((r + 1)); fi
  done
  [ $n -eq 0 ] || say "lampiran: $n file disalin"
  [ $r -eq 0 ] || say "lampiran: $r file yang isinya dihapus, dihapus juga dari backup"
}

# Keluar dengan kode bukan 0 kalau ada lampiran yang hilang atau berbeda. Mencetak jumlah yang diperiksa.
periksa() {
  list=$(mktemp)
  live -F ' ' -c "SELECT a.storage_key, a.sha256 FROM attachments a
                  WHERE NOT EXISTS (SELECT 1 FROM attachment_redactions r WHERE r.attachment_id = a.id)" > "$list"
  total=0; bad=0
  while read -r key sha; do
    total=$((total + 1))
    valid "$key" || { bad=$((bad + 1)); continue; }
    got=$(sha256sum "$DST/$key" 2>/dev/null | cut -d' ' -f1) || got=""
    [ "$got" = "$sha" ] || { say "lampiran $key hilang atau berbeda di backup" >&2; bad=$((bad + 1)); }
  done < "$list"
  rm -f "$list"
  echo "$total"
  [ $bad -eq 0 ]
}

rapikan() {
  [ -d "$DST" ] || return 0
  refs=$(mktemp)
  live -c "SELECT storage_key FROM attachments" | sort > "$refs"
  n=0
  for f in $(find "$DST" -type f -mtime +"$KEEP" 2>/dev/null); do
    key=${f#"$DST"/}
    case "$key" in *.sebagian) rm -f "$f"; continue ;; esac
    grep -qxF "$key" "$refs" && continue
    [ -e "$SRC/$key" ] && continue
    [ -e "$SRC/sampah/$key" ] && continue
    rm -f "$f"; n=$((n + 1))
  done
  rm -f "$refs"
  [ $n -eq 0 ] || say "lampiran: $n file yatim yang lewat $KEEP hari dihapus dari backup"
}

case "${1:-salin}" in
  salin) salin ;;
  periksa) periksa ;;
  rapikan) rapikan ;;
  *) sed -n '2,8p' "$0"; exit 2 ;;
esac
