#!/bin/sh
# Bukti:
#  1. Bawaan: maintenance menjadwalkan backup pukul 03:00 WIB (dibaca dari log development).
#  2. Jadwal benar-benar dijalankan: BACKUP_AT diisi 2 menit dari sekarang (WIB), lalu ditunggu sampai backup terjadi.
#  3. Backup yang gagal tercatat di system_logs (job=backup, outcome=failed).
#  4. Zona waktu yang salah membuat maintenance berhenti, bukan diam-diam memakai UTC.
NEXT=$(TZ=Asia/Jakarta date -v+2M '+%H:%M' 2>/dev/null || TZ=Asia/Jakarta date -d '+2 min' '+%H:%M')
UJI_NAMA=jadwal UJI_BACKUP_AT="$NEXT" . "$(dirname "$0")/_proyek.sh"
gagal=0

langkah "1. jadwal bawaan di development (BACKUP_AT kosong = 03:00)"
docker compose --project-directory "$REPO" -f "$REPO/compose.yaml" logs maintenance 2>&1 | grep 'backup berikutnya' | tail -1
grep -q 'BACKUP_AT: "${BACKUP_AT:-03:00}"' "$REPO/compose.yaml" && grep -q 'TZ: ${BACKUP_TZ:-Asia/Jakarta}' "$REPO/compose.yaml" && echo "compose: BACKUP_AT bawaan 03:00, TZ bawaan Asia/Jakarta"

langkah "2. BACKUP_AT=$NEXT WIB: backup harus berjalan sendiri pada jam itu"
dc up -d --wait db >/dev/null 2>&1
dc up -d maintenance >/dev/null 2>&1
i=0; until dc logs maintenance 2>&1 | grep -q 'backup berikutnya'; do i=$((i+1)); [ $i -le 120 ] || break; sleep 1; done
dc logs maintenance 2>&1 | grep -E 'siap dipulihkan|berikutnya' | sed 's/^[^|]*| //'
echo "menunggu sampai $NEXT WIB..."
i=0; until [ "$(dc logs maintenance 2>&1 | grep -c 'siap dipulihkan')" -ge 2 ]; do i=$((i+1)); [ $i -le 240 ] || break; sleep 1; done
dc logs maintenance 2>&1 | grep -E 'siap dipulihkan|berikutnya' | sed 's/^[^|]*| //' | tail -2
jam=$(echo "SELECT to_char(occurred_at AT TIME ZONE 'Asia/Jakarta', 'HH24:MI') FROM system_logs WHERE detail->>'job' = 'backup' AND outcome = 'success' ORDER BY occurred_at DESC LIMIT 1;" | owner_sql)
if [ "$jam" = "$NEXT" ]; then echo "ok   backup terjadwal tercatat sukses pukul $jam WIB"; else echo "GAGAL backup terjadwal: terakhir '$jam', diharapkan $NEXT"; gagal=1; fi

langkah "3. backup gagal (arsip WAL tidak ditunggu: ARCHIVE_TIMEOUT=0) harus tercatat"
kode=0; out=$(dc exec -T -e ARCHIVE_TIMEOUT=0 maintenance sh /db/backup/backup.sh 2>&1) || kode=$?
echo "$out" | tail -2; echo "exit backup.sh: $kode"
[ $kode -ne 0 ] || { echo "GAGAL backup.sh tidak keluar dengan kode gagal"; gagal=1; }
row=$(echo "SELECT outcome || ' | ' || (detail->>'note') FROM system_logs WHERE detail->>'job' = 'backup' ORDER BY occurred_at DESC LIMIT 1;" | owner_sql)
echo "system_logs terakhir: $row"
case "$row" in "failed | mengarsipkan WAL") echo "ok   kegagalan tercatat" ;; *) echo "GAGAL kegagalan tidak tercatat"; gagal=1 ;; esac
ls "$UJI_DIR/backup/development/base" | grep -c '^\.' | sed 's/^/folder sementara yang tertinggal: /'

langkah "4. TZ salah membuat maintenance berhenti"
kode=0; out=$(dc run --rm -T --no-deps -e TZ=Mars/Olympus maintenance 2>&1) || kode=$?
echo "$out" | grep GAGAL
[ $kode -ne 0 ] && echo "ok   exit $kode" || { echo "GAGAL maintenance tetap jalan dengan TZ salah"; gagal=1; }

selesai_uji
if [ $gagal -eq 0 ]; then lepas_uji; else dc stop >/dev/null 2>&1; fi
[ $gagal -eq 0 ] && echo "SEMUA UJI JADWAL BACKUP LULUS" || { echo "ADA UJI JADWAL BACKUP GAGAL"; exit 1; }
