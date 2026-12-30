#!/bin/sh
# Slot aktif, versi dan kesehatan kedua slot, worker, migrasi terakhir, lima deploy terakhir.
. "$(dirname "$0")/lib.sh"
ACTIVE=$(active_slot) || ACTIVE="tidak diketahui (proxy tidak menyala)"
echo "Lingkungan : $APP_ENV (project $PROJECT)"
echo "Slot aktif : $ACTIVE"
for s in blue green; do
  tag=$(slot_tag "$s")
  if [ -z "$tag" ]; then printf '  %-5s : belum pernah dipasang\n' "$s"; continue; fi
  set -- $(cek info "http://$s-api:3000")
  worker=$(docker inspect -f '{{.State.Running}}' "$PROJECT-$s-worker-1" 2>/dev/null || echo false)
  [ "$worker" = true ] && worker=menyala || worker=mati
  mark=""; [ "$s" = "$ACTIVE" ] && mark="  <- menerima pengguna"
  printf '  %-5s : versi %s, image %s, api %s, worker %s%s\n' "$s" "$2" "$tag" "$1" "$worker" "$mark"
done
echo "Kunci worker: $(worker_holders | tr '\n' ' ')"
echo "Migrasi terakhir: $(echo "SELECT regexp_replace(file, '^migrations/|\\.sql$', '', 'g') || ', ' || to_char(applied_at AT TIME ZONE '${BACKUP_TZ:-Asia/Jakarta}', 'YYYY-MM-DD HH24:MI') FROM schema_migrations ORDER BY file DESC LIMIT 1;" | owner_sql)"
echo "Deploy terakhir:"
echo "SELECT to_char(deployed_at AT TIME ZONE '${BACKUP_TZ:-Asia/Jakarta}', 'YYYY-MM-DD HH24:MI:SS') || '  ' || rpad(action, 9) || rpad(outcome, 8)
        || rpad(coalesce(slot, '-'), 6) || rpad(version, 8) || left(git_commit, 7) || coalesce('  ' || note, '')
      FROM deployments ORDER BY deployed_at DESC LIMIT 5;" | owner_sql | sed 's/^/  /'
