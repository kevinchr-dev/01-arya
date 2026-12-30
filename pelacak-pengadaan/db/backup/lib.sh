# Fungsi bersama backup.sh dan restore.sh.
BACKUP_DIR="${BACKUP_DIR:-/backup}"
WORK_DIR="${WORK_DIR:-/tmp/pulih}"
SCRATCH_PORT="${SCRATCH_PORT:-55432}"

say() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }
die() { say "GAGAL: $*" >&2; exit 1; }
live() { psql -X -q -At -v ON_ERROR_STOP=1 "$@"; }
scratch() { PGHOST="$WORK_DIR" PGPORT="$SCRATCH_PORT" PGPASSWORD='' psql -X -q -At -v ON_ERROR_STOP=1 "$@"; }

# prepare_restore <folder base> <folder tujuan> <waktu target, boleh kosong> <pause|promote>
prepare_restore() {
  mkdir -p "$2" && chmod 700 "$2" && cp -a "$1/." "$2/"
  # WAL di base cukup untuk membuatnya konsisten; sisanya diambil dari arsip.
  rm -f "$2/postmaster.pid"
  # Backup yang dibuat setelah sebuah pemulihan masih membawa target lamanya. Buang dulu.
  sed -i '/^restore_command *=/d; /^recovery_target/d' "$2/postgresql.auto.conf"
  {
    echo
    echo "restore_command = 'gzip -dc \"$BACKUP_DIR/wal/%f.gz\" > \"%p\"'"
    echo "recovery_target_timeline = '${TIMELINE:-latest}'"
    if [ -n "$3" ]; then
      echo "recovery_target_time = '$3'"
      echo "recovery_target_inclusive = on"
      echo "recovery_target_action = '$4'"
    fi
  } >> "$2/postgresql.auto.conf"
  touch "$2/recovery.signal"
}

# Menyalakan hasil pemulihan sebagai server terpisah. Tidak menulis ke arsip dan tidak bisa dihubungi dari luar.
start_scratch() {
  pg_ctl -D "$WORK_DIR/data" -l "$WORK_DIR/log" -w -t "${RECOVERY_TIMEOUT:-3600}" \
    -o "-p $SCRATCH_PORT -k $WORK_DIR -c listen_addresses= -c archive_mode=off -c hba_file=$WORK_DIR/hba -c ssl=off" start >/dev/null 2>&1
}
# Menunggu sampai semua WAL yang diperlukan selesai diputar. Gagal kalau server berhenti di tengah jalan,
# misalnya karena arsip habis sebelum waktu target.
wait_recovered() {
  i=0
  while :; do
    state=$(scratch -c "SELECT CASE WHEN NOT pg_is_in_recovery() THEN 'selesai' ELSE pg_get_wal_replay_pause_state() END" 2>/dev/null) || state=mati
    case "$state" in
      selesai|paused) return 0 ;;
      mati) pg_ctl -D "$WORK_DIR/data" status >/dev/null 2>&1 || return 1 ;;
    esac
    i=$((i + 1)); [ $i -le "${RECOVERY_TIMEOUT:-3600}" ] || return 1
    sleep 1
  done
}
stop_scratch() {
  if [ -d "$WORK_DIR/data" ]; then pg_ctl -D "$WORK_DIR/data" -m immediate stop >/dev/null 2>&1 || true; fi
  rm -rf "$WORK_DIR"
}
new_scratch() { stop_scratch; mkdir -p "$WORK_DIR" && chmod 700 "$WORK_DIR" && echo "local all all trust" > "$WORK_DIR/hba"; }

# Membaca seluruh isi database hasil pemulihan. Halaman yang rusak akan ketahuan lewat checksum.
read_everything() {
  scratch <<'SQL'
DO $$ DECLARE t regclass; BEGIN
  FOR t IN SELECT oid FROM pg_class WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace LOOP
    EXECUTE format('COPY (SELECT * FROM %s) TO %L', t, '/dev/null');
  END LOOP;
END $$;
SQL
}
