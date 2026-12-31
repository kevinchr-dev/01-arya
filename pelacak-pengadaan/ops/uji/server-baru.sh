#!/bin/sh
# Bukti kriteria tahap 7: server baru bisa dipulihkan ke detik tertentu hanya dari folder backup, termasuk
# lampirannya, dengan mengikuti docs/PANDUAN.md ("Memulihkan di server baru").
#
# Server A berjalan, membuat data dan lampiran, mengirim salinan ke lokasi di luar server (folder lokal sebagai
# pengganti). Server B dibuat dari nol: hanya .env yang sama dan salinan dari luar server. Database dan lampiran
# B harus sama dengan A pada detik T; yang dibuat sesudah T tidak ada.
UJI_NAMA=baru . "$(dirname "$0")/_proyek.sh"
# Folder backup dan lokasi luar server berupa volume Docker (lihat compose.disk-linux.yaml).
export UJI_OFFSITE_VOLUME="${PROJECT}-offsite"
docker volume create "$UJI_OFFSITE_VOLUME" >/dev/null
docker run --rm -v "$UJI_OFFSITE_VOLUME:/offsite" --entrypoint chown postgres:18 postgres:postgres /offsite
cat >> "$ENV_FILE" <<ENV
OFFSITE_REPOSITORY=/offsite/pelacak
OFFSITE_PASSWORD=$(openssl rand -hex 16)
ENV
DISK="$REPO/ops/uji/compose.disk-linux.yaml"
dc() { docker compose --project-directory "$REPO" -f "$REPO/compose.yaml" -f "$DISK" --env-file "$ENV_FILE" -p "$PROJECT" "$@"; }
owner_sql() { dc exec -T db sh -c 'psql -X -q -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'; }
# Menjalankan perintah sh di dalam volume backup sebuah project: di_backup <project> '<perintah>' (folder = /b).
di_backup() { docker run --rm -v "${1}_backup:/b" --entrypoint sh postgres:18 -c "$2"; }
clean() { grep -v -E 'Container|Creating|Created|Starting|Started|Waiting|Healthy|Running|Network|Volume|Built|Building|naming to|exporting|resolving|DONE|load|transferring|\[\+\]|^#|=>' || true; }
gagal() {
  echo "GAGAL: $*"; selesai_uji
  [ -z "${B_PROJECT:-}" ] || echo "Project server B: $B_PROJECT ($(cara_lepas "$B_PROJECT"))"
  exit 1
}
tx() { printf "BEGIN; SELECT set_config('app.request_id', gen_random_uuid()::text, true), set_config('app.user_id', '%s', true) \\\\g /dev/null\n%s\nCOMMIT;\n" "${UID_UJI:-}" "$1" | owner_sql; }

# Menulis file acak ke volume lampiran server A, mencetak "kunci sha256 ukuran".
tulis_file() {
  key="2026/12/$(openssl rand -hex 16)"
  docker run --rm -u 1000 -v "${PROJECT}_files:/data/files" --entrypoint sh postgres:18 -c \
    "mkdir -p /data/files/2026/12 && head -c 70000 /dev/urandom > /data/files/$key && printf '%s %s %s' $key \$(sha256sum /data/files/$key | cut -d' ' -f1) \$(stat -c %s /data/files/$key)"
}
lampiran() {  # <event> <nama> -> mencetak kunci
  set -- "$1" "$2" $(tulis_file)
  tx "INSERT INTO attachments (event_id, file_name, storage_key, mime_type, size_bytes, sha256)
      VALUES ('$1', '$2', '$3', 'application/octet-stream', $5, '$4');" >/dev/null
  echo "$3 $4"
}
tunggu_backup() {  # <path di folder backup> <ada|hilang>, server A
  i=0
  while :; do
    if [ "$2" = ada ]; then di_backup "$PROJECT" "test -e /b/$1" && return 0; else di_backup "$PROJECT" "test -e /b/$1" || return 0; fi
    i=$((i + 1)); [ $i -le 75 ] || return 1; sleep 1
  done
}

