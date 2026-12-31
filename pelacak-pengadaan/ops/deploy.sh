#!/bin/sh
# Deploy blue-green. Mengikuti docs/OPERASI.md bagian 4, langkah 1 sampai 9.
#   ops/deploy.sh <commit>                        stage
#   ops/deploy.sh <commit> --force "<alasan>"     production, untuk commit yang belum pernah berhasil di stage
# Lingkungan dari ENV_FILE (bawaan .env). Berhenti di langkah pertama yang gagal.
# Sampai langkah 7, pengguna tidak terpengaruh: proxy masih menunjuk slot lama.
. "$(dirname "$0")/lib.sh"
WANT="${1:?Pakai: ops/deploy.sh <commit> [--force \"alasan\"]}"
FORCE_REASON=""
if [ "${2:-}" = --force ]; then FORCE_REASON="${3:?--force butuh alasan}"; fi
READY_TIMEOUT="${DEPLOY_READY_TIMEOUT:-120}"
MAX_BACKUP_AGE_H="${DEPLOY_MAX_BACKUP_AGE_HOURS:-26}"

step="persiapan"; INFO=""; IDLE=""; ACTIVE=""; SWITCHED=0
finish() {
  code=$?
  if [ $code -ne 0 ] && [ "${LOCK_HELD:-0}" = 1 ]; then
    say "GAGAL di langkah: $step" >&2
    if [ "$SWITCHED" = 0 ]; then
      say "pengguna tidak terpengaruh: proxy tetap di slot ${ACTIVE:-kosong}" >&2
      # Slot baru yang gagal dimatikan, supaya tidak terus mencoba menyala.
      if [ -n "$IDLE" ] && [ "$step" != "persiapan" ]; then dcs "$IDLE" stop api web >/dev/null 2>&1 || true; fi
    else
      say "proxy SUDAH pindah ke $IDLE. Periksa ops/status.sh; kembali dengan ops/rollback.sh kalau perlu" >&2
    fi
    [ -n "$INFO" ] && record deploy failed "${IDLE:-blue}" "$INFO" "gagal: $step${FORCE_REASON:+, --force: $FORCE_REASON}"
  fi
  release_lock
  exit $code
}
trap finish EXIT
trap 'exit 1' INT TERM

# 1. Kunci, dan hanya stage atau production.
take_lock "deploy $WANT"
case "$APP_ENV" in stage|production) ;; *) die "deploy blue-green hanya untuk stage dan production; development memakai npm run dev" ;; esac
[ -n "${APP_ORIGIN:-}" ] || die "isi APP_ORIGIN (alamat publik aplikasi) di $ENV_FILE"
[ -n "${DEPLOY_CHECK_USER:-}" ] && [ -n "${DEPLOY_CHECK_PASSWORD:-}" ] || die "isi DEPLOY_CHECK_USER dan DEPLOY_CHECK_PASSWORD di $ENV_FILE (akun uji singkat, tanpa izin)"
COMMIT=$(git -C "$REPO" rev-parse --verify --quiet "$WANT^{commit}") || die "commit '$WANT' tidak ditemukan"
say "deploy $COMMIT ke $APP_ENV (project $PROJECT)"

# 2. Production: commit ini harus pernah berhasil di stage.
step="cek stage"
if [ "$APP_ENV" = production ]; then
  ok_stage=""
  if [ -n "${STAGE_ENV_FILE:-}" ] && [ -f "$STAGE_ENV_FILE" ]; then
    ok_stage=$(echo "SELECT count(*) FROM deployments WHERE app_env = 'stage' AND action = 'deploy' AND outcome = 'success' AND git_commit = '$COMMIT';" \
      | ENV_FILE="$STAGE_ENV_FILE" sh -c '. "$0"; owner_sql' "$REPO/ops/lib.sh" 2>/dev/null || echo "")
  fi
  if [ "${ok_stage:-0}" -ge 1 ] 2>/dev/null; then say "commit ini pernah berhasil di stage"
  elif [ -n "$FORCE_REASON" ]; then say "PERHATIAN: commit belum pernah berhasil di stage. Dilanjutkan dengan --force: $FORCE_REASON"
  else die "commit ini belum pernah berhasil di stage (STAGE_ENV_FILE=${STAGE_ENV_FILE:-kosong}). Deploy ke stage dulu, atau pakai --force \"alasan\""
  fi
fi

step="build image"
TAG=$(sh "$REPO/scripts/build-images.sh" "$COMMIT" | sed -n 's/^IMAGE_TAG=//p')
[ -n "$TAG" ] || die "build image gagal"
INFO=$(build_info "$TAG")
VERSION=$(printf '%s' "$INFO" | json_get version)
say "image $TAG (versi $VERSION)"

ACTIVE=$(active_slot) || die "proxy tidak menyala atau konfigurasinya tidak dikenal. Jalankan: docker compose --env-file $ENV_FILE up -d"
case "$ACTIVE" in blue|green) IDLE=$(other "$ACTIVE") ;; *) IDLE=blue ;; esac
say "slot aktif: $ACTIVE, versi baru dipasang di: $IDLE"

