import type { Versioned } from '@pelacak/shared';
import { tempKey } from './AdminFrame.tsx';

/** Satu baris di draf halaman admin. */
export type Draft<T> = T & {
  key: string;
  isNew: boolean;
  /** Keadaan di server saat dimuat, untuk peringatan dan supaya baris yang tidak diubah dikirim apa adanya. */
  origDeleted: boolean;
  origActive: boolean;
};

export function fromRows<T extends Versioned>(rows: T[]): Draft<T>[] {
  return rows.map((r) => ({
    ...r,
    key: r.id,
    isNew: false,
    origDeleted: r.deleted,
    origActive: (r as { isActive?: boolean }).isActive ?? true,
  }));
}

export function newRow<T>(fields: T): Draft<T & Versioned> {
  return {
    ...fields,
    id: '',
    version: '',
    deleted: false,
    key: tempKey(),
    isNew: true,
    origDeleted: false,
    origActive: true,
  };
}

/** id, version, dan deleted untuk dikirim: baris baru tanpa id; deleted hanya dikirim kalau berubah. */
export function ref(r: Draft<Versioned>) {
  if (r.isNew) return {};
  return { id: r.id, version: r.version, ...(r.deleted !== r.origDeleted ? { deleted: r.deleted } : {}) };
}

export function patchRow<T extends { key: string }>(rows: T[], key: string, patch: Partial<T>): T[] {
  return rows.map((r) => (r.key === key ? { ...r, ...patch } : r));
}

/** Hapus: baris baru dibuang dari draf, baris lama ditandai (disimpan sebagai deleted_at). */
export function removeRow<T extends Draft<Versioned>>(rows: T[], key: string): T[] {
  const row = rows.find((r) => r.key === key);
  if (row?.isNew) return rows.filter((r) => r.key !== key);
  return patchRow(rows, key, { deleted: true } as Partial<T>);
}

/** Error isian dari server, dikunci dengan nama field seperti rows.3.name. */
export const fieldError =
  (errors: Record<string, string>, prefix: string, i: number) =>
  (field: string): string | undefined =>
    errors[`${prefix}.${i}.${field}`];

/** Pesan error yang tidak menempel ke isian yang sedang tampil, supaya tidak hilang diam-diam. */
export function looseErrors(errors: Record<string, string>, shown: (key: string) => boolean): string[] {
  return Object.entries(errors)
    .filter(([k]) => !shown(k))
    .map(([, v]) => v);
}
