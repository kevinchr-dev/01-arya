import { createApp } from './app.js';
import { loadConfigOrExit } from './config.js';
import { Database } from './db/database.js';
import { createPool } from './db/pool.js';

const cfg = loadConfigOrExit();
const db = new Database(createPool(cfg.db, cfg.slot ? `pelacak-${cfg.slot}-api` : 'pelacak-api'));
const app = await createApp(cfg, db);
await app.listen(cfg.apiPort, '0.0.0.0');
console.log(`API ${cfg.build.version} (${cfg.appEnv}) mendengar di port ${cfg.apiPort}`);

let stopping = false;
async function stop(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  console.log(`${signal} diterima: berhenti menerima request baru, menyelesaikan yang berjalan`);
  // Paling lama 30 detik untuk request yang sedang berjalan, termasuk unggahan.
  const force = setTimeout(() => process.exit(1), 30_000);
  force.unref();
  await app.close();
  await db.close();
  process.exit(0);
}
process.on('SIGTERM', () => void stop('SIGTERM'));
process.on('SIGINT', () => void stop('SIGINT'));