# 3. Backup terakhir < 26 jam dan arsip WAL sehat. Lalu catat titik pemulihan.
step="cek backup"
age=$(echo "SELECT coalesce(extract(epoch FROM now() - max(occurred_at))::int, -1) FROM system_logs
            WHERE log_class = 'write' AND action = 'job' AND detail->>'job' = 'backup' AND outcome = 'success';" | owner_sql)
wal_bad=$(echo "SELECT coalesce(last_failed_time > coalesce(last_archived_time, '-infinity'), false) FROM pg_stat_archiver;" | owner_sql)
if [ "$age" -lt 0 ] || [ "$age" -gt $((MAX_BACKUP_AGE_H * 3600)) ] || [ "$wal_bad" = t ]; then
  say "backup terakhir terlalu lama atau arsip WAL bermasalah: backup sekarang"
  dc exec -T maintenance sh /db/backup/backup.sh
  wal_bad=$(echo "SELECT coalesce(last_failed_time > coalesce(last_archived_time, '-infinity'), false) FROM pg_stat_archiver;" | owner_sql)
  [ "$wal_bad" = f ] || die "pengarsipan WAL masih gagal. Periksa log db dan folder backup"
else
  say "backup terakhir $((age / 3600)) jam lalu, arsip WAL sehat"
fi
T=$(echo "SELECT to_char(now() AT TIME ZONE '${BACKUP_TZ:-Asia/Jakarta}', 'YYYY-MM-DD HH24:MI:SS');" | owner_sql)
say "titik pemulihan kalau migrasi merusak data: \"$T\" (docker compose run --rm restore periksa \"$T\")"

# 4. Migrasi, memakai file migrasi yang dibawa image.
step="migrasi"
mig=$(mktemp -d "${TMPDIR:-/tmp}/pelacak-migrasi-XXXXXX")
cid=$(docker create "pelacak-api:$TAG"); docker cp -q "$cid:/app/db/migrations" "$mig/" ; docker rm "$cid" >/dev/null
quiet dc run --rm -T -v "$mig/migrations:/db/migrations:ro" migrate || { rm -rf "$mig"; die "migrasi gagal (keluaran di atas)"; }
rm -rf "$mig"
say "migrasi selesai"
pending=$(docker run --rm --entrypoint sh "pelacak-api:$TAG" -c 'ls /app/db/migrations' | \
  while read -r m; do echo "SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM schema_migrations WHERE file = 'migrations/$m') THEN '$m' END;"; done | owner_sql | grep . || true)
[ -z "$pending" ] || die "migrasi belum berjalan: $pending"

# Penyimpanan file bersama dan akun uji singkat (dibuat sekali, tidak pernah diubah dari sini).
step="persiapan slot"
# Label compose: volume ini juga dipasang maintenance (compose.yaml) untuk backup lampiran.
docker volume inspect "$FILES_VOLUME" >/dev/null 2>&1 || docker volume create \
  --label com.docker.compose.project="$PROJECT" --label com.docker.compose.volume=files "$FILES_VOLUME" >/dev/null
docker run --rm -u 0 -v "$FILES_VOLUME:/data/files" --entrypoint chown "pelacak-api:$TAG" node:node /data/files
printf '%s\n' "$DEPLOY_CHECK_PASSWORD" | docker run --rm -i --network "$CORE_NETWORK" \
  -e APP_ENV -e DB_HOST=db -e DB_NAME="${DB_NAME:-pengadaan}" -e APP_DB_PASSWORD -e APP_ORIGIN \
  "pelacak-api:$TAG" node apps/api/dist/cli.js pastikan-akun-cek --username "$DEPLOY_CHECK_USER"

# 5. Nyalakan slot yang menganggur dengan image baru, tanpa worker.
step="menyalakan slot $IDLE"
dcs "$IDLE" stop worker >/dev/null 2>&1 || true
IMAGE_TAG="$TAG" quiet dcs "$IDLE" up -d --no-deps --force-recreate api web

# 6. Tunggu siap, lalu uji singkat langsung ke slot itu.
step="uji slot $IDLE"
cek siap "http://$IDLE-api:3000" "$READY_TIMEOUT"
cek uji "http://$IDLE-api:3000" "http://$IDLE-web:8080" "$VERSION"

# 7. Pindahkan proxy, lalu periksa lewat proxy bahwa versi baru yang melayani.
step="memindahkan proxy"
switch_proxy "$IDLE"
SWITCHED=1
say "proxy dipindah ke $IDLE"
cek lewat "http://proxy:80" "$VERSION" "$IDLE" 30

# 8. Matikan worker lama, nyalakan worker baru.
step="menukar worker"
swap_worker "$ACTIVE" "$IDLE" "$TAG" || die "worker baru tidak memegang kunci dalam 60 detik"
say "worker aktif: $(worker_holders)"

# 9. Catat.
step="mencatat"
record deploy success "$IDLE" "$INFO" "${FORCE_REASON:+--force: $FORCE_REASON}"
say "SELESAI: $APP_ENV menjalankan versi $VERSION ($TAG) di slot $IDLE. Slot $ACTIVE tetap menyala untuk rollback."
