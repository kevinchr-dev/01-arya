#!/bin/sh
# Bukti tahap 2 (docs/RENCANA.md), di salinan repo dan project compose terpisah dengan APP_ENV=stage:
#  1. deploy blue -> green selagi ada request terus-menerus: tidak ada satu pun yang gagal,
#     termasuk request lambat (tertahan >= 20 detik) dan unggahan 20 MB yang sedang berjalan saat proxy pindah
#  2. versi yang sengaja dirusak berhenti sebelum proxy pindah; pengguna tetap di versi lama
#  3. rollback mengembalikan versi lama; sesi yang sama tetap berlaku (tidak login ulang)
#  4. dua deploy bersamaan: yang kedua ditolak
#  5. hanya satu worker yang memegang kunci, sebelum, selama, dan sesudah deploy (diambil sampel terus)
#  6. ops/status.sh dan tabel deployments sesuai dengan yang terjadi
# Plus: production menolak commit yang belum pernah berhasil di stage.
# Skrip server (deploy, rollback, status, build image) dijalankan tanpa Node di host, seperti di server
# yang hanya punya Docker dan git (docs/PANDUAN.md bagian A): `node` di PATH-nya langsung gagal.
# Commit uji: A (versi asli), B (versi naik), C (B + API sengaja dirusak).
set -eu
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
# Path asli tanpa symlink (macOS: /var -> /private/var); Docker Desktop tidak mengikutinya untuk bind mount.
UJI_DIR="$(cd "$(mktemp -d "${TMPDIR:-/tmp}/pelacak-bg-XXXXXX")" && pwd -P)"
DIR="$UJI_DIR/repo"; STAMP=$(date +%Y%m%d%H%M%S)
PROJECT="pelacak-uji-bg-$STAMP"
mkdir -p "$UJI_DIR/tanpa-node"
printf '#!/bin/sh\necho "GAGAL: skrip server memanggil node di host" >&2\nexit 127\n' > "$UJI_DIR/tanpa-node/node"
chmod +x "$UJI_DIR/tanpa-node/node"
# Dipakai sebagai PATH="$TANPA_NODE" sh ... (bukan fungsi: penugasan di depan fungsi tertinggal sesudahnya di sh).
TANPA_NODE="$UJI_DIR/tanpa-node:$PATH"
port() { python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])'; }
langkah() { printf '\n== %s\n' "$*"; }
gagal=0
ok()   { echo "ok    $*"; }
salah() { echo "GAGAL $*"; gagal=1; }
cek_sama() { if [ "$2" = "$3" ]; then ok "$1: $2"; else salah "$1: dapat '$2', seharusnya '$3'"; fi; }

langkah "salinan repo dan tiga commit uji di $DIR"
mkdir -p "$DIR"
(cd "$REPO" && git ls-files -co --exclude-standard -z . | xargs -0 -I{} sh -c '[ -e "{}" ] && echo "{}"' | rsync -a --files-from=- ./ "$DIR/")
cd "$DIR"
git init -q -b main . && git add -A && git -c user.name=uji -c user.email=uji@contoh.invalid commit -q -m "A: versi asli"
A=$(git rev-parse HEAD); VA=$(node -p "require('./package.json').version")
node -e "const f='package.json',p=JSON.parse(require('fs').readFileSync(f));p.version='9.9.1';require('fs').writeFileSync(f,JSON.stringify(p,null,2)+'\n')"
git add -A && git -c user.name=uji -c user.email=uji@contoh.invalid commit -q -m "B: versi naik"; B=$(git rev-parse HEAD); VB=9.9.1
node -e "const f='package.json',p=JSON.parse(require('fs').readFileSync(f));p.version='9.9.2';require('fs').writeFileSync(f,JSON.stringify(p,null,2)+'\n')"
printf '\n// Versi rusak untuk uji: API berhenti sebelum siap.\nthrow new Error("versi rusak untuk uji");\n' >> apps/api/src/main.ts
git add -A && git -c user.name=uji -c user.email=uji@contoh.invalid commit -q -m "C: API rusak"; C=$(git rev-parse HEAD)
git checkout -q "$A"
echo "A=$A ($VA)  B=$B ($VB)  C=$C (9.9.2, rusak)"

