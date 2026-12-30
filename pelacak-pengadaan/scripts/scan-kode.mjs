// Pemindai aturan CLAUDE.md yang bisa diperiksa otomatis di kode aplikasi (apps/*/src, packages/*/src):
//  1. Tidak ada hapus permanen: "DELETE FROM" atau .deleteFrom(.
//  3. Tidak ada crypto.randomUUID() untuk ID tabel. Hanya boleh di berkas yang dikecualikan di bawah.
//  4. Tidak ada nama data master yang ditulis sebagai string, misalnya 'Finance' atau 'P1'.
// Daftar nama data master dibaca dari database (seed), bukan ditulis di sini:
//   node scripts/scan-kode.mjs                 -> membaca lewat "docker compose exec db" (database development)
//   SCAN_NAMES_FILE=nama.txt node scripts/...  -> satu nama per baris (dipakai CI)
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const SOURCE_DIRS = ['apps/api/src', 'apps/web/src', 'apps/web/server', 'packages/shared/src'];
const EXTS = new Set(['.ts', '.tsx', '.mjs', '.js']);
// randomUUID boleh untuk request id (bukan ID tabel).
const RANDOM_UUID_ALLOWED = new Set(['apps/api/src/app.ts']);
// Selain itu, satu baris bisa dikecualikan dengan komentar "// scan-ok: <alasan>" di baris itu.
// Kode izin adalah kontrak antara kode dan database (decorator @Permission), bukan data master yang diubah admin.
const NAME_QUERY = `
  SELECT name FROM stages UNION SELECT name FROM parties UNION SELECT name FROM priorities
  UNION SELECT code FROM priorities UNION SELECT name FROM channels UNION SELECT name FROM reasons
  UNION SELECT name FROM package_types UNION SELECT name FROM document_types UNION SELECT name FROM workflows
  UNION SELECT name FROM roles UNION SELECT name FROM holidays`;

function masterNames() {
  if (process.env.SCAN_NAMES_FILE) return readFileSync(process.env.SCAN_NAMES_FILE, 'utf8').split('\n');
  const files = (process.env.SCAN_COMPOSE_FILES ?? 'compose.yaml').split(',').flatMap((f) => ['-f', f]);
  return execFileSync(
    'docker',
    [
      'compose',
      ...files,
      'exec',
      '-T',
      'db',
      'sh',
      '-c',
      'psql -X -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
    ],
    { cwd: ROOT, input: NAME_QUERY, encoding: 'utf8' },
  ).split('\n');
}

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (
      EXTS.has(extname(e.name)) &&
      !/\.(test|spec)\.[mt]?[jt]sx?$/.test(e.name) &&
      !p.endsWith('db/types.ts')
    )
      yield p;
  }
}

const names = [
  ...new Set(
    masterNames()
      .map((n) => n.trim())
      .filter(Boolean),
  ),
];
if (names.length < 10)
  throw new Error(`Daftar nama data master terlalu sedikit (${names.length}). Database sudah di-seed?`);
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const quoted = new RegExp(`(['"\`])(${names.map(escape).join('|')})\\1`, 'g');

const problems = [];
let count = 0;
for (const dir of SOURCE_DIRS) {
  for (const file of walk(join(ROOT, dir))) {
    count++;
    const rel = relative(ROOT, file);
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        const at = `${rel}:${i + 1}`;
        // Pengecualian per baris wajib menyebut alasannya: // scan-ok: <alasan>
        if (/\/\/ scan-ok: \S/.test(line)) return;
        if (/\bDELETE\s+FROM\b/i.test(line) || /\.deleteFrom\s*\(/.test(line))
          problems.push(`${at}  hapus permanen: ${line.trim()}`);
        if (/randomUUID\s*\(/.test(line) && !RANDOM_UUID_ALLOWED.has(rel))
          problems.push(`${at}  randomUUID (ID tabel dibuat database): ${line.trim()}`);
        for (const m of line.matchAll(quoted))
          problems.push(`${at}  nama data master ditulis di kode: ${m[0]}`);
      });
  }
}

if (problems.length) {
  console.error(`scan kode: ${problems.length} pelanggaran\n` + problems.join('\n'));
  process.exit(1);
}
console.log(
  `scan kode: ${count} berkas diperiksa terhadap ${names.length} nama data master, tidak ada pelanggaran`,
);
