#!/bin/sh
# Membangun image api dan web. Tag = versi dan commit pendek, tidak pernah "latest",
# supaya blue dan green selalu jelas menjalankan build yang mana.
#   sh scripts/build-images.sh            -> dari isi folder sekarang (boleh ada perubahan belum di-commit)
#   sh scripts/build-images.sh <commit>   -> dari commit itu persis (git worktree sementara); dipakai ops/deploy.sh.
#                                            Kalau image dengan tag itu sudah ada, tidak dibangun ulang.
# Baris terakhir keluaran: IMAGE_TAG=<tag>
set -eu
cd "$(dirname "$0")/.."
# Server hanya butuh Docker dan git (docs/PANDUAN.md): Node dijalankan di container, bukan di host.
NODE_IMAGE=node:26-slim
json_version() { docker run --rm -i "$NODE_IMAGE" node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).version))"; }
src=.
cleanup() { :; }
if [ -n "${1:-}" ]; then
  commit=$(git rev-parse --verify --quiet "$1^{commit}") || { echo "GAGAL: commit '$1' tidak ditemukan di repo ini" >&2; exit 1; }
  sub=$(git rev-parse --show-prefix)            # pelacak-pengadaan/ kalau akar git di atasnya
  root=$(git rev-parse --show-toplevel)
  version=$(git show "$commit:${sub}package.json" | json_version)
  TAG="$version-$(printf %s "$commit" | cut -c1-7)"
  if docker image inspect "pelacak-api:$TAG" >/dev/null 2>&1 && docker image inspect "pelacak-web:$TAG" >/dev/null 2>&1; then
    echo "image $TAG sudah ada, tidak dibangun ulang"
    echo "IMAGE_TAG=$TAG"; exit 0
  fi
  wt=$(mktemp -d "${TMPDIR:-/tmp}/pelacak-build-XXXXXX")
  git -C "$root" worktree add --detach --quiet "$wt/src" "$commit"
  cleanup() { cd "$root"; git -C "$root" worktree remove --force "$wt/src" 2>/dev/null || true; rm -rf "$wt"; }
  trap cleanup EXIT
  src="$wt/src/$sub"
fi
cd "$src"
# Info build, sama dengan isi .build-info.json dari scripts/build-info.mjs (development).
VERSION=$(json_version < package.json)
GIT_COMMIT=$(git rev-parse HEAD 2>/dev/null || true)
printf %s "$GIT_COMMIT" | grep -Eq '^[0-9a-f]{40}$' || GIT_COMMIT=0000000000000000000000000000000000000000
GIT_BRANCH=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo tanpa-git)
BUILT_AT=$(date -u +%Y-%m-%dT%H:%M:%SZ)
LAST_MIGRATION=$(ls db/migrations | grep '\.sql$' | sort | tail -1 | sed 's/\.sql$//')
if [ -n "$(git status --porcelain -- . 2>/dev/null)" ]; then DIRTY=true; else DIRTY=false; fi
[ -n "$VERSION" ] || { echo "GAGAL: versi tidak terbaca dari package.json" >&2; exit 1; }
TAG="${VERSION}-$(printf %s "$GIT_COMMIT" | cut -c1-7)"
for app in api web; do
  docker build -q -f "apps/$app/Dockerfile" -t "pelacak-$app:$TAG" \
    --build-arg VERSION="$VERSION" --build-arg GIT_COMMIT="$GIT_COMMIT" --build-arg GIT_BRANCH="$GIT_BRANCH" \
    --build-arg BUILT_AT="$BUILT_AT" --build-arg LAST_MIGRATION="$LAST_MIGRATION" --build-arg DIRTY="$DIRTY" . >/dev/null
  echo "image pelacak-$app:$TAG dibangun"
done
echo "IMAGE_TAG=$TAG"
