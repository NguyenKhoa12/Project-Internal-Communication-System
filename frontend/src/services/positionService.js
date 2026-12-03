import { ROLES } from '@/data/accounts';

export const TITLE_POSITIONS = ['accountant', 'librarian', 'nurse'];
export const COMMON_POSITION = 'employee';

const DEPARTMENT_POSITIONS = {
  admin: ['admin', 'it', 'support'],
  reception: ['operator'],
  bgh: ['board'],
  daotao: ['academic'],
  taichinh: ['accountant'],
  thuvien: ['librarian'],
  yte: ['nurse'],
};
const GROUP_POSITIONS = {
  faculty: ['manager', 'lecturer'],
};
const NO_COMMON_POSITION = ['reception'];

const ROLE_IDS = new Set(ROLES.map((r) => r.id));

export const ALL_POSITIONS = [...ROLES.map((r) => r.id), ...TITLE_POSITIONS];

export function isTitlePosition(position) {
  return TITLE_POSITIONS.includes(position);
}

// Chức vụ được chọn trong phòng ban dept
export function positionsForDepartment(dept) {
  if (!dept) return [];
  const own = DEPARTMENT_POSITIONS[dept.id] || GROUP_POSITIONS[dept.group] || [];
  return NO_COMMON_POSITION.includes(dept.id) ? own : [...own, COMMON_POSITION];
}

export function isPositionAllowed(position, dept) {
  return positionsForDepartment(dept).includes(position);
}

export const UNIQUE_POSITIONS = ['manager'];
const ELEVATED_POSITIONS = ['admin', 'manager'];

// Chức vụ duy nhất đã có người giữ
export function takenPositions(staff, departmentId, exceptId = null) {
  const taken = {};
  staff.forEach((p) => {
    if (p.department !== departmentId || !UNIQUE_POSITIONS.includes(p.position) || p.id === exceptId) return;
    if (taken[p.position] === undefined) taken[p.position] = p.name || '';
  });
  return taken;
}

// Chức vụ mặc định khi thêm nhân viên / đổi phòng ban
export function defaultPositionFor(dept, taken = {}) {
  const options = positionsForDepartment(dept).filter((p) => taken[p] === undefined);
  return options.find((p) => !ELEVATED_POSITIONS.includes(p)) || options[0] || '';
}

// Vai trò tài khoản mặc định theo chức vụ
export function roleForPosition(position) {
  return ROLE_IDS.has(position) ? position : COMMON_POSITION;
}

// Vai trò chọn được theo phòng ban
export function rolesForDepartment(dept) {
  if (!dept) return [COMMON_POSITION];
  return [...new Set(positionsForDepartment(dept).map(roleForPosition))];
}
