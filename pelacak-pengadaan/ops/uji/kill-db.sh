#!/bin/sh
# Bukti: "docker kill" di tengah transaksi tidak merusak data.
# Transaksi yang sudah COMMIT tetap ada; transaksi yang masih terbuka hilang seluruhnya.
UJI_NAMA=kill . "$(dirname "$0")/_proyek.sh"

langkah "menyalakan database uji"
dc up -d --wait db >/dev/null 2>&1 || dc up -d --wait db
dc run --rm migrate | tail -1

langkah "transaksi 1: vendor dibuat lalu COMMIT"
printf "BEGIN; SELECT set_config('app.request_id', gen_random_uuid()::text, true);
INSERT INTO vendors (name) VALUES ('Vendor sudah commit'); COMMIT;\n" | api_sql
echo "transaksi 1 selesai"

langkah "transaksi 2: vendor dibuat, belum COMMIT, lalu database dibunuh"
( printf "BEGIN; SELECT set_config('app.request_id', gen_random_uuid()::text, true);
INSERT INTO vendors (name) VALUES ('Vendor belum commit'); SELECT pg_sleep(60); COMMIT;\n" | api_sql >/dev/null 2>&1 ) &
for i in $(seq 1 20); do
  n=$(echo "SELECT count(*) FROM pg_stat_activity WHERE state = 'active' AND query LIKE '%pg_sleep(60)%' AND pid <> pg_backend_pid();" | owner_sql)
  [ "$n" = "1" ] && break; sleep 0.5
done
echo "transaksi 2 sedang berjalan: $n"
dc kill db >/dev/null 2>&1
echo "docker kill db: selesai"
wait 2>/dev/null || true

langkah "menyalakan database lagi"
dc up -d --wait db >/dev/null 2>&1 || dc up -d --wait db
hasil=$(echo "SELECT name FROM vendors WHERE name LIKE 'Vendor %commit' ORDER BY name;" | api_sql)
echo "$hasil"
echo "$(dc logs db 2>&1 | grep -E 'database system was interrupted|redo done|ready to accept' | tail -3)"

if [ "$hasil" = "Vendor sudah commit" ]; then
  echo "LULUS: transaksi yang COMMIT ada, transaksi yang terbuka tidak tersimpan sama sekali"
  selesai_uji; dc stop >/dev/null 2>&1
else
  echo "GAGAL: isi tabel tidak sesuai"; selesai_uji; exit 1
fi
