import { SetMetadata } from '@nestjs/common';
import type { PermissionCode } from '@pelacak/shared';

/**
 * Setiap endpoint WAJIB menyatakan aksesnya dengan salah satu decorator di bawah.
 * Endpoint tanpa pernyataan ditolak oleh AccessGuard.
 */
export type Access = { kind: 'public' } | { kind: 'login' } | { kind: 'permission'; anyOf: PermissionCode[] };

export const ACCESS_KEY = 'pelacak:access';

/** Tanpa login. */
export const Public = () => SetMetadata(ACCESS_KEY, { kind: 'public' } satisfies Access);
/** Cukup login. */
export const LoginOnly = () => SetMetadata(ACCESS_KEY, { kind: 'login' } satisfies Access);
/** Login dan punya salah satu izin. */
export const Permission = (...anyOf: [PermissionCode, ...PermissionCode[]]) =>
  SetMetadata(ACCESS_KEY, { kind: 'permission', anyOf } satisfies Access);

/** Request ini tidak dicatat ke log sistem (hanya untuk pemeriksaan kesehatan). */
export const SKIP_LOG_KEY = 'pelacak:skip-log';
export const SkipLog = () => SetMetadata(SKIP_LOG_KEY, true);

/** Jenis data yang dibaca, untuk resource_type/resource_id di log read. */
export const RESOURCE_KEY = 'pelacak:resource';
export interface ResourceMeta {
  type: string;
  idParam?: string;
}
export const LogResource = (type: string, idParam?: string) =>
  SetMetadata(RESOURCE_KEY, { type, idParam } satisfies ResourceMeta);
