import { HttpStatus } from '@nestjs/common';
import busboy from 'busboy';
import type { Request } from 'express';
import { AppError } from '../common/errors.js';
import { detectKind, SNIFF_BYTES } from './file-kind.js';
import type { Storage } from './storage.js';

export interface UploadedFile {
  fileName: string;
  mimeType: string;
  storageKey: string;
  sizeBytes: number;
  sha256: string;
}

export interface Parsed {
  data: unknown;
  files: UploadedFile[];
}

const MAX_FILES = 20;

/**
 * Membaca request: JSON biasa, atau multipart dengan bagian "data" (JSON) dan bagian "files".
 * Ukuran setiap file diperiksa sambil diterima, SHA-256 dihitung server, jenisnya dikenali dari isinya.
 * Kalau ada yang gagal, file yang sudah tersimpan dihapus lagi sebelum error dikirim.
 */
export async function readUpload(req: Request, storage: Storage, maxMb: number): Promise<Parsed> {
  if (!req.is('multipart/form-data')) return { data: req.body as unknown, files: [] };
  const maxBytes = maxMb * 1024 * 1024;
  const files: UploadedFile[] = [];
  const pending: Promise<void>[] = [];
  let data: unknown = undefined;
  let failure: AppError | null = null;
  const fail = (e: AppError) => {
    failure ??= e;
  };

  await new Promise<void>((resolve, reject) => {
    let bb: busboy.Busboy;
    try {
      bb = busboy({
        headers: req.headers,
        // Busboy menandai 'limit' saat ukuran MENCAPAI fileSize; +1 supaya file tepat sebesar batas tetap diterima.
        limits: { fileSize: maxBytes + 1, files: MAX_FILES, fields: 5, fieldSize: 1024 * 1024 },
        defParamCharset: 'utf8',
      });
    } catch {
      reject(new AppError(HttpStatus.BAD_REQUEST, 'Isi request tidak valid.'));
      return;
    }
    bb.on('field', (name, value) => {
      if (name !== 'data') return;
      try {
        data = JSON.parse(value);
      } catch {
        fail(new AppError(HttpStatus.BAD_REQUEST, 'Isi request tidak valid.'));
      }
    });
    bb.on('file', (name, stream, info) => {
      const fileName = (info.filename || 'file').slice(0, 255);
      if (name !== 'files') {
        stream.resume();
        return;
      }
      let head = Buffer.alloc(0);
      let tooBig = false;
      stream.on('limit', () => {
        tooBig = true;
      });
      pending.push(
        storage
          .save(stream, (chunk) => {
            if (head.length < SNIFF_BYTES) head = Buffer.concat([head, chunk]).subarray(0, SNIFF_BYTES);
          })
          .then(async (saved) => {
            const mimeType = tooBig ? null : await detectKind(head, fileName);
            if (tooBig || !mimeType || saved.sizeBytes === 0) {
              await storage.remove(saved.key);
              fail(
                new AppError(
                  HttpStatus.UNPROCESSABLE_ENTITY,
                  tooBig
                    ? `File ${fileName} lebih dari ${maxMb} MB. Perkecil atau pilih file lain.`
                    : `File ${fileName} tidak diterima. Gunakan JPG, PNG, WebP, HEIC, PDF, atau dokumen Office.`,
                  { fields: { files: 'File tidak diterima.' } },
                ),
              );
              return;
            }
            files.push({ fileName, mimeType, storageKey: saved.key, ...saved });
          })
          .catch(() => fail(new AppError(HttpStatus.BAD_REQUEST, 'Unggahan terputus. Coba lagi.'))),
      );
    });
    bb.on('filesLimit', () =>
      fail(new AppError(HttpStatus.UNPROCESSABLE_ENTITY, `Paling banyak ${MAX_FILES} file sekali simpan.`)),
    );
    bb.on('error', () => {
      fail(new AppError(HttpStatus.BAD_REQUEST, 'Unggahan terputus. Coba lagi.'));
      resolve();
    });
    bb.on('close', () => resolve());
    req.on('aborted', () => {
      fail(new AppError(HttpStatus.BAD_REQUEST, 'Unggahan terputus. Coba lagi.'));
      resolve();
    });
    req.pipe(bb);
  });
  await Promise.allSettled(pending);
  if (failure) {
    await removeAll(storage, files);
    throw failure;
  }
  return { data, files };
}

export async function removeAll(storage: Storage, files: readonly UploadedFile[]): Promise<void> {
  await Promise.allSettled(files.map((f) => storage.remove(f.storageKey)));
}
