export const MENU_SECTIONS = {
  overview: { label: false },
  work: { label: true },
  calls: { label: true },
  connect: { label: true },
  manage: { label: true },
  system: { label: false, bottom: true },
};

export const MENU_ITEMS = [
  {
    key: 'home',
    section: 'overview',
    path: '/home',
    icon: (
      <path
        d="M3 10.5 12 3l9 7.5M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    ),
  },
  {
    key: 'news',
    section: 'overview',
    path: '/news',
    icon: (
      <>
        <path
          d="M4 5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v14a2 2 0 0 0 2 2H6a2 2 0 0 1-2-2V5Z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path d="M16 9h3a1 1 0 0 1 1 1v9a2 2 0 0 1-2 2" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        <path d="M8 8h4M8 12h4M8 16h2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
  },
  {
    key: 'schedule',
    section: 'work',
    path: '/schedule',
    icon: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="2" stroke="currentColor" strokeWidth="2" />
        <path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
  },
  {
    key: 'assignments',
    section: 'work',
    path: '/assignments',
    icon: (
      <>
        <rect x="5" y="4" width="14" height="17" rx="2" stroke="currentColor" strokeWidth="2" />
        <path d="M9 3h6v3H9zM9 11h6M9 15h6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
  },
  {
    key: 'dialer',
    section: 'calls',
    path: '/dialer',
    permission: 'calls.click_to_call',
    icon: (
      <>
        <circle cx="6" cy="4" r="1.6" fill="currentColor" />
        <circle cx="12" cy="4" r="1.6" fill="currentColor" />
        <circle cx="18" cy="4" r="1.6" fill="currentColor" />
        <circle cx="6" cy="10" r="1.6" fill="currentColor" />
        <circle cx="12" cy="10" r="1.6" fill="currentColor" />
        <circle cx="18" cy="10" r="1.6" fill="currentColor" />
        <circle cx="6" cy="16" r="1.6" fill="currentColor" />
        <circle cx="12" cy="16" r="1.6" fill="currentColor" />
        <circle cx="18" cy="16" r="1.6" fill="currentColor" />
        <circle cx="12" cy="21.5" r="1.6" fill="currentColor" />
      </>
    ),
  },
  {
    key: 'calls',
    section: 'calls',
    path: '/calls',
    permission: ['calls.view_own', 'calls.view_all'],
    icon: (
      <>
        <path
          d="M4 5c0-.6.4-1 1-1h2.2c.5 0 .9.3 1 .8l.7 2.9c.1.4 0 .9-.4 1.2L7 10.4a12 12 0 0 0 6.6 6.6l1.5-1.5c.3-.3.8-.4 1.2-.4l2.9.7c.5.1.8.5.8 1V19c0 .6-.4 1-1 1h-1C9.9 20 4 14.1 4 6.9V6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    ),
  },
  {
    key: 'voicemail',
    section: 'calls',
    path: '/voicemail',
    icon: (
      <>
        <circle cx="6.5" cy="12" r="3.5" stroke="currentColor" strokeWidth="2" />
        <circle cx="17.5" cy="12" r="3.5" stroke="currentColor" strokeWidth="2" />
        <path d="M6.5 15.5h11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
  },
  {
    key: 'call-stats',
    section: 'calls',
    path: '/call-stats',
    permission: 'calls.view_all',
    icon: (
      <path
        d="M4 20h16M7 16v-5M12 16V6M17 16v-8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    ),
  },
  {
    key: 'chat',
    section: 'connect',
    path: '/chat',
    permission: 'chat.use',
    icon: (
      <path
        d="M4 5h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H9l-4 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    ),
  },
  {
    key: 'support',
    section: 'connect',
    path: '/support',
    icon: (
      <>
        <path d="M4 14v-2a8 8 0 0 1 16 0v2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <rect x="3" y="13" width="4" height="7" rx="1.5" stroke="currentColor" strokeWidth="2" />
        <rect x="17" y="13" width="4" height="7" rx="1.5" stroke="currentColor" strokeWidth="2" />
      </>
    ),
  },
  {
    key: 'conference',
    section: 'connect',
    path: '/conference',
    permission: 'conference.join',
    icon: (
      <>
        <rect x="3" y="6" width="13" height="12" rx="2" stroke="currentColor" strokeWidth="2" />
        <path d="m16 10.5 5-3v9l-5-3" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      </>
    ),
  },
  {
    key: 'staff',
    section: 'manage',
    path: '/staff',
    permission: 'staff.view',
    icon: (
      <>
        <circle cx="9" cy="8" r="3" stroke="currentColor" strokeWidth="2" />
        <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <circle cx="17" cy="8" r="2.4" stroke="currentColor" strokeWidth="2" />
        <path d="M15.5 14.3c2.6.4 4.5 2.6 4.5 5.7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
  },
  {
    key: 'departments',
    section: 'manage',
    path: '/departments',
    permission: 'staff.view',
    icon: (
      <>
        <path
          d="M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16M15 10h4a1 1 0 0 1 1 1v10M3 21h18"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M8 8h3M8 12h3M8 16h3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
  },
  {
    key: 'accounts',
    section: 'manage',
    path: '/accounts',
    permission: 'accounts.manage',
    icon: (
      <>
        <path
          d="M12 3 5 6v5c0 4.4 3 8.3 7 10 4-1.7 7-5.6 7-10V6l-7-3Z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="10.5" r="2.2" stroke="currentColor" strokeWidth="2" />
        <path
          d="M8.5 16.5c.8-1.6 2-2.4 3.5-2.4s2.7.8 3.5 2.4"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </>
    ),
  },
  {
    key: 'settings',
    section: 'system',
    path: '/settings',
    icon: (
      <>
        <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="2" />
        <path
          d="M19.4 13a7.6 7.6 0 0 0 0-2l2-1.5-2-3.4-2.4.6a7.6 7.6 0 0 0-1.7-1L14.8 3h-4l-.5 2.7a7.6 7.6 0 0 0-1.7 1l-2.4-.6-2 3.4 2 1.5a7.6 7.6 0 0 0 0 2l-2 1.5 2 3.4 2.4-.6a7.6 7.6 0 0 0 1.7 1l.5 2.7h4l.5-2.7a7.6 7.6 0 0 0 1.7-1l2.4.6 2-3.4z"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
      </>
    ),
  },
];

// Tài khoản được mở mục / trang này không
export function hasMenuPermission(item, permissions) {
  if (!item.permission) return true;
  return [].concat(item.permission).some((p) => permissions.includes(p));
}

// Mục menu ứng với đường dẫn đang mở
export function findMenuItem(pathname) {
  return MENU_ITEMS.find((item) => pathname === item.path || pathname.startsWith(`${item.path}/`));
}