langkah ".env stage untuk uji"
PROXY_PORT=$(port)
# APP_ORIGIN memakai wildcard: request uji datang dari satu subdomain, cek-deploy dari subdomain lain.
BASE="http://127.0.0.1:$PROXY_PORT"; ORIGIN="https://app.pengadaan.uji"
CEK_PW="cek-$(openssl rand -hex 12)"; ADMIN_PW="admin-$(openssl rand -hex 12)"
cat > .env <<ENV
APP_ENV=stage
COMPOSE_PROJECT_NAME=$PROJECT
COMPOSE_PROFILES=bluegreen
DB_NAME=pengadaan
DB_OWNER=pengadaan_owner
DB_OWNER_PASSWORD=$(openssl rand -hex 16)
APP_DB_PASSWORD=$(openssl rand -hex 16)
DB_PORT=$(port)
BACKUP_AT=03:00
BACKUP_TZ=Asia/Jakarta
BACKUP_KEEP_DAYS=14
BACKUP_PATH=$UJI_DIR/backup
PROXY_BIND=127.0.0.1
PROXY_PORT=$PROXY_PORT
APP_ORIGIN=https://*.pengadaan.uji
TRUST_PROXY=1
DEPLOY_CHECK_USER=cek-deploy
DEPLOY_CHECK_PASSWORD=$CEK_PW
ENV
grep -v PASSWORD .env
dc() { docker compose --env-file .env -p "$PROJECT" "$@"; }
owner_sql() { dc exec -T db sh -c 'psql -X -q -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'; }

