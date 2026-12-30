// Memastikan binary native untuk sistem ini benar-benar terpasang. npm melewatkan dependensi opsional
// yang gagal diunduh tanpa error (npm/cli#4828), lalu Vite, swc, atau argon2 baru jatuh saat dipakai.
import { createRequire } from 'node:module';
const root = new URL('..', import.meta.url);
const checks = [
  ['apps/web/', 'vite'],
  ['apps/api/', '@swc/core'],
  ['apps/api/', '@node-rs/argon2'],
];
let ok = true;
for (const [dir, name] of checks) {
  try {
    const path = createRequire(new URL(dir, root)).resolve(name);
    await import(path);
  } catch (err) {
    ok = false;
    console.error(`binary native ${name} tidak bisa dimuat: ${err.message.split('\n')[0]}`);
  }
}
if (!ok) process.exit(1);
console.log('binary native lengkap: vite (rolldown), @swc/core, @node-rs/argon2');
