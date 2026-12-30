// Pembantu HTTP untuk ops/uji/bluegreen.sh. Semua lewat proxy, seperti pengguna sungguhan.
//   node http.mjs login  <base> <origin> <username> <password>     -> cetak cookie sesi
//   node http.mjs me     <base> <cookie>                           -> "<status> <versi> <slot>"
//   node http.mjs lambat <base> <origin> <cookie> <outfile>         POST logout yang sengaja tertahan; hasil ke outfile
//   node http.mjs beban  <base> <cookie> <stopfile> <outfile> [paralel]
//        GET terus-menerus (API dan halaman web) sampai stopfile ada. Koneksi keep-alive seperti browser.
//        Ringkasan ke outfile: jumlah request, kegagalan, dan sebaran versi/slot yang melayani.
import { existsSync, writeFileSync } from 'node:fs';
const [cmd, base, ...a] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();

if (cmd === 'login') {
  const [origin, username, password] = a;
  const r = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ username, password }),
  });
  if (r.status !== 200) {
    console.error(`login gagal: ${r.status} ${await r.text()}`);
    process.exit(1);
  }
  console.log(r.headers.getSetCookie().find((c) => c.startsWith('pelacak_sesi=')).split(';')[0]);
} else if (cmd === 'me') {
  const [cookie] = a;
  const r = await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookie } });
  console.log(`${r.status} ${r.headers.get('x-app-version')} ${r.headers.get('x-app-slot')}`);
} else if (cmd === 'lambat') {
  const [origin, cookie, out] = a;
  const start = Date.now();
  let result;
  try {
    const r = await fetch(`${base}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookie, Origin: origin },
      signal: AbortSignal.timeout(120_000),
    });
    result = { status: r.status, slot: r.headers.get('x-app-slot'), version: r.headers.get('x-app-version') };
  } catch (err) {
    result = { error: err.cause?.code ?? err.message };
  }
  writeFileSync(out, JSON.stringify({ ...result, mulai: new Date(start).toISOString(), selesai: now(), detik: (Date.now() - start) / 1000 }));
} else if (cmd === 'beban') {
  const [cookie, stopfile, out, parallel = '6'] = a;
  const paths = ['/api/auth/me', '/', '/api/config', '/login'];
  const stats = { total: 0, gagal: [], dilayani: {} };
  const loop = async (n) => {
    let i = n;
    while (!existsSync(stopfile)) {
      const path = paths[i++ % paths.length];
      try {
        const r = await fetch(`${base}${path}`, { headers: { Cookie: cookie }, signal: AbortSignal.timeout(30_000) });
        await r.arrayBuffer();
        stats.total++;
        if (r.status !== 200) stats.gagal.push({ waktu: now(), path, status: r.status });
        const v = r.headers.get('x-app-version');
        if (v) {
          const key = `${v}/${r.headers.get('x-app-slot')}`;
          stats.dilayani[key] = (stats.dilayani[key] ?? 0) + 1;
        }
      } catch (err) {
        stats.total++;
        stats.gagal.push({ waktu: now(), path, error: err.cause?.code ?? err.message });
      }
      await sleep(10);
    }
  };
  await Promise.all(Array.from({ length: Number(parallel) }, (_, n) => loop(n)));
  writeFileSync(out, JSON.stringify(stats));
} else {
  console.error('perintah: login | me | lambat | beban');
  process.exit(2);
}
