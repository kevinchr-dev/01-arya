#!/bin/sh
# Mencatat satu baris ke tabel deployments sebagai pemilik database (aplikasi hanya boleh membaca tabel ini).
#   record-deployment.sh <file info build> [catatan]
# Dipakai development (container record-build, sekali per "npm run dev", bukan per hot reload)
# dan nanti oleh ops/deploy.sh.
# Butuh: PGHOST, PGUSER, PGPASSWORD, PGDATABASE (pemilik database), APP_ENV. Slot opsional: SLOT, ACTION, OUTCOME.
set -eu
info_file="${1:?file info build belum diberikan}"
note="${2:-}"
case "${APP_ENV:-}" in
  development|stage|production) ;;
  *) echo "GAGAL: APP_ENV wajib diisi dengan development, stage, atau production. Nilai sekarang: '${APP_ENV:-}'." >&2; exit 1 ;;
esac
[ -f "$info_file" ] || { echo "GAGAL: $info_file tidak ada. Jalankan node scripts/build-info.mjs dulu." >&2; exit 1; }

psql -X -q -v ON_ERROR_STOP=1 -v info="$(cat "$info_file")" -v env="$APP_ENV" -v note="$note" \
  -v slot="${SLOT:-}" -v action="${ACTION:-deploy}" -v outcome="${OUTCOME:-success}" -v who="${DEPLOYED_BY:-$(id -un)}" <<'SQL'
WITH i AS (SELECT :'info'::jsonb AS j)
INSERT INTO deployments (app_env, action, outcome, slot, version, git_commit, built_at, last_migration, deployed_by, note)
SELECT :'env', :'action', :'outcome', nullif(:'slot', ''), j->>'version', j->>'commit', (j->>'builtAt')::timestamptz,
       j->>'lastMigration', :'who',
       nullif(concat_ws(', ', nullif(:'note', ''), CASE WHEN (j->>'dirty')::boolean THEN 'ada perubahan belum di-commit' END), '')
FROM i
-- Info build yang sama tidak dicatat dua kali (mis. "docker compose up" diulang tanpa build baru).
WHERE NOT EXISTS (SELECT 1 FROM deployments d, i WHERE d.git_commit = i.j->>'commit' AND d.built_at = (i.j->>'builtAt')::timestamptz
                  AND d.app_env = :'env' AND d.action = :'action');
SQL
echo "build tercatat di deployments"
