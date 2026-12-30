#!/bin/sh
# Menjalankan migrasi yang belum pernah dijalankan, masing-masing dalam satu transaksi.
# Butuh: PGHOST, PGUSER, PGPASSWORD, PGDATABASE (pemilik database) dan APP_DB_PASSWORD.
set -eu
cd "$(dirname "$0")"
: "${APP_DB_PASSWORD:?APP_DB_PASSWORD belum diisi}"
case "${APP_ENV:-}" in
  development|stage|production) ;;
  *) echo "GAGAL: APP_ENV wajib diisi dengan development, stage, atau production. Nilai sekarang: '${APP_ENV:-}'." >&2; exit 1 ;;
esac

run() { psql -X -q -v ON_ERROR_STOP=1 "$@"; }

run -c "SET client_min_messages = warning; CREATE TABLE IF NOT EXISTS schema_migrations (
  file text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())"

for f in migrations/*.sql; do
  sum=$(sha256sum "$f" | cut -d' ' -f1)
  old=$(run -At -v f="$f" <<'SQL'
SELECT sha256 FROM schema_migrations WHERE file = :'f';
SQL
)
  if [ -z "$old" ]; then
    echo "menjalankan $f"
    printf "INSERT INTO schema_migrations (file, sha256) VALUES ('%s', '%s');\n" "$f" "$sum" | run -1 -o /dev/null -f "$f" -f -
  elif [ "$old" != "$sum" ]; then
    echo "GAGAL: $f sudah pernah dijalankan lalu diubah. Buat file migrasi baru." >&2
    exit 1
  fi
done

# Akun login aplikasi. Password dari environment, tidak disimpan di file migrasi.
run -v pw="$APP_DB_PASSWORD" <<'SQL'
SELECT 'CREATE ROLE app_api LOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_api') \gexec
ALTER ROLE app_api LOGIN PASSWORD :'pw';
SET client_min_messages = warning;
GRANT app_rw TO app_api;
SQL
echo "database siap"
