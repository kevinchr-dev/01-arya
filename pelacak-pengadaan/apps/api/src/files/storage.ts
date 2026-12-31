import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { link, mkdir, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export interface Saved {
  key: string;
  sizeBytes: number;
  sha256: string;
}

/**
 * Tempat menyimpan isi file bukti. Implementasi sekarang: folder (volume Docker). Bisa diganti S3 tanpa
 * mengubah pemanggilnya. Kunci file acak, tidak memakai nama asli. File tidak pernah diubah setelah disimpan.
 */
export interface Storage {
  save(content: Readable, onChunk?: (chunk: Buffer) => void): Promise<Saved>;
  open(key: string): Promise<Readable | null>;
  remove(key: string): Promise<void>;
}

export const KEY = /^\d{4}\/\d{2}\/[0-9a-f]{32}$/;
/** Akhiran nama sementara selama file ditulis. */
export const PARTIAL_SUFFIX = '.sebagian';

export class FolderStorage implements Storage {
  constructor(private readonly root: string) {}

  private path(key: string): string {
    if (!KEY.test(key)) throw new Error(`Kunci file tidak valid: ${key}`);
    return join(this.root, key);
  }

  async save(content: Readable, onChunk?: (chunk: Buffer) => void): Promise<Saved> {
    const now = new Date();
    const key = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${randomBytes(16).toString('hex')}`;
    const path = this.path(key);
    await mkdir(dirname(path), { recursive: true });
    const hash = createHash('sha256');
    let size = 0;
    const meter = new Transform({
      transform(chunk: Buffer, _enc, done) {
        hash.update(chunk);
        size += chunk.length;
        onChunk?.(chunk);
        done(null, chunk);
      },
    });
    // Ditulis ke nama sementara dulu, lalu ditautkan ke nama akhirnya. Penyalin backup (db/backup/lampiran.sh)
    // melewati nama sementara, jadi tidak pernah menyalin file yang belum selesai ditulis.
    // link() gagal kalau nama akhirnya sudah ada: file tidak pernah ditimpa.
    const partial = `${path}${PARTIAL_SUFFIX}`;
    try {
      await pipeline(content, meter, createWriteStream(partial, { flags: 'wx' }));
      await link(partial, path);
    } finally {
      await rm(partial, { force: true });
    }
    return { key, sizeBytes: size, sha256: hash.digest('hex') };
  }

  async open(key: string): Promise<Readable | null> {
    const path = this.path(key);
    try {
      await stat(path);
    } catch {
      return null;
    }
    return createReadStream(path);
  }

  async remove(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }
}

export const STORAGE = Symbol('STORAGE');
