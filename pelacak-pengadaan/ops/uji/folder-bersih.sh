#!/bin/sh
# Bukti: dari folder bersih, mengikuti README apa adanya, sampai login berhasil.
# Isi repo disalin ke folder baru tanpa node_modules, dist, .env, dan backup:
#   - bawaan: semua file yang dilacak git dan file baru yang tidak di-ignore (pohon kerja sekarang)
#   - UJI_DARI=HEAD: hasil "git clone" commit terakhir
# Project compose, port, dan folder backup terpisah, jadi database development tidak tersentuh.
set -eu
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
ROOT_GIT="$(git -C "$REPO" rev-parse --show-toplevel)"
SUB="${REPO#"$ROOT_GIT"}"; SUB="${SUB#/}"
# Path asli tanpa symlink (macOS: /var -> /private/var); Docker Desktop tidak mengikutinya untuk bind mount.
UJI_DIR="$(cd "$(mktemp -d "${TMPDIR:-/tmp}/pelacak-bersih-XXXXXX")" && pwd -P)"
DIR="$UJI_DIR/repo"
STAMP=$(date +%Y%m%d%H%M%S)
port() { python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])'; }
langkah() { printf '\n== %s\n' "$*"; }

langkah "menyalin repo ke $DIR"
if [ "${UJI_DARI:-}" = HEAD ]; then
  git clone -q "$ROOT_GIT" "$UJI_DIR/clone"; mv "$UJI_DIR/clone/$SUB" "$DIR"
else
  mkdir -p "$DIR"
  (cd "$REPO" && git ls-files -co --exclude-standard -z . | xargs -0 -I{} sh -c '[ -e "{}" ] && echo "{}"' | rsync -a --files-from=- ./ "$DIR/")
  # .git ikut supaya info build (commit, cabang) terbaca seperti di checkout biasa.
  ln -s "$ROOT_GIT/.git" "$UJI_DIR/.git"
fi
ls "$DIR" | tr '\n' ' '; echo
[ ! -e "$DIR/node_modules" ] && [ ! -e "$DIR/.env" ] && echo "tanpa node_modules dan .env"

langkah "README: cp .env.example .env, isi password"
cd "$DIR"
cp .env.example .env
sed -i.bak "s/^DB_OWNER_PASSWORD=.*/DB_OWNER_PASSWORD=$(openssl rand -hex 16)/; s/^APP_DB_PASSWORD=.*/APP_DB_PASSWORD=$(openssl rand -hex 16)/" .env
WEB_PORT=$(port)
# Port dan nama project berbeda karena development asli sedang jalan di komputer yang sama (lihat .env.example).
sed -i.bak "s/^DB_PORT=.*/DB_PORT=$(port)/; s/^WEB_PORT=.*/WEB_PORT=$WEB_PORT/; s|^BACKUP_PATH=.*|BACKUP_PATH=$UJI_DIR/backup|; s/^# COMPOSE_PROJECT_NAME=.*/COMPOSE_PROJECT_NAME=pelacak-uji-bersih-$STAMP/" .env
rm .env.bak
grep -v PASSWORD .env | grep -v '^#' | grep .

langkah "README: npm run dev"
npm run dev > "$UJI_DIR/dev.log" 2>&1 || { tail -30 "$UJI_DIR/dev.log"; exit 1; }
tail -3 "$UJI_DIR/dev.log"
i=0; until curl -sf "http://localhost:$WEB_PORT/api/health/ready" >/dev/null; do i=$((i+1)); [ $i -le 180 ] || { echo "GAGAL: API tidak siap"; exit 1; }; sleep 1; done
echo "health: $(curl -s "http://localhost:$WEB_PORT/api/health/ready")"

langkah "README: npm run cli -- buat-admin"
PW="bersih-$(openssl rand -hex 8)"
echo "$PW" | npm run cli -- buat-admin --username admin --nama "Admin Uji" 2>&1 | tail -1

langkah "login lewat browser (Playwright)"
cd "$REPO"
E2E_BASE_URL="http://localhost:$WEB_PORT" E2E_COMPOSE_DIR="$DIR" E2E_ADMIN_USER=admin E2E_ADMIN_PASSWORD="$PW" \
  npx playwright test tests/e2e/auth.spec.ts -g "admin login" --output "$UJI_DIR/playwright"

echo
echo "LULUS: folder bersih sampai login"
echo "Folder uji:  $UJI_DIR"
. "$REPO/ops/uji/_lepas.sh"
lepas_project "pelacak-uji-bersih-$STAMP"
echo "Container dan jaringan pelacak-uji-bersih-$STAMP dilepas (volume dibiarkan)."