langkah "SERVER A: db, migrate, maintenance (image backup dengan restic dibangun bila belum ada)"
dc build -q maintenance 2>&1 | clean || true
# Folder lampiran dibuat dan dimiliki user aplikasi, seperti yang dilakukan ops/deploy.sh.
docker volume create --label com.docker.compose.project="$PROJECT" --label com.docker.compose.volume=files "${PROJECT}_files" >/dev/null
docker run --rm -v "${PROJECT}_files:/data/files" --entrypoint chown postgres:18 1000:1000 /data/files
dc up -d --wait db >/dev/null 2>&1
dc up -d maintenance >/dev/null 2>&1
i=0; until di_backup "$PROJECT" 'ls /b/base/*.siap' >/dev/null 2>&1; do i=$((i+1)); [ $i -le 180 ] || { dc logs maintenance | tail; gagal "backup pertama tidak siap"; }; sleep 1; done
dc logs maintenance 2>&1 | grep -E 'siap dipulihkan' | tail -1

langkah "data dan lampiran sebelum T"
UID_UJI=$(tx "INSERT INTO users (name, username, password_hash) VALUES ('Uji Pulih', 'uji-pulih', 'x') RETURNING id;")
EV=$(tx "WITH j AS (INSERT INTO projects (name, priority_id, priority_reason, pic_id)
          SELECT 'Project server baru', id, CASE WHEN requires_reason THEN 'uji' END, '$UID_UJI' FROM priorities ORDER BY level DESC LIMIT 1 RETURNING id),
     k AS (INSERT INTO packages (project_id, package_type_id, workflow_id, name)
          SELECT j.id, (SELECT id FROM package_types ORDER BY id LIMIT 1), (SELECT id FROM workflows ORDER BY id LIMIT 1), 'Barang' FROM j RETURNING id, project_id)
     INSERT INTO project_events (project_id, package_id, event_type, occurred_at, summary)
     SELECT project_id, id, 'created', now(), 'Project dibuat' FROM k RETURNING id;")
[ -n "$EV" ] || gagal "data contoh tidak bisa dibuat"
tx "INSERT INTO vendors (name) VALUES ('CV Sebelum T');" >/dev/null
set -- $(lampiran "$EV" "penawaran.pdf"); K1=$1; S1=$2
set -- $(lampiran "$EV" "salah-unggah.png"); K3=$1
echo "lampiran 1: $K1"
tunggu_backup "lampiran/$K1" ada || gagal "lampiran 1 tidak masuk backup dalam 150 detik"
tunggu_backup "lampiran/$K3" ada || gagal "lampiran 3 tidak masuk backup"
echo "keduanya sudah ada di folder backup"

langkah "isi lampiran 3 dihapus (attachment.redact): ikut hilang dari backup"
tx "INSERT INTO attachment_redactions (attachment_id, reason) SELECT id, 'Data pribadi' FROM attachments WHERE storage_key = '$K3';" >/dev/null
docker run --rm -v "${PROJECT}_files:/data/files" --entrypoint rm postgres:18 -f "/data/files/$K3"
tunggu_backup "lampiran/$K3" hilang || gagal "lampiran yang dihapus isinya masih ada di backup"
echo "lampiran 3 sudah tidak ada di backup"

sleep 2
T=$(TZ=Asia/Jakarta date '+%Y-%m-%d %H:%M:%S')
echo "waktu T = $T (WIB)"
sleep 2

langkah "sesudah T: vendor baru dan lampiran 2 (tidak boleh ada di server B)"
tx "INSERT INTO vendors (name) VALUES ('PT Sesudah T');" >/dev/null
set -- $(lampiran "$EV" "sesudah.pdf"); K2=$1
tunggu_backup "lampiran/$K2" ada || gagal "lampiran 2 tidak masuk backup"
# Satu transaksi dulu, supaya segmen WAL yang ditutup pasti berisi sesuatu (seperti restore.sh).
wal=$(printf 'SELECT pg_current_xact_id() \\g /dev/null\nSELECT pg_walfile_name(pg_switch_wal());\n' | owner_sql)
tunggu_backup "wal/$wal.gz" ada || gagal "WAL $wal tidak masuk arsip"

langkah "salinan di luar server (restic)"
dc exec -T maintenance sh /db/backup/offsite.sh 2>&1 | tail -2
dc run --rm -T offsite daftar 2>&1 | clean | tail -4
echo "SELECT outcome, detail->>'note' FROM system_logs WHERE detail->>'job' = 'offsite' ORDER BY occurred_at DESC LIMIT 1;" | owner_sql
echo "SELECT outcome FROM system_logs WHERE detail->>'job' = 'offsite' ORDER BY occurred_at DESC LIMIT 1;" | owner_sql | grep -qx success || gagal "salinan di luar server tidak berhasil"
dc stop >/dev/null 2>&1
echo "server A dimatikan. Server B hanya mendapat .env yang sama dan lokasi luar server ($UJI_OFFSITE_VOLUME)"

