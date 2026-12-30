// Dipanggil di akhir "npm run dev".
import { readFileSync } from 'node:fs';
const env = Object.fromEntries(
  readFileSync(new URL('../.env', import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const port = env.WEB_PORT || '5173';
console.log(`\nAplikasi: http://localhost:${port}   Info development: http://localhost:${port}/dev`);
console.log('Log: npm run dev:logs   Berhenti: npm run dev:stop');
