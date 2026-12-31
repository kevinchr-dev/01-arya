import { fileTypeFromBuffer } from 'file-type';

/** Jumlah byte awal yang cukup untuk mengenali jenis file dari isinya. */
export const SNIFF_BYTES = 4100;

const OOXML = 'application/vnd.openxmlformats-officedocument';
const ACCEPTED = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
  `${OOXML}.wordprocessingml.document`,
  `${OOXML}.spreadsheetml.sheet`,
  `${OOXML}.presentationml.presentation`,
]);
// Dokumen Office lama (.doc, .xls, .ppt) berbentuk CFB; jenis persisnya hanya bisa dibedakan dari ekstensinya.
const LEGACY_OFFICE: Record<string, string> = {
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
};

/** Yang boleh tampil langsung di browser. Selain ini selalu diunduh. */
export const INLINE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

/** Jenis file dari ISINYA, bukan dari ekstensi atau keterangan browser. null = tidak diterima. */
export async function detectKind(head: Buffer, fileName: string): Promise<string | null> {
  const found = await fileTypeFromBuffer(head);
  if (!found) return null;
  if (ACCEPTED.has(found.mime)) return found.mime;
  if (found.mime === 'application/x-cfb') {
    const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
    return LEGACY_OFFICE[ext] ?? null;
  }
  return null;
}
