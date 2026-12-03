const API_URL = (import.meta.env.VITE_API_URL || 'https://schoolapi.lan:4444/api').replace(/\/$/, '');
export const TOKEN_KEY = 'auth_token';
const MUST_CHANGE_KEY = 'must_change_password';
export const AUTH_EXPIRED_EVENT = 'auth-expired';
export const PASSWORD_CHANGE_REQUIRED_EVENT = 'password-change-required';

export class ApiError extends Error {
  constructor(status, code, data = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

// Địa chỉ đầy đủ của một đường dẫn API
export function apiUrl(path) {
  return `${API_URL}${path}`;
}

// Địa chỉ kênh WebSocket
export function getSocketUrl() {
  const url = new URL(`${API_URL}/ws`, window.location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.href;
}

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

export function isPasswordChangeRequired() {
  try {
    return localStorage.getItem(MUST_CHANGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setPasswordChangeRequired(required) {
  if (required) localStorage.setItem(MUST_CHANGE_KEY, '1');
  else localStorage.removeItem(MUST_CHANGE_KEY);
}

// Gửi request tới API
export async function api(path, { method = 'GET', body, keepalive = false } = {}) {
  const token = getToken();
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      keepalive,
    });
  } catch {
    throw new ApiError(0, 'network');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token)
      window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT, { detail: { reason: data.error } }));
    if (res.status === 403 && data.error === 'must_change_password' && !isPasswordChangeRequired()) {
      setPasswordChangeRequired(true);
      window.dispatchEvent(new CustomEvent(PASSWORD_CHANGE_REQUIRED_EVENT));
    }
    throw new ApiError(res.status, data.error || `http_${res.status}`, data);
  }
  return data;
}
