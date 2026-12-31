import './zod-config.ts';
import '@fontsource-variable/inter';
import './ui/tokens.css';
import './ui/base.css';
import './ui/components.css';
import './ui/form.css';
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
import { BoardPage } from './pages/BoardPage.tsx';
import { NewProjectPage } from './pages/NewProjectPage.tsx';
import { FollowUpRoute } from './pages/FollowUpSheet.tsx';
import { PackagePage } from './pages/package/PackagePage.tsx';
import { LogPage } from './pages/log/LogPage.tsx';
import { ReportPage } from './pages/log/ReportPage.tsx';
import { ADMIN_SECTIONS, AdminIndex, AdminSection } from './pages/admin/sections.tsx';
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
  const me = useMe();
  const config = useConfig(me.data, !me.isPending);
  if (me.isPending || config.isPending) return <LoadingPage />;
  if (config.isError)
    return <ErrorPage message={config.error.message} onRetry={() => void config.refetch()} />;
  if (me.isError) return <ErrorPage message={me.error.message} onRetry={() => void me.refetch()} />;
  return <>{children({ config: config.data, me: me.data })}</>;
}

/**
 * Halaman yang butuh login. Pengguna dengan password awal diarahkan ke ganti password.
 * bare: tanpa sidebar, untuk form satu halaman penuh seperti Project baru.
 */
function Protected({ permission, bare = false }: { permission?: string[]; bare?: boolean }) {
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
        // Data master selalu ikut untuk sesi yang sah. Kalau tidak ada, sesinya sudah berakhir di server.
        if (!config.master)
          return (
            <ErrorPage
              message="Sesi Anda sudah berakhir. Muat ulang halaman, lalu login lagi."
              onRetry={() => window.location.reload()}
            />
          );
        const allowed = !permission || permission.some((p) => me.permissions.includes(p));
        if (bare) return allowed ? <Outlet context={{ me, config }} /> : <NoAccessPage />;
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
    children: [
      {
        path: '/',
        element: <BoardPage />,
        // Follow up muncul sebagai lembar di atas board, dengan alamatnya sendiri.
        children: [{ path: 'follow-up/:packageId', element: <FollowUpRoute parent={() => '/'} /> }],
      },
      {
        path: '/paket/:packageId',
        element: <PackagePage />,
        children: [{ path: 'follow-up', element: <FollowUpRoute parent={(id) => `/paket/${id}`} /> }],
      },
    ],
  },
  {
    element: <Protected permission={[PERMISSIONS.projectWrite]} bare />,
    children: [{ path: '/project-baru', element: <NewProjectPage /> }],
  },
  {
    element: <Protected permission={[PERMISSIONS.projectRead, PERMISSIONS.logSystemRead]} />,
    children: [{ path: '/log', element: <LogPage /> }],
  },
  {
    element: <Protected permission={[PERMISSIONS.projectRead]} />,
    children: [{ path: '/laporan', element: <ReportPage /> }],
  },
  {
    element: <Protected permission={[PERMISSIONS.adminManage, PERMISSIONS.userManage]} />,
    children: [
      { path: '/admin', element: <AdminIndex /> },
      ...ADMIN_SECTIONS.map((s) => ({ path: `/admin/${s.path}`, element: <AdminSection path={s.path} /> })),
    ],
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
