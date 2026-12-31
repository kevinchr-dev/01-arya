# Dipakai ops/deploy.sh, rollback.sh, status.sh (di-source). POSIX sh, jalan di Linux dan macOS.
# ENV_FILE (bawaan: .env di akar repo) menentukan lingkungan: APP_ENV, password, port, dan nama project.
set -eu
REPO="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$REPO/.env}"
[ -f "$ENV_FILE" ] || { echo "GAGAL: $ENV_FILE tidak ada" >&2; exit 1; }
set -a; . "$ENV_FILE"; set +a
case "${APP_ENV:-}" in
  development|stage|production) ;;
  *) echo "GAGAL: APP_ENV wajib diisi dengan development, stage, atau production. Nilai sekarang: '${APP_ENV:-}'." >&2; exit 1 ;;
esac
PROJECT="${COMPOSE_PROJECT_NAME:-pelacak-$APP_ENV}"
CORE_NETWORK="${PROJECT}_default"
FILES_VOLUME="${PROJECT}_files"
STATE_DIR="$REPO/.deploy/$PROJECT"
WORKER_LOCK_KEY=72701001   # sama dengan WORKER_LOCK_KEY di packages/shared
export COMPOSE_PROFILES=bluegreen CORE_NETWORK FILES_VOLUME
mkdir -p "$STATE_DIR"

say() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }
die() { say "GAGAL: $*" >&2; exit 1; }
# compose.yaml: db, migrate, maintenance, proxy
dc() { docker compose --project-directory "$REPO" -f "$REPO/compose.yaml" --env-file "$ENV_FILE" -p "$PROJECT" "$@"; }
# satu slot: dcs <blue|green> <perintah compose...>
dcs() { s="$1"; shift; SLOT="$s" IMAGE_TAG="${IMAGE_TAG:-tidak-dipakai}" docker compose --project-directory "$REPO" \
  -f "$REPO/compose.app.yaml" --env-file "$ENV_FILE" -p "$PROJECT-$s" "$@"; }
owner_sql() { dc exec -T db sh -c 'psql -X -q -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'; }
other() { [ "$1" = blue ] && echo green || echo blue; }

# Slot yang sedang menerima pengguna: blue, green, atau kosong (belum pernah deploy).
# Gagal kalau proxy tidak menyala: jangan pernah menebak, nanti slot yang aktif bisa tertimpa.
active_slot() {
  s=$(dc exec -T proxy sed -n 's/^# slot: //p' /etc/nginx/aktif/slot.conf 2>/dev/null) || return 1
  case "$s" in blue|green|kosong) echo "$s" ;; *) return 1 ;; esac
}
# Menjalankan perintah; keluarannya hanya ditampilkan kalau gagal. Kode keluarnya diteruskan.
quiet() { _log=$(mktemp); if "$@" > "$_log" 2>&1; then rm -f "$_log"; else _c=$?; cat "$_log" >&2; rm -f "$_log"; return $_c; fi; }
# Tag image yang dipakai api sebuah slot (kosong kalau slot belum pernah dinyalakan).
slot_tag() { docker inspect -f '{{.Config.Image}}' "$PROJECT-$1-api-1" 2>/dev/null | sed 's/^pelacak-api://'; }
slot_running() { [ "$(docker inspect -f '{{.State.Running}}' "$PROJECT-$1-api-1" 2>/dev/null)" = true ]; }

# Menjalankan ops/cek-slot.mjs di network aplikasi. Origin-nya alamat pertama di APP_ORIGIN;
# untuk https://*.domain dipakai cek-deploy.domain (wildcard menerima subdomain apa pun).
cek() { docker run --rm --network "$CORE_NETWORK" -v "$REPO/ops:/ops:ro" \
  -e CEK_USER="${DEPLOY_CHECK_USER:-}" -e CEK_PASSWORD="${DEPLOY_CHECK_PASSWORD:-}" \
  -e CEK_ORIGIN="$(printf %s "${APP_ORIGIN%%,*}" | sed 's#^https://\*\.#https://cek-deploy.#')" \
  node:26-slim node /ops/cek-slot.mjs "$@"; }

