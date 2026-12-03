import { createLimiter } from '../middleware/rateLimit.js';

export const PAIR_MAX_FAILS = 10;
const PAIR_WINDOW_MS = 30 * 60 * 1000;
export const IP_MAX_FAILS = 30;
const IP_WINDOW_MS = 15 * 60 * 1000;
const CHANGE_MAX_FAILS = 10;
const CHANGE_WINDOW_MS = 30 * 60 * 1000;

const pairFails = createLimiter({ max: PAIR_MAX_FAILS, windowMs: PAIR_WINDOW_MS });
const ipFails = createLimiter({ max: IP_MAX_FAILS, windowMs: IP_WINDOW_MS });
const changeFails = createLimiter({ max: CHANGE_MAX_FAILS, windowMs: CHANGE_WINDOW_MS });

// Chuẩn hóa tên đăng nhập
const normalize = (username) =>
  String(username || '')
    .trim()
    .toLowerCase();
const pairKey = (ip, username) => `${ip}|${normalize(username)}`;

// Số giây phải chờ trước khi được thử đăng nhập lại
export function loginWait(ip, username) {
  return Math.max(ipFails.blocked(ip), pairFails.blocked(pairKey(ip, username)));
}

export function recordLoginFailure(ip, username) {
  pairFails.hit(pairKey(ip, username));
  ipFails.hit(ip);
}

// Ghi nhận đăng nhập đúng
export function recordLoginSuccess(ip, username) {
  pairFails.reset(pairKey(ip, username));
}

const keysOf = (username) => {
  const suffix = `|${normalize(username)}`;
  return pairFails.keys((key) => key.endsWith(suffix));
};

// Gỡ chặn đăng nhập
export function clearLoginLocks(username) {
  keysOf(username).forEach((key) => pairFails.reset(key));
  changeFails.reset(normalize(username));
}

// Có máy nào đang bị chặn đăng nhập tài khoản này không
export function loginLockedUntil(username) {
  const waits = keysOf(username)
    .map((key) => pairFails.blocked(key))
    .filter(Boolean);
  return waits.length ? new Date(Date.now() + Math.max(...waits) * 1000) : null;
}

// Số giây phải chờ trước khi đổi mật khẩu
export function changePasswordWait(username) {
  return changeFails.blocked(normalize(username));
}

export function recordChangePasswordFailure(username) {
  changeFails.hit(normalize(username));
}
