// Pemeriksaan slot untuk ops/deploy.sh, rollback.sh, dan status.sh.
// Dijalankan di container node pada network aplikasi, jadi bisa menjangkau <slot>-api, <slot>-web, dan proxy.
//   node cek-slot.mjs siap  <api> <batas detik>                 tunggu GET /api/health/ready
//   node cek-slot.mjs uji   <api> <web> <versi>                 halaman web, login akun cek, /api/auth/me, logout
//   node cek-slot.mjs lewat <proxy> <versi> <slot> <batas detik>  proxy sudah melayani versi dan slot ini
//   node cek-slot.mjs info  <api>                               satu baris: siap|tidak siap|mati versi slot
// Env untuk "uji": CEK_USER, CEK_PASSWORD, CEK_ORIGIN (alamat publik aplikasi).
const [cmd, ...args] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error(`GAGAL: ${msg}`);
  process.exit(1);
};
const get = (url, init = {}) => fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000), ...init });

async function waitUntil(seconds, check, what) {
  const end = Date.now() + seconds * 1000;
  let last = '';
  while (Date.now() < end) {
    try {
      const r = await check();
      if (r === true) return;
      last = r;
    } catch (err) {
      last = err.cause?.code ?? err.message;
    }
    await sleep(1000);
  }
  fail(`${what} tidak tercapai dalam ${seconds} detik (terakhir: ${last})`);
}

if (cmd === 'siap') {
  const [api, seconds] = args;
  await waitUntil(Number(seconds), async () => {
    const r = await get(`${api}/api/health/ready`);
    return r.status === 200 ? true : `status ${r.status}`;
  }, `${api} siap`);
  console.log(`${api} siap`);
} else if (cmd === 'uji') {
  const [api, web, version] = args;
  const { CEK_USER: username, CEK_PASSWORD: password, CEK_ORIGIN: origin } = process.env;
  if (!username || !password || !origin) fail('CEK_USER, CEK_PASSWORD, dan CEK_ORIGIN wajib diisi');
  const page = await get(`${web}/`);
  const html = await page.text();
  if (page.status !== 200 || !html.includes('id="root"')) fail(`halaman web: status ${page.status}`);
  const missing = await get(`${web}/alamat-yang-tidak-ada-${Date.now()}`);
  if (missing.status !== 404) fail(`alamat yang tidak ada harus 404, dapat ${missing.status}`);
  const login = await get(`${api}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ username, password }),
  });
  if (login.status !== 200) fail(`login akun cek: status ${login.status} ${await login.text()}`);
  const v = login.headers.get('x-app-version');
  if (v !== version) fail(`versi API ${v}, seharusnya ${version}`);
  const cookie = (login.headers.getSetCookie().find((c) => c.startsWith('pelacak_sesi=')) ?? '').split(';')[0];
  if (!cookie) fail('login akun cek tidak mengembalikan cookie sesi');
  const me = await get(`${api}/api/auth/me`, { headers: { Cookie: cookie } });
  const body = await me.json().catch(() => ({}));
  if (me.status !== 200 || body.username !== username) fail(`GET /api/auth/me: status ${me.status}`);
  const out = await get(`${api}/api/auth/logout`, { method: 'POST', headers: { Cookie: cookie, Origin: origin } });
  if (out.status !== 204) fail(`logout akun cek: status ${out.status}`);
  console.log(`uji singkat lulus: web, login, /api/auth/me, logout (versi ${version})`);
} else if (cmd === 'lewat') {
  const [proxy, version, slot, seconds] = args;
  await waitUntil(Number(seconds), async () => {
    // Koneksi baru setiap kali, supaya pasti dilayani worker nginx yang sudah memuat konfigurasi baru.
    const r = await get(`${proxy}/api/health/ready`, { headers: { Connection: 'close' } });
    const got = `${r.headers.get('x-app-version')}/${r.headers.get('x-app-slot')}`;
    return r.status === 200 && got === `${version}/${slot}` ? true : `status ${r.status}, ${got}`;
  }, `proxy melayani ${version}/${slot}`);
  console.log(`proxy melayani versi ${version} dari slot ${slot}`);
} else if (cmd === 'info') {
  const [api] = args;
  try {
    const r = await get(`${api}/api/health/ready`, { signal: AbortSignal.timeout(3000) });
    console.log(`${r.status === 200 ? 'siap' : 'tidak-siap'} ${r.headers.get('x-app-version') ?? '-'} ${r.headers.get('x-app-slot') ?? '-'}`);
  } catch {
    console.log('mati - -');
  }
} else {
  fail('perintah: siap | uji | lewat | info');
}