langkah "compose.yaml: db, migrate, maintenance, proxy"
dc up -d --wait db >/dev/null 2>&1; dc up -d maintenance proxy >/dev/null 2>&1
i=0; until ls "$UJI_DIR"/backup/stage/base/*.siap >/dev/null 2>&1; do i=$((i+1)); [ $i -le 180 ] || { salah "backup pertama tidak siap"; exit 1; }; sleep 1; done
belum=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/"); cek_sama "proxy sebelum deploy pertama" "$belum" 503

# Sampel kunci worker dan container worker yang menyala, setiap ~0,5 detik, sepanjang uji.
SAMPLES="$UJI_DIR/sampel-worker.txt"; : > "$SAMPLES"
( while [ ! -f "$UJI_DIR/stop-sampel" ]; do
    h=$(echo "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND classid = 0 AND objid = 72701001 AND granted;" | owner_sql 2>/dev/null || echo "?")
    c=$(docker ps --format '{{.Names}}' | grep -c "^$PROJECT-.*-worker-1\$" || true)
    echo "$(date +%s) $h $c" >> "$SAMPLES"; sleep 0.5
  done ) &
SAMPLER=$!

langkah "deploy A (pertama) -> blue"
PATH="$TANPA_NODE" sh ops/deploy.sh "$A" 2>&1 | sed 's/^/  | /'
printf '%s\n' "$ADMIN_PW" | docker exec -i "$PROJECT-blue-api-1" node apps/api/dist/cli.js buat-admin --username admin --nama "Admin Uji" | sed 's/^/  | /'
SESI=$(node ops/uji/http.mjs login "$BASE" "$ORIGIN" admin "$ADMIN_PW")
cek_sama "GET /api/auth/me lewat proxy" "$(node ops/uji/http.mjs me "$BASE" "$SESI")" "200 $VA blue"

langkah "image B dibangun dulu (supaya deploy berlangsung saat request lambat masih berjalan)"
PATH="$TANPA_NODE" sh scripts/build-images.sh "$B" | tail -1

langkah "1. deploy B -> green, selagi beban terus-menerus dan satu request lambat"
rm -f "$UJI_DIR/stop1"
node ops/uji/http.mjs beban "$BASE" "$SESI" "$UJI_DIR/stop1" "$UJI_DIR/beban1.json" &
BEBAN=$!
# Request lambat: logout yang menunggu baris sesinya dikunci 40 detik oleh transaksi lain.
LAMBAT_SESI=$(node ops/uji/http.mjs login "$BASE" "$ORIGIN" cek-deploy "$CEK_PW")
sid=$(echo "SELECT id FROM sessions WHERE user_id = (SELECT id FROM users WHERE username = 'cek-deploy') AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1;" | owner_sql)
( echo "BEGIN; SELECT 1 FROM sessions WHERE id = '$sid' FOR UPDATE; SELECT pg_sleep(40); COMMIT;" | owner_sql >/dev/null ) &
KUNCI=$!
sleep 1
node ops/uji/http.mjs lambat "$BASE" "$ORIGIN" "$LAMBAT_SESI" "$UJI_DIR/lambat.json" &
LAMBAT=$!
# Unggahan sebesar batas lampiran, dikirim pelan selama ~45 detik supaya proxy pindah di tengahnya.
node ops/uji/http.mjs unggah "$BASE" "$ORIGIN" "$SESI" 20 45 "$UJI_DIR/unggah.json" &
UNGGAH=$!
sleep 2
kode=0; PATH="$TANPA_NODE" sh ops/deploy.sh "$B" > "$UJI_DIR/deploy-b.log" 2>&1 || kode=$?
sed 's/^/  | /' "$UJI_DIR/deploy-b.log"
cek_sama "deploy B exit" "$kode" 0
wait $LAMBAT; wait $KUNCI || true; wait $UNGGAH || true
sleep 5; touch "$UJI_DIR/stop1"; wait $BEBAN
pindah=$(grep 'proxy dipindah ke' "$UJI_DIR/deploy-b.log" | cut -c1-19)
lambat=$(cat "$UJI_DIR/lambat.json"); echo "  request lambat: $lambat"; echo "  proxy pindah pada: $pindah"
node -e "
const l=$lambat; const p=new Date('$pindah'.replace(' ','T'));  // waktu lokal, sama dengan date di deploy.sh
const okStatus = l.status===204 && l.slot==='blue' && l.detik>=20;
const okWaktu = new Date(l.mulai) < p && p < new Date(l.selesai);
console.log((okStatus?'ok   ':'GAGAL')+' request lambat selesai 204 dari blue setelah '+l.detik+' detik');
console.log((okWaktu?'ok   ':'GAGAL')+' proxy pindah SAAT request lambat masih berjalan');
process.exit(okStatus&&okWaktu?0:1)" || gagal=1
unggah=$(cat "$UJI_DIR/unggah.json"); echo "  unggahan: $unggah" | cut -c1-400
node -e "
const u=$unggah; const p=new Date('$pindah'.replace(' ','T'));
const okSimpan = u.status===201 && u.slot==='blue' && u.ukuran===20*1024*1024;
const okWaktu = new Date(u.mulai) < p && p < new Date(u.selesai);
const okFile = u.unduh && u.unduh.status===200 && u.unduh.ukuran===u.ukuran && u.unduh.samaHash;
console.log((okSimpan?'ok   ':'GAGAL')+' unggahan 20 MB tersimpan (201) oleh blue setelah '+u.detik+' detik');
console.log((okWaktu?'ok   ':'GAGAL')+' proxy pindah SAAT unggahan masih berjalan');
console.log((okFile?'ok   ':'GAGAL')+' file yang diunduh lagi (lewat green) utuh, SHA-256 sama');
process.exit(okSimpan&&okWaktu&&okFile?0:1)" || gagal=1
node -e "
const s=require('$UJI_DIR/beban1.json');
console.log('  beban: '+s.total+' request, dilayani '+JSON.stringify(s.dilayani));
if (s.gagal.length) console.log('  kegagalan: '+JSON.stringify(s.gagal.slice(0,10)));
const both = s.dilayani['$VA/blue']>0 && s.dilayani['$VB/green']>0;
console.log((s.gagal.length===0?'ok   ':'GAGAL')+' tanpa request gagal ('+s.gagal.length+' gagal)');
console.log((both?'ok   ':'GAGAL')+' beban dilayani blue lalu green');
process.exit(s.gagal.length===0&&both?0:1)" || gagal=1

langkah "3. rollback ke blue, sesi yang sama"
rm -f "$UJI_DIR/stop2"
node ops/uji/http.mjs beban "$BASE" "$SESI" "$UJI_DIR/stop2" "$UJI_DIR/beban2.json" & BEBAN=$!
sleep 2
PATH="$TANPA_NODE" sh ops/rollback.sh 2>&1 | sed 's/^/  | /'
cek_sama "sesi dari sebelum deploy, sesudah rollback" "$(node ops/uji/http.mjs me "$BASE" "$SESI")" "200 $VA blue"

langkah "2. deploy C (rusak) -> green: harus berhenti sebelum proxy pindah"
kode=0; DEPLOY_READY_TIMEOUT=40 PATH="$TANPA_NODE" sh ops/deploy.sh "$C" > "$UJI_DIR/deploy-c.log" 2>&1 || kode=$?
sed 's/^/  | /' "$UJI_DIR/deploy-c.log"
[ "$kode" -ne 0 ] && ok "deploy C ditolak (exit $kode)" || salah "deploy C seharusnya gagal"
grep -q 'GAGAL di langkah: uji slot green' "$UJI_DIR/deploy-c.log" && ok "berhenti di langkah 6 (uji slot)" || salah "tidak berhenti di langkah uji slot"
cek_sama "pengguna tetap di versi lama" "$(node ops/uji/http.mjs me "$BASE" "$SESI")" "200 $VA blue"
sleep 2; touch "$UJI_DIR/stop2"; wait $BEBAN
node -e "
const s=require('$UJI_DIR/beban2.json');
console.log('  beban selama rollback dan deploy rusak: '+s.total+' request, dilayani '+JSON.stringify(s.dilayani));
if (s.gagal.length) console.log('  kegagalan: '+JSON.stringify(s.gagal.slice(0,10)));
console.log((s.gagal.length===0?'ok   ':'GAGAL')+' tanpa request gagal ('+s.gagal.length+' gagal)');
process.exit(s.gagal.length===0?0:1)" || gagal=1

langkah "4. dua deploy bersamaan"
PATH="$TANPA_NODE" sh ops/deploy.sh "$B" > "$UJI_DIR/deploy-1.log" 2>&1 & PERTAMA=$!
sleep 3
kode=0; PATH="$TANPA_NODE" sh ops/deploy.sh "$B" > "$UJI_DIR/deploy-2.log" 2>&1 || kode=$?
sed 's/^/  kedua | /' "$UJI_DIR/deploy-2.log"
[ "$kode" -ne 0 ] && grep -q 'sedang berjalan' "$UJI_DIR/deploy-2.log" && ok "deploy kedua ditolak (exit $kode)" || salah "deploy kedua tidak ditolak"
kode=0; wait $PERTAMA || kode=$?
tail -1 "$UJI_DIR/deploy-1.log" | sed 's/^/  pertama | /'
cek_sama "deploy pertama tetap selesai" "$kode" 0
cek_sama "sesi lama setelah deploy B lagi" "$(node ops/uji/http.mjs me "$BASE" "$SESI")" "200 $VB green"

langkah "production menolak commit yang belum pernah berhasil di stage"
sed -e 's/^APP_ENV=.*/APP_ENV=production/' -e "s/^COMPOSE_PROJECT_NAME=.*/COMPOSE_PROJECT_NAME=$PROJECT-prod/" .env > .env.production
echo "STAGE_ENV_FILE=$DIR/.env" >> .env.production
kode=0; ENV_FILE=.env.production PATH="$TANPA_NODE" sh ops/deploy.sh "$C" > "$UJI_DIR/prod-c.log" 2>&1 || kode=$?
sed 's/^/  | /' "$UJI_DIR/prod-c.log"
[ "$kode" -ne 0 ] && grep -q 'belum pernah berhasil di stage' "$UJI_DIR/prod-c.log" && ok "commit C ditolak untuk production" || salah "production menerima commit C"
kode=0; ENV_FILE=.env.production PATH="$TANPA_NODE" sh ops/deploy.sh "$B" > "$UJI_DIR/prod-b.log" 2>&1 || kode=$?
grep -q 'pernah berhasil di stage' "$UJI_DIR/prod-b.log" && ok "commit B lolos pemeriksaan stage (lalu berhenti: production uji tidak dinyalakan)" || salah "commit B tidak lolos pemeriksaan stage"

