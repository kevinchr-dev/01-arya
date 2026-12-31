import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { PERMISSIONS, type Me, type PublicConfig } from '@pelacak/shared';
import { api, useServerVersion } from '../lib/api.ts';
import { useBackupStatus } from '../lib/admin.ts';
import { allowedSections } from '../pages/admin/sections.tsx';
import { Button } from './Button.tsx';
import { AdminIcon, BoardIcon, LogIcon, MenuIcon, ReportIcon, SidebarIcon } from './icons.tsx';
import './AppShell.css';

const ENV_LABEL: Record<PublicConfig['appEnv'], string | null> = {
  development: 'Development',
  stage: 'Stage',
  production: null,
};

export function EnvBadge({ appEnv }: { appEnv: PublicConfig['appEnv'] }) {
  const label = ENV_LABEL[appEnv];
  if (!label) return null;
  // Di development, label membuka /dev.
  return appEnv === 'development' ? (
    <Link className="env-badge" to="/dev">
      {label}
    </Link>
  ) : (
    <span className="env-badge">{label}</span>
  );
}

export function VersionBanner() {
  const server = useServerVersion();
  if (!server || server === __APP_VERSION__) return null;
  return (
    <div className="version-banner" role="status">
      <span>Versi baru tersedia. Simpan pekerjaan Anda, lalu muat ulang.</span>
      <Button variant="primary" onClick={() => window.location.reload()}>
        Muat ulang
      </Button>
    </div>
  );
}

/** PRD §9: peringatan di setiap halaman untuk admin kalau backup terlambat atau arsip WAL gagal. */
function BackupBanner() {
  const { data } = useBackupStatus(true);
  if (!data || (!data.backupStale && !data.archiveFailing)) return null;
  const text = [
    data.backupStale &&
      (data.lastSuccessAt
        ? 'Backup berhasil terakhir sudah lebih dari 26 jam yang lalu.'
        : 'Belum ada backup yang berhasil.'),
    data.archiveFailing && 'Pengarsipan WAL sedang gagal, jadi perubahan terbaru belum ikut ter-backup.',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="notice notice-warn backup-banner" role="alert">
      {text} <Link to="/admin/umum">Lihat keadaan backup</Link>
    </div>
  );
}

export function AppShell({ me, config, children }: { me: Me; config: PublicConfig; children: ReactNode }) {
  const [hidden, setHidden] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const menuButton = useRef<HTMLButtonElement>(null);
  const has = (code: string) => me.permissions.includes(code);

  useEffect(() => setMenuOpen(false), [location.pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    // Pindah dulu, baru hapus sesi di cache, supaya tidak sempat diarahkan ke /login?next=...
    await navigate('/login', { replace: true });
    qc.setQueryData(['me'], null);
    qc.removeQueries({ queryKey: ['board'] });
  };

  const items = [
    { to: '/', label: 'Board', icon: <BoardIcon />, show: has(PERMISSIONS.projectRead) },
    {
      to: '/log',
      label: 'Log',
      icon: <LogIcon />,
      show: has(PERMISSIONS.projectRead) || has(PERMISSIONS.logSystemRead),
    },
    { to: '/laporan', label: 'Laporan', icon: <ReportIcon />, show: has(PERMISSIONS.projectRead) },
    {
      to: '/admin',
      label: 'Admin', // scan-ok: label menu, bukan nama role
      icon: <AdminIcon />,
      show: has(PERMISSIONS.adminManage) || has(PERMISSIONS.userManage),
    },
  ].filter((i) => i.show);

  return (
    <div className={['shell', hidden ? 'sidebar-hidden' : '', menuOpen ? 'menu-open' : ''].join(' ')}>
      <div className="topbar">
        <button
          ref={menuButton}
          type="button"
          className="icon-btn"
          aria-label="Buka menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
        >
          <MenuIcon />
        </button>
        <span className="sidebar-name">{config.appName}</span>
        <EnvBadge appEnv={config.appEnv} />
      </div>

      <nav className="sidebar" aria-label="Menu utama">
        <div className="sidebar-head">
          <div className="sidebar-brand">
            <EnvBadge appEnv={config.appEnv} />
            <span className="sidebar-name">{config.appName}</span>
          </div>
          <button
            type="button"
            className="icon-btn sidebar-close-mobile"
            aria-label="Tutup menu"
            onClick={() => setMenuOpen(false)}
          >
            <SidebarIcon />
          </button>
        </div>
        <ul className="nav">
          {items.map((i) => (
            <li key={i.to}>
              <NavLink to={i.to} end={i.to === '/'}>
                {i.icon}
                {i.label}
              </NavLink>
              {i.to === '/admin' && location.pathname.startsWith('/admin') && (
                <ul className="subnav" aria-label="Menu admin">
                  {allowedSections(me).map((s) => (
                    <li key={s.path}>
                      <NavLink to={`/admin/${s.path}`}>{s.label}</NavLink>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
        <div className="sidebar-user">
          <div className="sidebar-user-head">
            <div className="sidebar-user-id">
              <span className="sidebar-user-name">{me.name}</span>
              <span className="sidebar-user-role">{me.roles.join(', ') || 'Tanpa role'}</span>
            </div>
            <button
              type="button"
              className="icon-btn sidebar-toggle-desktop"
              aria-label="Sembunyikan sidebar"
              onClick={() => setHidden(true)}
            >
              <SidebarIcon />
            </button>
          </div>
          <div className="sidebar-user-actions">
            <Link to="/ganti-password" className="btn btn-text">
              Ganti password
            </Link>
            <Button variant="text" onClick={logout}>
              Keluar
            </Button>
          </div>
        </div>
      </nav>

      {hidden && (
        <button
          type="button"
          className="icon-btn show-sidebar"
          aria-label="Tampilkan sidebar"
          onClick={() => setHidden(false)}
        >
          <SidebarIcon />
        </button>
      )}

      <main className="main" id="isi">
        <div className="main-inner">
          <VersionBanner />
          {has(PERMISSIONS.adminManage) && <BackupBanner />}
          {children}
        </div>
      </main>
    </div>
  );
}
