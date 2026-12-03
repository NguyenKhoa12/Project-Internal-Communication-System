import { getAccountDepartment } from '../utils/helpers.js';

export const DEPARTMENT_SCOPED_ROLE = 'manager';

// Khoa được quản lý
export async function managedDepartment(account) {
  if (account?.role_id !== DEPARTMENT_SCOPED_ROLE) return null;
  return (await getAccountDepartment(account)) || '';
}

// Khoa / phòng ban này có nằm trong phạm vi quản lý không
export function inScope(scope, department) {
  return scope === null || (Boolean(scope) && department === scope);
}

// Trả 403 khi thao tác ra ngoài khoa của mình
export function sendOutOfScope(res) {
  return res.status(403).json({ error: 'department_scope' });
}
