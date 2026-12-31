// Menyiapkan pengguna uji langsung di database (pemilik), karena menu Admin > Pengguna baru ada di tahap 5.
// Nama pengguna unik per jalan, jadi tidak ada data yang perlu dihapus.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { hash } from '@node-rs/argon2';

// Bisa diarahkan ke file lain (ops/uji/tampilan-board.sh), supaya pengguna uji development tidak tertimpa.
export const E2E_USERS_FILE = process.env.E2E_USERS_FILE ?? 'test-results/e2e-users.json';

function psql(sql: string): string {
  const files = (process.env.E2E_COMPOSE_FILES ?? 'compose.yaml').split(',').flatMap((f) => ['-f', f]);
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
      'psql -X -q -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
    ],
    // E2E_COMPOSE_DIR: folder repo lain (uji folder bersih); compose membaca .env di sana.
    { input: sql, encoding: 'utf8', cwd: process.env.E2E_COMPOSE_DIR ?? process.cwd() },
  ).trim();
}

const q = (v: string) => `'${v.replace(/'/g, "''")}'`;

export default async function setup() {
  const run = randomUUID().slice(0, 6);
  const password = `awal-${randomUUID()}`;
  const fresh = { username: `e2e-baru-${run}`, password, name: `Staf Baru ${run}` };
  const reader = { username: `e2e-staf-${run}`, password, name: `Staf ${run}` };
  const passwordHash = await hash(password, { algorithm: 2 });
  const admin = {
    username: process.env.E2E_ADMIN_USER ?? '',
    password: process.env.E2E_ADMIN_PASSWORD ?? '',
  };
  if (!admin.username || !admin.password)
    throw new Error('Isi E2E_ADMIN_USER dan E2E_ADMIN_PASSWORD (admin yang dibuat dengan cli buat-admin).');
  psql(`
    BEGIN;
    WITH r AS (INSERT INTO roles (name) VALUES (${q(`Uji e2e ${run}`)}) RETURNING id),
    rp AS (INSERT INTO role_permissions (role_id, permission_id) SELECT r.id, p.id FROM r, permissions p WHERE p.code = 'project.read'),
    u AS (INSERT INTO users (name, username, password_hash, must_change_password) VALUES
            (${q(fresh.name)}, ${q(fresh.username)}, ${q(passwordHash)}, true),
            (${q(reader.name)}, ${q(reader.username)}, ${q(passwordHash)}, false) RETURNING id)
    INSERT INTO user_roles (user_id, role_id) SELECT u.id, r.id FROM u, r;
    COMMIT;`);
  mkdirSync('test-results/screens', { recursive: true });
  writeFileSync(E2E_USERS_FILE, JSON.stringify({ fresh, reader, admin }));
}
