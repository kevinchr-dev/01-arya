import { useSyncExternalStore } from 'react';
import type { ApiError } from '@pelacak/shared';

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiError,
  ) {
    super(body.message);
  }
}

// "Versi baru tersedia": API mengirim X-App-Version. Kalau berbeda dari versi web yang terbuka, tampilkan
// pemberitahuan. Jangan muat ulang otomatis, karena isian form yang sedang diisi akan hilang.
let serverVersion: string | null = null;
const listeners = new Set<() => void>();
function noteVersion(v: string | null) {
  if (v && v !== serverVersion) {
    serverVersion = v;
    listeners.forEach((l) => l());
  }
}
export function useServerVersion(): string | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => serverVersion,
  );
}

export interface ApiInit {
  method?: string;
  body?: unknown;
  /** Dikirim sebagai multipart: isian JSON di bagian "data", file di bagian "files". */
  files?: readonly File[];
  /** Satu kunci per isian form, supaya klik Simpan dua kali atau kirim ulang tidak membuat dua entri. */
  idempotencyKey?: string;
}

export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  let res: Response;
  const headers: Record<string, string> = {};
  let body: BodyInit | undefined;
  if (init.files?.length) {
    const form = new FormData();
    form.append('data', JSON.stringify(init.body ?? {}));
    for (const f of init.files) form.append('files', f, f.name);
    body = form;
  } else if (init.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(init.body);
  }
  if (init.idempotencyKey) headers['Idempotency-Key'] = init.idempotencyKey;
  try {
    res = await fetch(`/api${path}`, {
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      headers,
      body,
    });
  } catch {
    throw new ApiFailure(0, {
      message: 'Tidak bisa terhubung ke server. Isian Anda masih ada; periksa koneksi, lalu simpan lagi.',
    });
  }
  noteVersion(res.headers.get('X-App-Version'));
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const body = (data as ApiError | null) ?? { message: 'Terjadi kesalahan di server.' };
    throw new ApiFailure(res.status, body);
  }
  return data as T;
}

/** Mengunduh file (misalnya ekspor Excel). Error dari server tetap berupa ApiFailure dengan pesannya. */
export async function download(path: string, fallbackName: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { credentials: 'same-origin' });
  } catch {
    throw new ApiFailure(0, { message: 'Tidak bisa terhubung ke server. Periksa koneksi, lalu coba lagi.' });
  }
  noteVersion(res.headers.get('X-App-Version'));
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiError | null;
    throw new ApiFailure(res.status, body ?? { message: 'Terjadi kesalahan di server.' });
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
