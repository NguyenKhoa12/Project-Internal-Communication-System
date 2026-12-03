import { api, clearToken, getToken, isPasswordChangeRequired, setPasswordChangeRequired, setToken } from '@/api/client';
import { notifyChange, resetStores } from '@/utils/storage';
import { findStaffByExtension, loadStaff } from './staffService';

const EXTENSION_KEY = 'sip_extension';
const USERNAME_KEY = 'user_username';
const FIXED_SIP_KEY = 'user_sip_extension';
const ROLE_KEY = 'user_role';
const STAFF_ID_KEY = 'user_staff_id';
const PERMISSIONS_KEY = 'user_permissions';
const LEGACY_PASSWORD_KEY = 'sip_password';
export const SESSION_CHANGED_EVENT = 'session-changed';
const LOGIN_NOTICE_KEY = 'login_notice';

export function setLoginNotice(reason) {
  try {
    sessionStorage.setItem(LOGIN_NOTICE_KEY, reason);
  } catch {}
}

export function readLoginNotice() {
  try {
    return sessionStorage.getItem(LOGIN_NOTICE_KEY) || '';
  } catch {
    return '';
  }
}

export function clearLoginNotice() {
  try {
    sessionStorage.removeItem(LOGIN_NOTICE_KEY);
  } catch {}
}

function saveSession(user) {
  localStorage.setItem(EXTENSION_KEY, user.uid || user.username);
  localStorage.setItem(USERNAME_KEY, user.username || '');
  localStorage.setItem(FIXED_SIP_KEY, user.sipExtension || '');
  localStorage.setItem(ROLE_KEY, user.role);
  localStorage.setItem(STAFF_ID_KEY, user.staffId == null ? '' : String(user.staffId));
  localStorage.setItem(PERMISSIONS_KEY, JSON.stringify(user.permissions || []));
  localStorage.removeItem(LEGACY_PASSWORD_KEY);
  setPasswordChangeRequired(Boolean(user.mustChangePassword));
  notifyChange(SESSION_CHANGED_EVENT);
}

// Đăng nhập
export async function login(username, password, remember = false) {
  if (!username || !password) return { status: 'empty' };
  try {
    const { token, user } = await api('/auth/login', {
      method: 'POST',
      body: { username: username.trim(), password, remember },
    });
    setToken(token);
    saveSession(user);
    return { status: 'ok' };
  } catch (e) {
    if (e.code === 'too_many_attempts') {
      return { status: 'throttled', minutes: Math.max(1, Math.ceil(e.data.retryAfter / 60)) };
    }
    if (e.code === 'locked') return { status: 'locked' };
    if (e.code === 'already_signed_in') return { status: 'in_use' };
    if (e.code === 'invalid' || e.code === 'empty') return { status: 'invalid' };
    return { status: 'network' };
  }
}

// Cập nhật phiên đăng nhập
export async function refreshSession() {
  const { user } = await api('/auth/me');
  saveSession(user);
  return user;
}

// Đổi mật khẩu của chính mình
export async function changePassword(currentPassword, newPassword) {
  try {
    const { token } = await api('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } });
    if (token) setToken(token);
  } catch (e) {
    const known = [
      'wrong_password',
      'password_short',
      'password_long',
      'password_composition',
      'password_username',
      'password_weak',
      'same_password',
      'too_many_attempts',
    ];
    if (known.includes(e.code)) return { status: e.code };
    return { status: 'network' };
  }
  await refreshSession().catch(() => setPasswordChangeRequired(false));
  return { status: 'ok' };
}

export function logout() {
  if (getToken()) api('/auth/logout', { method: 'POST' }).catch(() => {});
  localStorage.removeItem(EXTENSION_KEY);
  localStorage.removeItem(USERNAME_KEY);
  localStorage.removeItem(FIXED_SIP_KEY);
  localStorage.removeItem(ROLE_KEY);
  localStorage.removeItem(STAFF_ID_KEY);
  localStorage.removeItem(PERMISSIONS_KEY);
  localStorage.removeItem(LEGACY_PASSWORD_KEY);
  setPasswordChangeRequired(false);
  clearToken();
  resetStores();
  notifyChange(SESSION_CHANGED_EVENT);
}

function readPermissions() {
  try {
    const list = JSON.parse(localStorage.getItem(PERMISSIONS_KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

// Người đang đăng nhập
export function getSessionUser() {
  const extension = localStorage.getItem(EXTENSION_KEY) || '';
  const username = localStorage.getItem(USERNAME_KEY) || (extension.startsWith('~') ? '' : extension);
  const role = localStorage.getItem(ROLE_KEY) || 'lecturer';
  const savedStaffId = Number(localStorage.getItem(STAFF_ID_KEY)) || null;
  const staff =
    (savedStaffId && loadStaff().find((p) => p.id === savedStaffId)) ||
    loadStaff().find((p) => p.uid && p.uid === extension) ||
    findStaffByExtension(extension);
  const permissions = readPermissions();

  return {
    extension,
    username,
    sipExtension: localStorage.getItem(FIXED_SIP_KEY) || '',
    role,
    isAdmin: role === 'admin',
    permissions,
    mustChangePassword: isPasswordChangeRequired(),
    staffId: staff ? staff.id : savedStaffId,
    name: staff ? staff.name : username || extension,
    department: staff ? staff.department : null,
  };
}

export function hasPermission(permission) {
  return readPermissions().includes(permission);
}

const DEPARTMENT_SCOPED_ROLE = 'manager';

// Khoa được quản lý
export function getManagedDepartment(user = getSessionUser()) {
  return user.role === DEPARTMENT_SCOPED_ROLE ? user.department || '' : null;
}

// Khoa / phòng ban này có nằm trong phạm vi quản lý không
export function inManagedScope(scope, department) {
  return scope === null || (Boolean(scope) && department === scope);
}
