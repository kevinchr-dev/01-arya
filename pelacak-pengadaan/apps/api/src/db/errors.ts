// Pemetaan error PostgreSQL ke HTTP. Pesan mentah dari constraint biasa tidak pernah dikirim ke pengguna.

/** Nama constraint unik -> pesan untuk pengguna. */
const UNIQUE_MESSAGES: Record<string, string> = {
  users_username_key: 'Username ini sudah dipakai.',
  users_email_key: 'Email ini sudah dipakai.',
  requisitions_number_key: 'Nomor RF ini sudah dipakai. Batalkan dulu RF lama kalau ingin memakainya lagi.',
  purchase_orders_number_key: 'Nomor PO/SPK ini sudah dipakai.',
  purchase_orders_one_per_rf: 'RF ini sudah punya PO/SPK. Batalkan dulu kalau ingin menggantinya.',
  handovers_one_per_po: 'PO/SPK ini sudah punya BAST. Batalkan dulu kalau ingin menggantinya.',
  package_vendors_key: 'Vendor ini sudah diundang ke paket ini.',
  package_vendors_winner_key: 'Paket ini sudah punya pemenang.',
  packages_name_key: 'Nama paket ini sudah ada di project ini.',
  vendors_name_key: 'Vendor dengan nama ini sudah ada. Pilih dari daftar.',
  commitment_results_commitment_id_key: 'Janji ini sudah ditandai.',
  attachment_redactions_attachment_id_key: 'Isi file ini sudah dihapus.',
  idempotency_keys_user_id_key_key: 'Isian ini sedang disimpan. Tunggu sebentar.',
  parties_name_key: 'Nama pemegang ini sudah ada.',
  priorities_code_key: 'Kode prioritas ini sudah dipakai.',
  priorities_level_key: 'Tingkat prioritas ini sudah dipakai prioritas lain. Muat ulang halaman.',
  package_types_name_key: 'Nama jenis paket ini sudah ada.',
  channels_name_key: 'Nama kanal ini sudah ada.',
  document_types_name_key: 'Nama jenis dokumen ini sudah ada.',
  reasons_name_key: 'Nama alasan ini sudah ada untuk jenis yang sama.',
  workflows_name_key: 'Nama alur kerja ini sudah ada.',
  stages_name_key: 'Nama tahap ini sudah ada di alur kerja ini.',
  sla_policies_key: 'Target untuk kombinasi ini sudah ada. Muat ulang halaman.',
  holidays_day_key: 'Tanggal ini sudah ada di daftar hari libur.',
  roles_name_key: 'Nama role ini sudah ada.',
  user_roles_key: 'Pengguna ini sudah punya role tersebut.',
  role_permissions_key: 'Role ini sudah punya izin tersebut.',
};

export interface MappedDbError {
  status: number;
  message: string;
  /** true = bug aplikasi, perlu dicatat lengkap. */
  isBug: boolean;
}

interface PgLikeError {
  code?: unknown;
  constraint?: unknown;
  message?: unknown;
}

export function isPgError(err: unknown): err is PgLikeError & { code: string } {
  return (
    typeof err === 'object' &&
    err !== null &&
    typeof (err as PgLikeError).code === 'string' &&
    /^[0-9A-Z]{5}$/.test((err as PgLikeError).code as string)
  );
}

export function mapDbError(err: PgLikeError & { code: string }): MappedDbError {
  const constraint = typeof err.constraint === 'string' ? err.constraint : undefined;
  // RAISE EXCEPTION buatan kita tidak membawa nama constraint, dan pesannya sudah ditulis untuk pengguna.
  const ownMessage = constraint === undefined && typeof err.message === 'string' ? err.message : undefined;
  switch (err.code) {
    case '23505':
      return {
        status: 409,
        message: (constraint && UNIQUE_MESSAGES[constraint]) ?? 'Data ini sudah ada.',
        isBug: false,
      };
    case '23514':
      return { status: 422, message: ownMessage ?? 'Isian tidak memenuhi aturan. Periksa lagi.', isBug: false };
    case '23001':
      return { status: 409, message: ownMessage ?? 'Data ini tidak boleh dihapus atau diubah.', isBug: false };
    case '23503':
      return { status: 422, message: 'Data yang dirujuk tidak ditemukan. Muat ulang halaman.', isBug: false };
    case '42501':
      return { status: 500, message: 'Terjadi kesalahan di server.', isBug: true };
    default:
      return { status: 500, message: 'Terjadi kesalahan di server.', isBug: true };
  }
}
