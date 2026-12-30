// Perintah administrasi.
//   buat-admin --username <username> --nama "<nama lengkap>"
//   pastikan-akun-cek --username <username>   akun tanpa izin untuk uji singkat ops/deploy.sh
// Password dibaca dari input (tidak lewat argumen, supaya tidak tersimpan di riwayat shell atau log).
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { ensureDeployCheckAccount } from './admin/deploy-check-account.js';
import { createFirstAdmin, FirstAdminError } from './admin/first-admin.js';
import { loadConfigOrExit } from './config.js';
import { Database } from './db/database.js';
import { createPool } from './db/pool.js';

function usage(): never {
  console.error('Pakai: cli buat-admin --username <username> --nama "<nama lengkap>"');
  console.error('       cli pastikan-akun-cek --username <username>');
  process.exit(2);
}

async function readPassword(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) {
    const rl = createInterface({ input: process.stdin });
    for await (const line of rl) {
      rl.close();
      return line;
    }
    return '';
  }
  process.stdout.write(prompt);
  return new Promise((resolve) => {
    let value = '';
    process.stdin.setRawMode(true);
    process.stdin.resume();
    const onData = (buf: Buffer) => {
      for (const ch of buf.toString('utf8')) {
        if (ch === '\r' || ch === '\n') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.off('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') process.exit(130);
        if (ch === '\u007f') value = value.slice(0, -1);
        else value += ch;
      }
    };
    process.stdin.on('data', onData);
  });
}

const [command, ...rest] = process.argv.slice(2);
if (command !== 'buat-admin' && command !== 'pastikan-akun-cek') usage();
const { values } = parseArgs({
  args: rest,
  options: { username: { type: 'string' }, nama: { type: 'string' } },
});
if (!values.username || (command === 'buat-admin' && !values.nama)) usage();

const cfg = loadConfigOrExit();
const db = new Database(
  createPool({ ...cfg.db, poolMax: 1 }, cfg.slot ? `pelacak-${cfg.slot}-cli` : 'pelacak-cli'),
);
try {
  const password = await readPassword('Password: ');
  if (process.stdin.isTTY && (await readPassword('Ulangi password: ')) !== password) {
    throw new FirstAdminError('Kedua password tidak sama.');
  }
  if (command === 'pastikan-akun-cek') {
    const r = await ensureDeployCheckAccount(db, { username: values.username, password });
    console.log(`Akun cek "${values.username.toLowerCase()}" ${r}.`);
  } else {
    const r = await createFirstAdmin(db, { username: values.username, name: values.nama!, password });
    console.log(`Admin "${values.username.toLowerCase()}" dibuat dengan role ${r.role}.`);
  }
} catch (err) {
  if (err instanceof FirstAdminError) {
    console.error(`GAGAL: ${err.message}`);
    process.exitCode = 1;
  } else throw err;
} finally {
  await db.close();
}
