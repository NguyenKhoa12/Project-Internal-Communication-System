import { pool } from '../config/db.js';
import { DEFAULT_ROLE_PERMISSIONS, ROLE_BOUND_PERMISSIONS, ROLES } from '../config/defaults.js';

// Áp quyền gắn với vai trò
export function applyRoleBound(roleId, ids) {
  const result = new Set(ids);
  Object.entries(ROLE_BOUND_PERMISSIONS).forEach(([permission, roles]) => {
    if (roles.includes(roleId)) result.add(permission);
    else result.delete(permission);
  });
  return [...result];
}

export async function getAllPermissionIds(db = pool) {
  const [rows] = await db.query('SELECT id FROM permissions ORDER BY id');
  return rows.map((r) => r.id);
}

// Lọc mã quyền hợp lệ
export async function filterValidPermissions(ids, db = pool) {
  if (!Array.isArray(ids)) return [];
  const valid = new Set(await getAllPermissionIds(db));
  return [...new Set(ids)].filter((id) => valid.has(id));
}

// Thêm vai trò còn thiếu vào database
export async function ensureRoles(db = pool) {
  await db.query('ALTER TABLE roles ADD COLUMN IF NOT EXISTS description VARCHAR(500) NULL');
  const [rows] = await db.query('SELECT id FROM roles');
  const have = new Set(rows.map((r) => r.id));
  const missing = ROLES.filter((id) => !have.has(id));
  if (!missing.length) return [];
  const [[{ next }]] = await db.query('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM roles');
  const valid = new Set(await getAllPermissionIds(db));
  for (const [i, id] of missing.entries()) {
    await db.query('INSERT IGNORE INTO roles (id, sort_order) VALUES (?, ?)', [id, Number(next) + i]);
    const perms = (DEFAULT_ROLE_PERMISSIONS[id] || []).filter((p) => valid.has(p));
    if (perms.length) {
      await db.query('INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES ?', [
        perms.map((p) => [id, p]),
      ]);
    }
  }
  return missing;
}

export async function roleExists(roleId, db = pool) {
  const [rows] = await db.query('SELECT 1 FROM roles WHERE id = ?', [roleId]);
  return rows.length > 0;
}

// Quyền thực tế của tài khoản
export async function getEffectivePermissions(account, db = pool) {
  if (account.role_id === 'admin') return getAllPermissionIds(db);
  const [rows] = account.use_custom_permissions
    ? await db.query('SELECT permission_id FROM account_permissions WHERE account_id = ?', [account.id])
    : await db.query('SELECT permission_id FROM role_permissions WHERE role_id = ?', [account.role_id]);
  return applyRoleBound(
    account.role_id,
    rows.map((r) => r.permission_id)
  );
}

// Quyền tài khoản sẽ có với vai trò và quyền riêng này
export async function resolvePermissions(roleId, custom, db = pool) {
  if (roleId === 'admin') return getAllPermissionIds(db);
  if (Array.isArray(custom)) return applyRoleBound(roleId, await filterValidPermissions(custom, db));
  const [rows] = await db.query('SELECT permission_id FROM role_permissions WHERE role_id = ?', [roleId]);
  return applyRoleBound(
    roleId,
    rows.map((r) => r.permission_id)
  );
}

export async function getRolePermissionMap(db = pool) {
  const [roles] = await db.query('SELECT id FROM roles ORDER BY sort_order');
  const [rows] = await db.query('SELECT role_id, permission_id FROM role_permissions');
  const map = Object.fromEntries(roles.map((r) => [r.id, []]));
  rows.forEach((r) => map[r.role_id]?.push(r.permission_id));
  Object.keys(map).forEach((roleId) => {
    map[roleId] = applyRoleBound(roleId, map[roleId]);
  });
  return map;
}

// Ghi quyền của vai trò
export async function replaceRolePermissions(conn, map) {
  const [roles] = await conn.query('SELECT id FROM roles');
  const allIds = await getAllPermissionIds(conn);
  for (const { id: roleId } of roles) {
    const ids =
      roleId === 'admin'
        ? allIds
        : applyRoleBound(roleId, await filterValidPermissions(map[roleId] || [], conn)).filter((p) =>
            allIds.includes(p)
          );
    await conn.query('DELETE FROM role_permissions WHERE role_id = ?', [roleId]);
    if (ids.length) {
      await conn.query('INSERT INTO role_permissions (role_id, permission_id) VALUES ?', [ids.map((p) => [roleId, p])]);
    }
  }
}

// Ghi quyền riêng của tài khoản
export async function replaceAccountPermissions(conn, accountId, customPermissions) {
  await conn.query('DELETE FROM account_permissions WHERE account_id = ?', [accountId]);
  const useCustom = Array.isArray(customPermissions);
  await conn.query('UPDATE accounts SET use_custom_permissions = ? WHERE id = ?', [useCustom ? 1 : 0, accountId]);
  if (!useCustom) return;
  const ids = await filterValidPermissions(customPermissions, conn);
  if (ids.length) {
    await conn.query('INSERT INTO account_permissions (account_id, permission_id) VALUES ?', [
      ids.map((p) => [accountId, p]),
    ]);
  }
}
