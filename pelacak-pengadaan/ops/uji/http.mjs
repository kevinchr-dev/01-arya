// Pembantu HTTP untuk ops/uji/bluegreen.sh. Semua lewat proxy, seperti pengguna sungguhan.
//   node http.mjs login  <base> <origin> <username> <password>     -> cetak cookie sesi
//   node http.mjs me     <base> <cookie>                           -> "<status> <versi> <slot>"
//   node http.mjs lambat <base> <origin> <cookie> <outfile>         POST logout yang sengaja tertahan; hasil ke outfile
//   node http.mjs beban  <base> <cookie> <stopfile> <outfile> [paralel]
//        GET terus-menerus (API dan halaman web) sampai stopfile ada. Koneksi keep-alive seperti browser.
//        Ringkasan ke outfile: jumlah request, kegagalan, dan sebaran versi/slot yang melayani.
//   node http.mjs unggah <base> <origin> <cookie> <mb> <detik> <outfile>
//        Project baru, lalu follow up dengan satu PDF <mb> MB yang dikirim pelan selama <detik> detik.
//        Setelah tersimpan, file diunduh lagi dan SHA-256-nya dibandingkan. Hasil ke outfile.
import { createHash, randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { existsSync, writeFileSync } from 'node:fs';
import { ReadableStream } from 'node:stream/web';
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
} else if (cmd === 'unggah') {
  const [origin, cookie, mb, seconds, out] = a;
  const json = async (path, init = {}) => {
    const r = await fetch(`${base}${path}`, {
      ...init,
      headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json', ...init.headers },
    });
    const body = await r.json();
    if (r.status >= 300) throw new Error(`${path}: ${r.status} ${JSON.stringify(body)}`);
    return body;
  };
  const me = await json('/api/auth/me');
  const { master } = await json('/api/config');
  const priority = master.priorities.filter((p) => p.isActive && !p.requiresReason).sort((x, y) => x.level - y.level)[0];
  const project = await json('/api/projects', {
    method: 'POST',
    body: JSON.stringify({
      name: `Uji unggah saat deploy ${randomUUID().slice(0, 6)}`,
      priorityId: priority.id,
      picId: me.id,
      packageTypeId: master.packageTypes.find((t) => t.isActive).id,
      workflowId: master.workflows.find((w) => w.isActive).id,
    }),
  });

  // PDF sebesar batas (attachment.max_mb), isinya acak supaya hash-nya bermakna.
  const size = Number(mb) * 1024 * 1024;
  const file = Buffer.alloc(size);
  Buffer.from('%PDF-1.4\n').copy(file);
  for (let i = 16; i < size; i += 65536) file.fill(Math.floor(Math.random() * 256), i, Math.min(size, i + 65536));
  const sha = createHash('sha256').update(file).digest('hex');
  const boundary = `----pelacak${randomUUID()}`;
  const data = {
    occurredAt: new Date().toISOString(),
    newContact: { name: 'Uji unggah' },
    channelId: master.channels.find((c) => c.isActive).id,
    question: 'Unggahan besar saat deploy',
    response: 'answered',
    answer: 'Dikirim pelan-pelan',
    nextAction: 'Periksa file',
    nextActionBy: me.id,
  };
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="data"\r\n\r\n${JSON.stringify(data)}\r\n` +
      `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="besar.pdf"\r\nContent-Type: application/pdf\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  const all = Buffer.concat([head, file, tail]);
  const chunk = 256 * 1024;
  const pause = (Number(seconds) * 1000) / Math.ceil(all.length / chunk);
  let sent = 0;
  const body = new ReadableStream({
    async pull(c) {
      if (sent >= all.length) return c.close();
      await sleep(pause);
      c.enqueue(all.subarray(sent, sent + chunk));
      sent += chunk;
    },
  });
  const start = Date.now();
  let result;
  try {
    const r = await fetch(`${base}/api/packages/${project.packageId}/followups`, {
      method: 'POST',
      headers: { Cookie: cookie, Origin: origin, 'Content-Type': `multipart/form-data; boundary=${boundary}` },
      body,
      duplex: 'half',
      signal: AbortSignal.timeout(180_000),
    });
    result = { status: r.status, slot: r.headers.get('x-app-slot'), body: await r.text() };
  } catch (err) {
    result = { error: err.cause?.code ?? err.message };
  }
  const selesai = new Date().toISOString();
  if (result.status === 201) {
    const ev = await json(`/api/packages/${project.packageId}/events?type=followup`);
    const att = ev.items[0]?.attachments[0];
    const d = await fetch(`${base}/api/attachments/${att.id}`, { headers: { Cookie: cookie } });
    const got = Buffer.from(await d.arrayBuffer());
    result.unduh = { status: d.status, ukuran: got.length, samaHash: createHash('sha256').update(got).digest('hex') === sha };
  }
  writeFileSync(
    out,
    JSON.stringify({ ...result, ukuran: size, mulai: new Date(start).toISOString(), selesai, detik: (Date.now() - start) / 1000 }),
  );
} else {
  console.error('perintah: login | me | lambat | beban | unggah');
  process.exit(2);
}
