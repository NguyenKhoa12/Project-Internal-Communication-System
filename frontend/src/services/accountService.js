import { PERMISSIONS, ROLE_BOUND_PERMISSIONS, ROLES } from '@/data/accounts';
import { api, setToken } from '@/api/client';
import { notifyChange } from '@/utils/storage';
import { refreshStaff } from './staffService';

export { PERMISSION_GROUPS, PERMISSIONS, ROLES } from '@/data/accounts';

// Quyền gắn với vai trò
export function isRoleBoundPermission(permissionId) {
  return Object.hasOwn(ROLE_BOUND_PERMISSIONS, permissionId);
}

// Vai trò này có quyền gắn với vai trò đó không
export function roleHasBoundPermission(roleId, permissionId) {
  return Boolean(ROLE_BOUND_PERMISSIONS[permissionId]?.includes(roleId));
}

// Áp quyền gắn với vai trò lên danh sách quyền
export function applyRoleBound(roleId, ids) {
  const result = new Set(ids);
  Object.entries(ROLE_BOUND_PERMISSIONS).forEach(([permission, roles]) => {
    if (roles.includes(roleId)) result.add(permission);
    else result.delete(permission);
  });
  return [...result];
}
export const ACCOUNTS_UPDATED_EVENT = 'accounts-updated';

const ALL_PERMISSION_IDS = PERMISSIONS.map((p) => p.id);
const UPPER_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const SPECIAL_CHARS = '@#$%';
const PASSWORD_CHARS = `${UPPER_CHARS}abcdefghijkmnpqrstuvwxyz23456789${SPECIAL_CHARS}`;

// Vai trò theo mã
export function getRole(roleId) {
  return ROLES.find((r) => r.id === roleId) || ROLES[ROLES.length - 1];
}

// Danh sách tài khoản
export async function loadAccounts() {
  const { data } = await api('/accounts');
  return data;
}

export async function createAccount({
  staffId,
  username,
  password,
  role,
  customPermissions = null,
  status = 'active',
}) {
  const result = await api('/accounts', {
    method: 'POST',
    body: { staffId, username: username.trim(), password, role, customPermissions, status },
  });
  notifyChange(ACCOUNTS_UPDATED_EVENT);
  refreshStaff().catch(() => {});
  return result;
}

// Số SIP sẽ được cấp cho nhân viên với vai trò này
export function previewSipExtension(staffId, role) {
  const params = new URLSearchParams({ staffId: String(staffId), role });
  return api(`/accounts/sip-preview?${params}`);
}

// Cập nhật tài khoản
export async function updateAccount(id, patch) {
  const result = await api(`/accounts/${id}`, { method: 'PATCH', body: patch });
  notifyChange(ACCOUNTS_UPDATED_EVENT);
  return result;
}

export async function deleteAccount(id) {
  const result = await api(`/accounts/${id}`, { method: 'DELETE' });
  notifyChange(ACCOUNTS_UPDATED_EVENT);
  return result;
}

export async function resetPassword(id, password, mustChange) {
  const { token } = await api(`/accounts/${id}/reset-password`, { method: 'POST', body: { password, mustChange } });
  if (token) setToken(token);
  notifyChange(ACCOUNTS_UPDATED_EVENT);
}

export function isUsernameTaken(accounts, username, exceptId = null) {
  const clean = username.trim().toLowerCase();
  return accounts.some((a) => a.id !== exceptId && a.username.toLowerCase() === clean);
}

// Quyền mặc định của vai trò
export async function loadRolePermissions() {
  const { data } = await api('/roles/permissions');
  return { ...data, admin: ALL_PERMISSION_IDS };
}

// Mô tả vai trò do quản trị viên viết
export async function loadRoleDescriptions() {
  try {
    const { data } = await api('/roles/descriptions');
    return data || {};
  } catch {
    return {};
  }
}

// Lưu mô tả một vai trò
export async function saveRoleDescription(roleId, description) {
  const { data } = await api(`/roles/${encodeURIComponent(roleId)}/description`, {
    method: 'PUT',
    body: { description },
  });
  return data?.description || null;
}

export async function saveRolePermissions(map) {
  const { data } = await api('/roles/permissions', { method: 'PUT', body: { permissions: map } });
  notifyChange(ACCOUNTS_UPDATED_EVENT);
  return { ...data, admin: ALL_PERMISSION_IDS };
}

export async function resetRolePermissions() {
  const { data } = await api('/roles/permissions/reset', { method: 'POST' });
  notifyChange(ACCOUNTS_UPDATED_EVENT);
  return { ...data, admin: ALL_PERMISSION_IDS };
}

// Quyền của tài khoản
export function getEffectivePermissions(account, rolePermissions) {
  if (account.role === 'admin') return ALL_PERMISSION_IDS;
  return applyRoleBound(account.role, account.customPermissions || rolePermissions[account.role] || []);
}

function randomIndex(max) {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return value[0] % max;
}

// Mật khẩu ngẫu nhiên
export function generatePassword(length = 10) {
  const values = new Uint32Array(length);
  crypto.getRandomValues(values);
  const chars = Array.from(values, (v) => PASSWORD_CHARS[v % PASSWORD_CHARS.length]);
  const upperAt = randomIndex(length);
  let specialAt = randomIndex(length - 1);
  if (specialAt >= upperAt) specialAt += 1;
  chars[upperAt] = UPPER_CHARS[randomIndex(UPPER_CHARS.length)];
  chars[specialAt] = SPECIAL_CHARS[randomIndex(SPECIAL_CHARS.length)];
  return chars.join('');
}
