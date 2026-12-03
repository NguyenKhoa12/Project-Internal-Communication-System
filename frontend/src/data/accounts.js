export const ROLES = [
  { id: 'admin' },
  { id: 'board' },
  { id: 'manager' },
  { id: 'support' },
  { id: 'it' },
  { id: 'academic' },
  { id: 'operator' },
  { id: 'lecturer' },
  { id: 'employee' },
];

export const PERMISSION_GROUPS = ['calls', 'contact', 'staff', 'notifications', 'system'];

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

export const ROLE_BOUND_PERMISSIONS = {
  'support.reply': ['admin', 'support'],
};
