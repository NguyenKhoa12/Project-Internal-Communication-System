export const ROLES = ['admin', 'board', 'manager', 'support', 'it', 'academic', 'operator', 'lecturer', 'employee'];

export const PERMISSIONS = [
  { id: 'calls.view_own', group: 'calls' },
  { id: 'calls.view_all', group: 'calls' },
  { id: 'calls.click_to_call', group: 'calls' },
  { id: 'chat.use', group: 'contact' },
  { id: 'chat.department_group', group: 'contact' },
  { id: 'conference.join', group: 'contact' },
  { id: 'conference.create', group: 'contact' },
  { id: 'support.reply', group: 'contact' },
  { id: 'staff.view', group: 'staff' },
  { id: 'staff.manage', group: 'staff' },
  { id: 'schedule.manage', group: 'staff' },
  { id: 'notifications.send', group: 'notifications' },
  { id: 'accounts.manage', group: 'system' },
  { id: 'system.settings', group: 'system' },
];

export const DEFAULT_ROLE_PERMISSIONS = {
  admin: PERMISSIONS.map((p) => p.id),
  board: [
    'calls.view_own',
    'calls.view_all',
    'calls.click_to_call',
    'chat.use',
    'chat.department_group',
    'conference.join',
    'conference.create',
    'staff.view',
    'notifications.send',
  ],
  manager: [
    'calls.view_own',
    'calls.view_all',
    'calls.click_to_call',
    'chat.use',
    'chat.department_group',
    'conference.join',
    'conference.create',
    'staff.view',
    'staff.manage',
    'schedule.manage',
    'notifications.send',
  ],
  support: ['calls.view_own', 'calls.click_to_call', 'chat.use', 'conference.join', 'staff.view', 'support.reply'],
  it: [
    'calls.view_own',
    'calls.view_all',
    'calls.click_to_call',
    'chat.use',
    'conference.join',
    'staff.view',
    'accounts.manage',
  ],
  academic: [
    'calls.view_own',
    'calls.click_to_call',
    'chat.use',
    'conference.join',
    'conference.create',
    'staff.view',
    'schedule.manage',
    'notifications.send',
  ],
  operator: ['calls.view_own', 'calls.view_all', 'calls.click_to_call', 'chat.use', 'conference.join', 'staff.view'],
  lecturer: ['calls.view_own', 'calls.click_to_call', 'chat.use', 'conference.join', 'staff.view'],
  employee: ['calls.view_own', 'calls.click_to_call', 'chat.use', 'conference.join', 'staff.view'],
};

export const ROLE_BOUND_PERMISSIONS = {
  'support.reply': ['admin', 'support'],
};

export const DEFAULT_ACCOUNTS = [
  { staffId: 1, username: 'admin', role: 'admin', customPermissions: null, status: 'active' },
];

export const DEFAULT_STAFF = [
  {
    id: 1,
    name: 'Nguyễn Đăng Khoa',
    position: 'admin',
    extension: 'admin',
    department: 'reception',
    status: 'Đang làm việc',
  },
];
