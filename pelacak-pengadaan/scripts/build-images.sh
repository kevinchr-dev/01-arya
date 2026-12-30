#!/bin/sh
# Membangun image api dan web. Tag = versi dan commit pendek, tidak pernah "latest",
# supaya blue dan green selalu jelas menjalankan build yang mana.
#   sh scripts/build-images.sh          -> pelacak-api:0.1.0-abc1234, pelacak-web:0.1.0-abc1234
set -eu
cd "$(dirname "$0")/.."
eval "$(node scripts/build-info.mjs --print)"
TAG="${VERSION}-$(printf %s "$GIT_COMMIT" | cut -c1-7)"
for app in api web; do
  docker build -f "apps/$app/Dockerfile" -t "pelacak-$app:$TAG" \
    --build-arg VERSION="$VERSION" --build-arg GIT_COMMIT="$GIT_COMMIT" --build-arg GIT_BRANCH="$GIT_BRANCH" \
    --build-arg BUILT_AT="$BUILT_AT" --build-arg LAST_MIGRATION="$LAST_MIGRATION" --build-arg DIRTY="$DIRTY" .
done
echo "IMAGE_TAG=$TAG"
