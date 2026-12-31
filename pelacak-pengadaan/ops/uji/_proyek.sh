# Dipakai oleh skrip ops/uji/*.sh (di-source, bukan dijalankan langsung).
# Membuat project compose terpisah dengan nama, port, password, dan folder backup sendiri,
# supaya uji yang merusak (kill, terapkan) tidak pernah menyentuh database development.
# Tidak ada "down -v" dan tidak ada penghapusan folder backup: volume dan folder uji dibiarkan,
# namanya dicetak di akhir supaya bisa diperiksa. Uji yang lulus melepas container dan jaringannya (lepas_uji);
# uji yang gagal membiarkannya untuk diperiksa.
#   UJI_NAMA=pemulihan . ops/uji/_proyek.sh
set -eu
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
. "$REPO/ops/uji/_lepas.sh"
UJI_ID="${UJI_NAMA:?UJI_NAMA}-$(date +%Y%m%d%H%M%S)"
UJI_DIR="${UJI_DIR:-$(mktemp -d "${TMPDIR:-/tmp}/pelacak-uji-XXXXXX")}"
# Path asli tanpa symlink: di macOS /var -> /private/var, dan Docker Desktop tidak mengikuti symlink
# untuk bind mount, sehingga folder backup diam-diam berada di dalam VM, bukan di komputer ini.
UJI_DIR="$(cd "$UJI_DIR" && pwd -P)"
PROJECT="pelacak-uji-$UJI_ID"
# Port acak yang sedang kosong, hanya di localhost.
UJI_PORT="${UJI_PORT:-$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')}"
ENV_FILE="$UJI_DIR/.env"
cat > "$ENV_FILE" <<ENV
APP_ENV=${UJI_APP_ENV:-development}
DB_NAME=pengadaan
DB_OWNER=pengadaan_owner
DB_OWNER_PASSWORD=$(openssl rand -hex 16)
APP_DB_PASSWORD=$(openssl rand -hex 16)
DB_PORT=$UJI_PORT
BACKUP_AT=${UJI_BACKUP_AT:-03:00}
BACKUP_TZ=${UJI_BACKUP_TZ:-Asia/Jakarta}
BACKUP_KEEP_DAYS=14
BACKUP_PATH=$UJI_DIR/backup
ENV
mkdir -p "$UJI_DIR/backup"
dc() { docker compose --project-directory "$REPO" -f "$REPO/compose.yaml" --env-file "$ENV_FILE" -p "$PROJECT" "$@"; }
# psql sebagai pemilik di container db.
owner_sql() { dc exec -T db sh -c 'psql -X -q -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'; }
# psql sebagai app_api (hak akses aplikasi), lewat TCP di dalam container.
api_sql() { dc exec -T -e PGPASSWORD="$(grep ^APP_DB_PASSWORD= "$ENV_FILE" | cut -d= -f2)" db \
  psql -X -q -At -v ON_ERROR_STOP=1 -h 127.0.0.1 -U app_api -d pengadaan; }
langkah() { printf '\n== %s\n' "$*"; }
selesai_uji() {
  echo
  echo "Project uji: $PROJECT (volume dibiarkan)"
  echo "Folder uji:  $UJI_DIR"
}
# Uji lulus: lepas project ini (dan project tambahan yang disebut), volume dan folder tetap ada.
DILEPAS=0
lepas_uji() {
  lepas_project "$PROJECT" "$@"
  DILEPAS=1
  echo "Container dan jaringan dilepas: $PROJECT${*:+ $*}"
}
# Uji gagal (atau berhenti di tengah): container dibiarkan untuk diperiksa; cetak cara melepasnya.
trap '[ "$DILEPAS" = 1 ] || echo "Container dan jaringan $PROJECT dibiarkan untuk diperiksa. Lepaskan dengan: $(cara_lepas "$PROJECT")"' EXIT
echo "project $PROJECT, port $UJI_PORT, folder $UJI_DIR"
