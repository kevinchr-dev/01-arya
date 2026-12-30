// Menulis info build: versi (package.json root), commit lengkap, cabang, waktu build (UTC), migrasi terakhir.
//   node scripts/build-info.mjs            -> .build-info.json (development)
//   node scripts/build-info.mjs --print    -> tampilkan sebagai KEY=VALUE untuk docker build --build-arg
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const git = (...args) => {
  try {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
};

const version = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')).version;
const commit = /^[0-9a-f]{40}$/.test(git('rev-parse', 'HEAD')) ? git('rev-parse', 'HEAD') : '0'.repeat(40);
const branch = git('rev-parse', '--abbrev-ref', 'HEAD') || 'tanpa-git';
const dirty = git('status', '--porcelain', '--', '.') !== '';
const lastMigration =
  readdirSync(new URL('db/migrations/', root))
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .at(-1)
    ?.replace(/\.sql$/, '') ?? null;
const info = {
  version,
  commit,
  branch,
  builtAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  lastMigration,
  dirty,
};

if (process.argv.includes('--print')) {
  console.log(
    [
      `VERSION=${info.version}`,
      `GIT_COMMIT=${info.commit}`,
      `GIT_BRANCH=${info.branch}`,
      `BUILT_AT=${info.builtAt}`,
      `LAST_MIGRATION=${info.lastMigration ?? ''}`,
      `DIRTY=${info.dirty}`,
    ].join('\n'),
  );
} else {
  writeFileSync(new URL('.build-info.json', root), JSON.stringify(info, null, 2) + '\n');
  console.log(
    `info build: ${info.version}, ${info.commit.slice(0, 7)}${dirty ? ' (ada perubahan belum di-commit)' : ''}, ${info.branch}`,
  );
}
