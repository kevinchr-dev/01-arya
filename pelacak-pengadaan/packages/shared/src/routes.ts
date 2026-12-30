import data from './routes.json' with { type: 'json' };

export interface WebRoute {
  path: string;
  devOnly?: boolean;
}

export const WEB_ROUTES: readonly WebRoute[] = data.routes;

/** Mencocokkan alamat dengan pola rute. Bagian ":nama" cocok dengan satu segmen apa pun. */
export function matchesRoute(pattern: string, pathname: string): boolean {
  const a = pattern.split('/').filter(Boolean);
  const b = pathname.split('/').filter(Boolean);
  return a.length === b.length && a.every((seg, i) => seg.startsWith(':') || seg === b[i]);
}

export function isKnownWebRoute(pathname: string, isDevelopment: boolean): boolean {
  return WEB_ROUTES.some((r) => (isDevelopment || !r.devOnly) && matchesRoute(r.path, pathname));
}
