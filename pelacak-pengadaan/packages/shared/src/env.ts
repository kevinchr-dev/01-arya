export const APP_ENVS = ['development', 'stage', 'production'] as const;
export type AppEnv = (typeof APP_ENVS)[number];

export function appEnvError(value: string | undefined): string | null {
  if ((APP_ENVS as readonly string[]).includes(value ?? '')) return null;
  const now = value === undefined || value === '' ? 'kosong' : `"${value}"`;
  return `APP_ENV wajib diisi dengan development, stage, atau production. Nilai sekarang: ${now}. Periksa file .env.`;
}
