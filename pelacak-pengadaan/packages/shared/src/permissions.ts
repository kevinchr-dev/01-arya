/**
 * Kode izin. Daftarnya ditentukan kode aplikasi (tabel permissions), pembagiannya ke role diatur di admin panel.
 * Kode memeriksa izin, bukan nama role.
 */
export const PERMISSIONS = {
  projectRead: 'project.read',
  projectWrite: 'project.write',
  projectDelete: 'project.delete',
  followupWrite: 'followup.write',
  logSystemRead: 'log.system.read',
  adminManage: 'admin.manage',
  userManage: 'user.manage',
  eventCorrectOwn: 'event.correct_own',
  eventCorrectAny: 'event.correct_any',
  attachmentRedact: 'attachment.redact',
} as const;

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];