langkah "5. kunci worker sepanjang uji"
touch "$UJI_DIR/stop-sampel"; wait $SAMPLER || true
node -e "
const rows=require('fs').readFileSync('$SAMPLES','utf8').trim().split('\n').map(l=>l.split(' ')).filter(r=>r[1]!=='?');
const holders=rows.map(r=>+r[1]), running=rows.map(r=>+r[2]);
const first=holders.indexOf(1);
const gaps=holders.slice(first).filter(h=>h===0).length;
console.log('  '+rows.length+' sampel; pemegang kunci maksimum '+Math.max(...holders)+', container worker menyala maksimum '+Math.max(...running)+', sampel tanpa worker setelah deploy pertama: '+gaps);
const ok=Math.max(...holders)<=1 && Math.max(...running)<=1;
console.log((ok?'ok   ':'GAGAL')+' tidak pernah ada dua worker');
process.exit(ok?0:1)" || gagal=1
echo "  pemegang kunci sekarang: $(echo "SELECT a.application_name FROM pg_locks l JOIN pg_stat_activity a USING (pid) WHERE l.locktype='advisory' AND l.objid=72701001 AND l.granted;" | owner_sql)"

langkah "6. status.sh dan tabel deployments"
PATH="$TANPA_NODE" sh ops/status.sh | sed 's/^/  | /'
PATH="$TANPA_NODE" sh ops/status.sh | grep -q "^Slot aktif : green" && ok "status: slot aktif green" || salah "status slot aktif"
rows=$(echo "SELECT action||' '||outcome||' '||slot||' '||version FROM deployments ORDER BY deployed_at;" | owner_sql | tr '\n' ',')
cek_sama "urutan deployments" "$rows" "deploy success blue $VA,deploy success green $VB,rollback success blue $VA,deploy failed green 9.9.2,deploy success green $VB,"

echo
echo "Project uji: $PROJECT (+ -blue, -green). Volume dibiarkan."
echo "Folder uji:  $UJI_DIR"
. "$REPO/ops/uji/_lepas.sh"
if [ $gagal -eq 0 ]; then
  lepas_project "$PROJECT-blue" "$PROJECT-green" "$PROJECT-prod" "$PROJECT"
  echo "Container dan jaringan dilepas."
else
  for p in "$PROJECT-blue" "$PROJECT-green" "$PROJECT"; do docker compose -p "$p" stop >/dev/null 2>&1 || true; done
  echo "Dibiarkan untuk diperiksa. Lepaskan dengan: $(cara_lepas "$PROJECT") (juga $PROJECT-blue dan $PROJECT-green)"
fi
[ $gagal -eq 0 ] && echo "SEMUA UJI BLUE-GREEN LULUS" || { echo "ADA UJI BLUE-GREEN GAGAL"; exit 1; }
