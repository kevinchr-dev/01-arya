import '@fontsource-variable/inter';
import './ui/tokens.css';
import './ui/base.css';
import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, Navigate, Outlet, RouterProvider, useLocation } from 'react-router';
import { PERMISSIONS } from '@pelacak/shared';
import { useConfig, useMe } from './lib/session.ts';
import { AppShell } from './ui/AppShell.tsx';
import { ToastProvider } from './ui/index.ts';
import { ChangePasswordPage } from './pages/ChangePasswordPage.tsx';
import { DevPage } from './pages/DevPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { PlaceholderPage } from './pages/PlaceholderPage.tsx';
import { ErrorPage, LoadingPage, NoAccessPage, NotFoundPage } from './pages/StatusPages.tsx';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

/** Memuat config publik dan sesi, lalu meneruskannya ke halaman. */
function Boot({
  children,
}: {
  children: (ctx: {
    config: NonNullable<ReturnType<typeof useConfig>['data']>;
    me: ReturnType<typeof useMe>['data'];
  }) => ReactNode;
}) {
  const config = useConfig();
  const me = useMe();
  if (config.isPending || me.isPending) return <LoadingPage />;
  if (config.isError)
    return <ErrorPage message={config.error.message} onRetry={() => void config.refetch()} />;
  if (me.isError) return <ErrorPage message={me.error.message} onRetry={() => void me.refetch()} />;
  return <>{children({ config: config.data, me: me.data })}</>;
}

/** Halaman yang butuh login. Pengguna dengan password awal diarahkan ke ganti password. */
function Protected({ permission }: { permission?: string[] }) {
  const location = useLocation();
  return (
    <Boot>
      {({ config, me }) => {
        if (!me) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
        if (me.mustChangePassword) {
          return location.pathname === '/ganti-password' ? (
            <ChangePasswordPage me={me} />
          ) : (
            <Navigate to="/ganti-password" replace />
          );
        }
        const allowed = !permission || permission.some((p) => me.permissions.includes(p));
        return (
          <AppShell me={me} config={config}>
            {allowed ? <Outlet context={{ me, config }} /> : <NoAccessPage />}
          </AppShell>
        );
      }}
    </Boot>
  );
}

function ChangePasswordRoute() {
  return <Boot>{({ me }) => (me ? <ChangePasswordPage me={me} /> : <Navigate to="/login" replace />)}</Boot>;
}

const router = createBrowserRouter([
  {
    path: '/login',
    element: <Boot>{({ config, me }) => <LoginPage config={config} me={me ?? null} />}</Boot>,
  },
  // /dev hanya ada di development. Server web menjawab 404 di mode lain; di sini dijaga sekali lagi.
  {
    path: '/dev',
    element: (
      <Boot>
        {({ config }) => (config.appEnv === 'development' ? <DevPage config={config} /> : <NotFoundPage />)}
      </Boot>
    ),
  },
  {
    element: <Protected />,
    children: [{ path: '/ganti-password', element: <ChangePasswordRoute /> }],
  },
  {
    element: <Protected permission={[PERMISSIONS.projectRead]} />,
    children: [{ path: '/', element: <PlaceholderPage title="Pengadaan" /> }],
  },
  {
    element: <Protected permission={[PERMISSIONS.projectRead, PERMISSIONS.logSystemRead]} />,
    children: [{ path: '/log', element: <PlaceholderPage title="Log" /> }],
  },
  {
    element: <Protected permission={[PERMISSIONS.adminManage, PERMISSIONS.userManage]} />,
    children: [{ path: '/admin', element: <PlaceholderPage title="Admin" /> }], // scan-ok: judul halaman, bukan nama role
  },
  { path: '*', element: <NotFoundPage /> },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
