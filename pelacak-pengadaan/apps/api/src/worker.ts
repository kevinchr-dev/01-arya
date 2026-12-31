// Proses worker. Memegang advisory lock, supaya selalu tepat satu worker yang aktif, lalu menjalankan tugas
// harian: membersihkan folder file (jobs/files-sweep.ts). Backup database dan lampiran dijalankan container
// maintenance, bukan worker, karena hanya container itu yang memegang folder backup.
import { setTimeout as sleep } from 'node:timers/promises';
import { WORKER_LOCK_KEY } from '@pelacak/shared';
import { loadConfigOrExit } from './config.js';
import { Database } from './db/database.js';
import { createPool } from './db/pool.js';
import { runFilesJob } from './jobs/files-sweep.js';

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

const DAY = 86_400_000;
async function daily(): Promise<void> {
  const r = await runFilesJob(db, cfg.storagePath, cfg.backupKeepDays).catch((err: Error) => {
    console.error('Tugas file gagal dicatat:', err.message);
    return null;
  });
  console.log(r ? `Tugas file selesai: ${JSON.stringify(r)}` : 'Tugas file gagal, lihat log sistem');
}
// Sekali saat mulai, lalu setiap 24 jam.
await daily();
setInterval(() => void daily(), DAY);
