import { hash, verify } from '@node-rs/argon2';

// Algorithm.Argon2id = 2. Ditulis sebagai angka karena Algorithm adalah const enum (tidak bisa dipakai dengan isolatedModules).
const OPTIONS = { algorithm: 2 } as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

let dummy: Promise<string> | null = null;

/** Memeriksa password. Kalau penggunanya tidak ada, tetap menghitung hash supaya lamanya sama. */
export async function verifyPassword(
  storedHash: string | null | undefined,
  password: string,
): Promise<boolean> {
  if (!storedHash) {
    dummy ??= hashPassword('bukan-password-siapa-pun');
    await verify(await dummy, password).catch(() => false);
    return false;
  }
  return verify(storedHash, password).catch(() => false);
}
