import type { ReactNode } from 'react';
import { Navigate, useOutletContext } from 'react-router';
import { PERMISSIONS, type Me } from '@pelacak/shared';
import { NoAccessPage } from '../StatusPages.tsx';
import { CalendarAdminPage } from './CalendarAdminPage.tsx';
import { GeneralAdminPage } from './GeneralAdminPage.tsx';
import { MasterAdminPage } from './MasterAdminPage.tsx';
import { PrioritiesAdminPage } from './PrioritiesAdminPage.tsx';
import { RolesAdminPage } from './RolesAdminPage.tsx';
import { SlaAdminPage } from './SlaAdminPage.tsx';
import { StagesAdminPage } from './StagesAdminPage.tsx';
import { UsersAdminPage } from './UsersAdminPage.tsx';
import { VendorsAdminPage } from './VendorsAdminPage.tsx';
import './admin.css';

/** Menu admin, urut seperti gambar 10 sampai 16. Vendor dan role belum ada di mockup. */
export const ADMIN_SECTIONS: { path: string; label: string; permission: string; page: () => ReactNode }[] = [
  { path: 'sla', label: 'SLA', permission: PERMISSIONS.adminManage, page: () => <SlaAdminPage /> },
  {
    path: 'prioritas',
    label: 'Prioritas',
    permission: PERMISSIONS.adminManage,
    page: () => <PrioritiesAdminPage />,
  },
  {
    path: 'alur-kerja',
    label: 'Alur kerja',
    permission: PERMISSIONS.adminManage,
    page: () => <StagesAdminPage />,
  },
  {
    path: 'kalender',
    label: 'Kalender',
    permission: PERMISSIONS.adminManage,
    page: () => <CalendarAdminPage />,
  },
  {
    path: 'data-master',
    label: 'Data master',
    permission: PERMISSIONS.adminManage,
    page: () => <MasterAdminPage />,
  },
  {
    path: 'vendor',
    label: 'Vendor dan kontak',
    permission: PERMISSIONS.adminManage,
    page: () => <VendorsAdminPage />,
  },
  { path: 'pengguna', label: 'Pengguna', permission: PERMISSIONS.userManage, page: () => <UsersAdminPage /> },
  {
    path: 'role',
    label: 'Role dan izin',
    permission: PERMISSIONS.userManage,
    page: () => <RolesAdminPage />,
  },
  { path: 'umum', label: 'Umum', permission: PERMISSIONS.adminManage, page: () => <GeneralAdminPage /> },
];

export const allowedSections = (me: Me) =>
  ADMIN_SECTIONS.filter((s) => me.permissions.includes(s.permission));

/** /admin membuka menu pertama yang boleh dibuka. */
export function AdminIndex() {
  const { me } = useOutletContext<{ me: Me }>();
  const first = allowedSections(me)[0];
  return first ? <Navigate to={`/admin/${first.path}`} replace /> : <NoAccessPage />;
}

export function AdminSection({ path }: { path: string }) {
  const { me } = useOutletContext<{ me: Me }>();
  const s = ADMIN_SECTIONS.find((x) => x.path === path)!;
  return me.permissions.includes(s.permission) ? <>{s.page()}</> : <NoAccessPage />;
}