# ---------------------------------------------------------------- server B
B_DIR="$UJI_DIR/server-b"; mkdir -p "$B_DIR"
B_ENV="$B_DIR/.env"
B_PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
sed -e "s|^BACKUP_PATH=.*|BACKUP_PATH=$B_DIR/backup|" -e "s|^DB_PORT=.*|DB_PORT=$B_PORT|" "$ENV_FILE" > "$B_ENV"
B_PROJECT="${PROJECT}-b"
dcb() { docker compose --project-directory "$REPO" -f "$REPO/compose.yaml" -f "$DISK" --env-file "$B_ENV" -p "$B_PROJECT" "$@"; }

langkah "SERVER B, langkah 1: siapkan folder (init), tanpa menyalakan database"
dcb run --rm -T init 2>&1 | clean
docker volume create --label com.docker.compose.project="$B_PROJECT" --label com.docker.compose.volume=files "${B_PROJECT}_files" >/dev/null
docker run --rm -v "${B_PROJECT}_files:/data/files" --entrypoint chown postgres:18 1000:1000 /data/files

langkah "langkah 2: ambil salinan terbaru dari luar server"
dcb run --rm -T offsite ambil 2>&1 | clean | tail -3
di_backup "$B_PROJECT" 'ls /b/base/*.siap' >/dev/null 2>&1 || gagal "salinan tidak berisi backup yang siap"

langkah "langkah 3: rentang, lalu terapkan T"
dcb run --rm -T restore rentang 2>&1 | clean
dcb run --rm -T --no-deps -e YA="$T" restore terapkan "$T" 2>&1 | clean

langkah "langkah 4: nyalakan database, kembalikan lampiran, nyalakan maintenance"
dcb up -d --wait db >/dev/null 2>&1
dcb run --rm -T restore-files 2>&1 | clean
dcb up -d maintenance >/dev/null 2>&1

langkah "periksa: isi server B = server A pada detik T"
b_sql() { dcb exec -T db sh -c 'psql -X -q -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'; }
vendors=$(echo "SELECT name FROM vendors WHERE name LIKE '%T' ORDER BY name;" | b_sql)
echo "vendor: $vendors"
[ "$vendors" = "CV Sebelum T" ] || gagal "vendor tidak sesuai detik T"
refs=$(echo "SELECT storage_key FROM attachments ORDER BY storage_key;" | b_sql)
echo "$refs" | grep -qx "$K1" || gagal "lampiran 1 tidak tercatat"
echo "$refs" | grep -qx "$K2" && gagal "lampiran 2 (sesudah T) ikut tercatat"
got=$(docker run --rm -v "${B_PROJECT}_files:/data/files:ro" --entrypoint sha256sum postgres:18 "/data/files/$K1" | cut -d' ' -f1)
[ "$got" = "$S1" ] || gagal "isi lampiran 1 di server B berbeda"
echo "lampiran 1 utuh di server B (sha256 sama)"
docker run --rm -v "${B_PROJECT}_files:/data/files:ro" --entrypoint test postgres:18 ! -e "/data/files/$K3" || gagal "lampiran yang dihapus isinya muncul lagi"
echo "lampiran yang dihapus isinya tidak muncul lagi"
red=$(echo "SELECT count(*) FROM attachment_redactions;" | b_sql)
[ "$red" = 1 ] || gagal "catatan penghapusan isi tidak ada"

langkah "backup pertama di server B (termasuk pemeriksaan lampiran)"
dcb exec -T maintenance sh /db/backup/backup.sh 2>&1 | tail -2
n=$(di_backup "$B_PROJECT" 'ls /b/base/*.siap | wc -l' | tr -d ' ')
[ "$n" -ge 2 ] || gagal "backup di server B tidak siap"
di_backup "$B_PROJECT" 'cat /b/riwayat-restore.log'
echo "LULUS: server B dipulihkan ke $T dari salinan di luar server, database dan lampiran sesuai"
selesai_uji
lepas_uji "$B_PROJECT"
echo "Volume luar server $UJI_OFFSITE_VOLUME dibiarkan."
