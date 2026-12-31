#!/bin/sh
# Screenshot board (gambar 01, 02, 03, 18), project baru (17), detail paket (05), follow up (04, 06, 07), admin (10 sampai 16) berisi data contoh, di lebar 1440, 1024, 390.
# Berjalan di stack development terpisah (project compose, port, folder backup sendiri), jadi database
# development tidak terisi data contoh. Hasil: test-results/screens/*.png
# Argumen opsional: spec Playwright lain yang ikut dijalankan di stack ini, misalnya tests/e2e (semua).
set -eu
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
ROOT_GIT="$(git -C "$REPO" rev-parse --show-toplevel)"
# Path asli tanpa symlink (macOS: /var -> /private/var); Docker Desktop tidak mengikutinya untuk bind mount.
UJI_DIR="$(cd "$(mktemp -d "${TMPDIR:-/tmp}/pelacak-tampilan-XXXXXX")" && pwd -P)"
DIR="$UJI_DIR/repo"
STAMP=$(date +%Y%m%d%H%M%S)
port() { python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])'; }
langkah() { printf '\n== %s\n' "$*"; }

langkah "menyalin pohon kerja ke $DIR"
mkdir -p "$DIR"
(cd "$REPO" && git ls-files -co --exclude-standard -z . | xargs -0 -I{} sh -c '[ -e "{}" ] && echo "{}"' | rsync -a --files-from=- ./ "$DIR/")
ln -s "$ROOT_GIT/.git" "$UJI_DIR/.git"
cd "$DIR"
cp .env.example .env
WEB_PORT=$(port)
sed -i.bak "s/^DB_OWNER_PASSWORD=.*/DB_OWNER_PASSWORD=$(openssl rand -hex 16)/; s/^APP_DB_PASSWORD=.*/APP_DB_PASSWORD=$(openssl rand -hex 16)/; s/^DB_PORT=.*/DB_PORT=$(port)/; s/^WEB_PORT=.*/WEB_PORT=$WEB_PORT/; s|^BACKUP_PATH=.*|BACKUP_PATH=$UJI_DIR/backup|; s/^# COMPOSE_PROJECT_NAME=.*/COMPOSE_PROJECT_NAME=pelacak-uji-tampilan-$STAMP/" .env
rm .env.bak
# Selalu dilepas di akhir, juga kalau gagal: hasil yang perlu diperiksa ada di folder Playwright dan screenshot.
. "$REPO/ops/uji/_lepas.sh"
trap 'lepas_project "pelacak-uji-tampilan-$STAMP"' EXIT

langkah "npm run dev (project pelacak-uji-tampilan-$STAMP)"
npm run dev > "$UJI_DIR/dev.log" 2>&1 || { tail -30 "$UJI_DIR/dev.log"; exit 1; }
i=0; until curl -sf "http://localhost:$WEB_PORT/api/health/ready" >/dev/null; do i=$((i+1)); [ $i -le 180 ] || { echo "GAGAL: API tidak siap"; exit 1; }; sleep 1; done

langkah "admin dan data contoh"
PW="tampilan-$(openssl rand -hex 8)"
echo "$PW" | npm run cli -- buat-admin --username dimas --nama "Dimas" 2>&1 | tail -1
UID_ADMIN=$(docker compose exec -T db sh -c 'psql -X -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT id FROM users WHERE username = '"'"'dimas'"'"'"')
# Lampiran contoh tidak punya file: muat sesudah backup pertama, yang memeriksa setiap lampiran tercatat ada di backup.
i=0; until ls "$UJI_DIR"/backup/development/base/*.siap >/dev/null 2>&1; do i=$((i+1)); [ $i -le 180 ] || { echo "GAGAL: backup pertama tidak siap"; exit 1; }; sleep 1; done
docker compose exec -T db sh -c 'psql -X -q -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v uid='"$UID_ADMIN" < ops/uji/contoh-board.sql

[ $# -gt 0 ] || set -- tests/e2e/tampilan.spec.ts
langkah "screenshot (Playwright): $*"
cd "$REPO"
E2E_CONTOH=1 E2E_BASE_URL="http://localhost:$WEB_PORT" E2E_COMPOSE_DIR="$DIR" E2E_ADMIN_USER=dimas E2E_ADMIN_PASSWORD="$PW" \
  E2E_USERS_FILE="$UJI_DIR/e2e-users.json" \
  npx playwright test "$@" --output "$UJI_DIR/playwright"
echo
echo "Screenshot: $REPO/test-results/screens/"
