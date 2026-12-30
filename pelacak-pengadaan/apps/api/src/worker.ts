// Proses worker. Tahap 1: hanya memegang advisory lock, supaya selalu tepat satu worker yang aktif.
// Tugas harian ditambahkan di tahap 7.
import { setTimeout as sleep } from 'node:timers/promises';
import { WORKER_LOCK_KEY } from '@pelacak/shared';
import { loadConfigOrExit } from './config.js';
import { Database } from './db/database.js';
import { createPool } from './db/pool.js';

const cfg = loadConfigOrExit();
const db = new Database(
  createPool({ ...cfg.db, poolMax: 2 }, cfg.slot ? `pelacak-${cfg.slot}-worker` : 'pelacak-worker'),
);
let release: (() => Promise<void>) | null = null;
let stopping = false;

async function stop(signal: string): Promise<void> {
  stopping = true;
  console.log(`${signal} diterima, worker berhenti`);
  if (release) await release().catch(() => undefined);
  await db.close();
  process.exit(0);
}
process.on('SIGTERM', () => void stop('SIGTERM'));
process.on('SIGINT', () => void stop('SIGINT'));

let waitingLogged = false;
while (!stopping && !release) {
  try {
    release = await db.tryHoldLock(WORKER_LOCK_KEY, (err) => {
      console.error('Koneksi kunci worker terputus, worker berhenti supaya dinyalakan ulang', err.message);
      process.exit(1);
    });
  } catch (err) {
    console.error('Belum bisa terhubung ke database:', (err as Error).message);
  }
  if (!release) {
    if (!waitingLogged) console.log('Worker lain sedang aktif. Menunggu giliran.');
    waitingLogged = true;
    await sleep(5_000);
  }
}
console.log(`Worker ${cfg.build.version} (${cfg.appEnv}) aktif`);
setInterval(() => undefined, 60_000);
