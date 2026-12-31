import { useOutletContext } from 'react-router';
import type { MasterData, Me, PublicConfig } from '@pelacak/shared';

/** Data master dari config (sudah dimuat untuk semua halaman); diperbarui setelah Simpan di admin. */
export function useAdminMaster(): MasterData {
  const { config } = useOutletContext<{ me: Me; config: PublicConfig }>();
  return config.master!;
}
export function useAdminMe(): Me {
  return useOutletContext<{ me: Me; config: PublicConfig }>().me;
}