# Info build image: build_info <tag> -> JSON satu baris
build_info() { docker run --rm --entrypoint cat "pelacak-api:$1" /app/build-info.json; }
# Node di container, bukan di host: server hanya butuh Docker dan git.
json_get() { docker run --rm -i node:26-slim node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s)['$1'] ?? ''))"; }

# Mencatat ke deployments sebagai pemilik database. record <deploy|rollback> <success|failed> <slot> <info json> [catatan]
record() {
  printf '%s' "$4" | dc exec -T -e APP_ENV="$APP_ENV" -e ACTION="$1" -e OUTCOME="$2" -e SLOT="$3" \
    -e DEPLOYED_BY="${DEPLOYED_BY:-$(id -un)}" db sh -c \
    'PGUSER="$POSTGRES_USER" PGDATABASE="$POSTGRES_DB" sh /db/record-deployment.sh - "$0"' "${5:-}" >/dev/null \
    || say "PERINGATAN: tidak bisa mencatat ke deployments" >&2
}

# Memindahkan proxy ke slot: tulis file baru, periksa, mv (atomik), reload tanpa memutus koneksi.
switch_proxy() {
  dc exec -T proxy sh -c "set -e
    sed 's/__SLOT__/$1/g' /etc/nginx/pelacak/slot.conf.template > /etc/nginx/aktif/slot.conf.baru
    sed 's#/etc/nginx/aktif/slot.conf;#/etc/nginx/aktif/slot.conf.baru;#' /etc/nginx/nginx.conf > /tmp/nginx-uji.conf
    nginx -t -q -c /tmp/nginx-uji.conf
    mv /etc/nginx/aktif/slot.conf.baru /etc/nginx/aktif/slot.conf
    out=\$(nginx -s reload 2>&1) || { echo \"\$out\" >&2; exit 1; }"
}

# Siapa yang memegang kunci worker (application_name), satu per baris.
worker_holders() {
  echo "SELECT a.application_name FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
        WHERE l.locktype = 'advisory' AND l.classid = 0 AND l.objid = $WORKER_LOCK_KEY AND l.granted;" | owner_sql
}
# Tukar worker: matikan yang lama dulu, baru nyalakan yang baru; tunggu sampai yang baru memegang kunci.
swap_worker() { # swap_worker <slot lama|kosong> <slot baru> <tag baru>
  if [ "$1" != kosong ]; then dcs "$1" stop worker >/dev/null 2>&1 || true; fi
  IMAGE_TAG="$3" dcs "$2" --profile worker up -d --no-deps worker >/dev/null 2>&1
  i=0
  until [ "$(worker_holders)" = "pelacak-$2-worker" ]; do
    i=$((i + 1)); [ $i -le 60 ] || return 1; sleep 1
  done
}

# Kunci supaya tidak ada dua deploy/rollback bersamaan. Symlink yang menunjuk ke pid pemegangnya:
# pembuatannya atomik (gagal kalau sudah ada), jadi kunci dan pid tercatat dalam satu langkah.
# Kunci yatim (prosesnya sudah mati) dibersihkan; kalau dua proses membersihkan bersamaan, hanya satu yang menang.
take_lock() {
  lock="$STATE_DIR/lock"
  if ! ln -s "$$" "$lock" 2>/dev/null; then
    pid=$(readlink "$lock" 2>/dev/null || echo "")
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
      die "deploy atau rollback lain sedang berjalan (pid $pid: $(cat "$STATE_DIR/lock.info" 2>/dev/null)). Tunggu sampai selesai."
    fi
    say "kunci lama dari proses yang sudah berhenti (pid ${pid:-?}) dibersihkan"
    rm -f "$lock"
    ln -s "$$" "$lock" 2>/dev/null || die "deploy atau rollback lain baru saja mengambil kunci"
  fi
  LOCK_HELD=1
  echo "$1, mulai $(date '+%H:%M:%S')" > "$STATE_DIR/lock.info"
}
release_lock() { if [ "${LOCK_HELD:-0}" = 1 ]; then rm -f "$STATE_DIR/lock" "$STATE_DIR/lock.info"; LOCK_HELD=0; fi; }
