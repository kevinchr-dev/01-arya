// Ikon garis sederhana buatan sendiri (bukan ikon Apple).
const common = {
  width: 22,
  height: 22,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

export const BoardIcon = () => (
  <svg {...common}>
    <rect x="3" y="4" width="4.5" height="16" rx="1.5" />
    <rect x="9.75" y="4" width="4.5" height="11" rx="1.5" />
    <rect x="16.5" y="4" width="4.5" height="13.5" rx="1.5" />
  </svg>
);
export const LogIcon = () => (
  <svg {...common}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);
export const AdminIcon = () => (
  <svg {...common}>
    <path d="M4 7h16M4 17h16" />
    <circle cx="9" cy="7" r="2.2" fill="var(--bg-sidebar)" />
    <circle cx="15" cy="17" r="2.2" fill="var(--bg-sidebar)" />
  </svg>
);
export const MenuIcon = () => (
  <svg {...common}>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </svg>
);
export const SidebarIcon = () => (
  <svg {...common}>
    <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
    <path d="M9 4.5v15" />
  </svg>
);

export const InfoIcon = () => (
  <svg {...common} width={18} height={18}>
    <circle cx="12" cy="12" r="9.5" />
    <path d="M12 11v5.5M12 7.5v.1" />
  </svg>
);
export const ChevronLeftIcon = () => (
  <svg {...common} width={20} height={20}>
    <path d="M15 5l-7 7 7 7" />
  </svg>
);
export const SearchIcon = () => (
  <svg {...common} width={20} height={20}>
    <circle cx="10.5" cy="10.5" r="6.5" />
    <path d="m15.5 15.5 4.5 4.5" />
  </svg>
);
export const ReportIcon = () => (
  <svg {...common}>
    <path d="M4 20h16" />
    <rect x="5" y="11" width="3.5" height="6" rx="1" />
    <rect x="10.25" y="6" width="3.5" height="11" rx="1" />
    <rect x="15.5" y="9" width="3.5" height="8" rx="1" />
  </svg>
);
