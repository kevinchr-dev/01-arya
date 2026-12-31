#!/bin/sh
# Mengembalikan lampiran dari folder backup ke folder file. Dipakai setelah "restore terapkan" atau di server
# baru (docs/PANDUAN.md). File yang sudah ada tidak ditimpa. Lampiran yang isinya dihapus (attachment.redact)
# memang tidak ada di backup.
#
#   docker compose run --rm restore-files            salin, lalu periksa terhadap database (kalau menyala)
set -eu
. "$(dirname "$0")/lib.sh"
SRC="$BACKUP_DIR/lampiran"
DST="${FILES_DIR:-/data/files}"
[ -d "$SRC" ] || die "folder $SRC tidak ada. Backup ini belum berisi lampiran"
mkdir -p "$DST"
n=0
for f in "$SRC"/[0-9][0-9][0-9][0-9]/[0-9][0-9]/*; do
  [ -f "$f" ] || continue
  key=${f#"$SRC"/}
  echo "$key" | grep -Eq '^[0-9]{4}/[0-9]{2}/[0-9a-f]{32}$' || continue
  [ -e "$DST/$key" ] && continue
  mkdir -p "$DST/${key%/*}"
  cp --preserve=timestamps "$f" "$DST/$key"
  n=$((n + 1))
done
# Pemilik file = user aplikasi (node, uid 1000), seperti yang ditulis API.
chown -R 1000:1000 "$DST"
say "$n lampiran dikembalikan ke folder file"

if live -c "SELECT 1" >/dev/null 2>&1; then
  list=$(mktemp)
  live -F ' ' -c "SELECT a.storage_key, a.sha256 FROM attachments a
                  WHERE NOT EXISTS (SELECT 1 FROM attachment_redactions r WHERE r.attachment_id = a.id)" > "$list"
  total=0; bad=0
  while read -r key sha; do
    total=$((total + 1))
    got=$(sha256sum "$DST/$key" 2>/dev/null | cut -d' ' -f1) || got=""
    [ "$got" = "$sha" ] || { say "lampiran $key tidak ada atau berbeda" >&2; bad=$((bad + 1)); }
  done < "$list"
  rm -f "$list"
  [ $bad -eq 0 ] || die "$bad dari $total lampiran tidak utuh"
  say "$total lampiran yang tercatat di database ada dan utuh"
else
  say "database belum menyala: pemeriksaan dilewati. Jalankan lagi setelah database menyala untuk memeriksa"
fi
