import { pool } from './db.js';
import { ROLES } from './defaults.js';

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

export const UNIQUE_POSITIONS = ['manager'];

// Người đang giữ chức vụ duy nhất
export async function positionHolder(position, departmentId, exceptId = 0, db = pool) {
  if (!UNIQUE_POSITIONS.includes(position)) return null;
  const [rows] = await db.query(
    'SELECT name FROM staff WHERE department = ? AND position = ? AND id <> ? ORDER BY id LIMIT 1',
    [departmentId, position, exceptId]
  );
  return rows[0] ? rows[0].name : null;
}

// Chức vụ được chọn trong phòng ban dept
export function positionsForDepartment(dept) {
  if (!dept) return [];
  const own = DEPARTMENT_POSITIONS[dept.id] || GROUP_POSITIONS[dept.group] || [];
  return NO_COMMON_POSITION.includes(dept.id) ? own : [...own, COMMON_POSITION];
}

// Vai trò tài khoản mặc định theo chức vụ
export function roleForPosition(position) {
  return ROLES.includes(position) ? position : COMMON_POSITION;
}

// Vai trò chọn được theo phòng ban
export function rolesForDepartment(dept) {
  if (!dept) return [COMMON_POSITION];
  return [...new Set(positionsForDepartment(dept).map(roleForPosition))];
}

// Phòng ban theo mã
export async function findDepartment(id, db = pool) {
  const [rows] = await db.query('SELECT id, group_id FROM departments WHERE id = ?', [id]);
  return rows[0] ? { id: rows[0].id, group: rows[0].group_id } : null;
}
