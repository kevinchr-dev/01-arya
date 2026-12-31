#!/bin/sh
# Salinan folder backup (database + WAL + lampiran) di luar server, lewat restic: terenkripsi, hanya mengirim
# yang berubah. Dijalankan maintenance setelah backup harian dan setiap jam.
#
#   offsite.sh            kirim salinan terbaru, lalu buang salinan yang lebih tua dari BACKUP_KEEP_DAYS hari
#   offsite.sh daftar     daftar salinan yang tersedia
#   offsite.sh ambil      SERVER BARU: ambil salinan terbaru ke folder backup (harus kosong). Lihat docs/PANDUAN.md
#
# OFFSITE_REPOSITORY kosong = belum diatur: tidak ada yang dikirim, hanya diingatkan di log.
# Lokasinya bisa folder (disk lain/NFS), sftp:user@host:/path, atau s3:https://host/bucket (lihat dokumentasi restic).
# OFFSITE_PASSWORD wajib: tanpa password ini salinannya tidak bisa dibuka. Simpan juga di luar server.
set -eu
. "$(dirname "$0")/lib.sh"
KEEP="${BACKUP_KEEP_DAYS:-14}"
HOST="pelacak-${APP_ENV:-}"
cmd="${1:-kirim}"

record() {
  live -v outcome="$1" -v note="$2" <<'SQL' || say "tidak bisa mencatat hasil salinan ke database" >&2
INSERT INTO system_logs (log_class, source, action, outcome, detail)
VALUES ('write', 'worker', 'job', :'outcome', jsonb_build_object('job', 'offsite', 'note', :'note'));
SQL
}

if [ -z "${OFFSITE_REPOSITORY:-}" ]; then
  [ "$cmd" = kirim ] && { say "salinan di luar server belum diatur (OFFSITE_REPOSITORY kosong)"; exit 0; }
  die "OFFSITE_REPOSITORY belum diisi"
fi
[ -n "${OFFSITE_PASSWORD:-}" ] || die "OFFSITE_PASSWORD wajib diisi"
export RESTIC_REPOSITORY="$OFFSITE_REPOSITORY" RESTIC_PASSWORD="$OFFSITE_PASSWORD"
export RESTIC_CACHE_DIR="${RESTIC_CACHE_DIR:-/tmp/restic-cache}"
# Bind mount Docker Desktop (macOS) mengubah baca yang disela sinyal preemption Go menjadi EIO. Di Linux tidak
# berpengaruh. Snapshot yang tetap tidak lengkap diulang di bawah.
export GODEBUG="${GODEBUG:-asyncpreemptoff=1}"

case "$cmd" in
  daftar)
    restic snapshots --host "$HOST"
    exit 0 ;;
  ambil)
    # Folder kosong yang dibuat init (base, wal) boleh ada; file apa pun berarti ini bukan server baru.
    [ -z "$(find "$BACKUP_DIR" -type f 2>/dev/null | head -1)" ] || die "folder backup $BACKUP_DIR sudah berisi file. Ambil hanya ke server baru"
    # Path di dalam salinan selalu /backup (titik pasang di container maintenance).
    restic restore latest --host "$HOST" --target / --include /backup
    say "salinan terbaru diambil ke $BACKUP_DIR. Lanjutkan dengan langkah pemulihan di docs/PANDUAN.md"
    exit 0 ;;
  kirim) ;;
  *) sed -n '2,10p' "$0"; exit 2 ;;
esac

step="membuka repository"
fail() { say "GAGAL: salinan di luar server, tahap: $step" >&2; record failed "$step"; exit 1; }
restic cat config >/dev/null 2>&1 || { step="membuat repository"; restic init >/dev/null || fail; }
exec 8> "$BACKUP_DIR/.offsite.lock"
flock -n 8 || { say "salinan lain sedang berjalan"; exit 0; }
step="mengirim"
# .lock dan nama sementara tidak perlu dikirim. Isinya dibaca apa adanya: backup dasar baru dianggap ada
# kalau file .siap-nya ikut, dan file WAL tidak pernah berubah.
# Kode 3 = ada file yang tidak terbaca, snapshot tidak lengkap: diulang. Yang sudah terkirim tidak dikirim lagi.
try=1
while :; do
  code=0
  out=$(restic backup --host "$HOST" --tag pelacak --exclude "$BACKUP_DIR/.lock" --exclude "$BACKUP_DIR/.offsite.lock" \
    --exclude '*.sebagian' --exclude "$BACKUP_DIR/base/.*" "$BACKUP_DIR" 2>&1) || code=$?
  [ $code -eq 0 ] && break
  if [ $code -ne 3 ] || [ $try -ge 5 ]; then echo "$out" | tail -5 >&2; step="mengirim (percobaan $try)"; fail; fi
  try=$((try + 1))
done
added=$(echo "$out" | sed -n 's/^Added to the repository: \(.*\)$/\1/p' | head -1)
step="membuang salinan lama"
restic forget --host "$HOST" --keep-within "${KEEP}d" --prune >/dev/null 2>&1 || fail
step="memeriksa repository"
restic check >/dev/null 2>&1 || fail
record success "terkirim ${added:-0 B}"
say "salinan di luar server diperbarui (${added:-0 B} baru)"
