import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';
import { getEffectivePermissions } from '../services/permissions.js';
import { accountUid } from '../services/accountUid.js';
import { isReplacedSession } from '../services/sessions.js';
import { createLimiter, sendRateLimited } from './rateLimit.js';

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '12h';
const JWT_REMEMBER_EXPIRES_IN = process.env.JWT_REMEMBER_EXPIRES_IN || '7d';

if (!JWT_SECRET) {
  throw new Error('Thiếu JWT_SECRET trong file .env');
}
const JWT_SECRET_MIN_LENGTH = 32;
if (JWT_SECRET.length < JWT_SECRET_MIN_LENGTH) {
  console.error(
    `Cảnh báo: JWT_SECRET chỉ có ${JWT_SECRET.length} ký tự (nên từ ${JWT_SECRET_MIN_LENGTH} trở lên, tạo bằng openssl rand -hex 32)`
  );
}

const PRESENCE_WRITE_MS = 20 * 1000;
const lastPresenceWrite = new Map();

export async function touchPresence(accountId, force = false) {
  const now = Date.now();
  if (!force && now - (lastPresenceWrite.get(accountId) || 0) < PRESENCE_WRITE_MS) return;
  lastPresenceWrite.set(accountId, now);
  await pool.query('UPDATE accounts SET last_seen = NOW(), last_login = NOW() WHERE id = ?', [accountId]);
}

// Xóa trạng thái trực tuyến
export async function clearPresence(accountId) {
  lastPresenceWrite.set(accountId, Date.now());
  await pool.query('UPDATE accounts SET last_seen = NULL, last_login = NOW() WHERE id = ?', [accountId]);
}

// Cấp token đăng nhập
export function signToken(account, remember = false, sid = null) {
  return jwt.sign({ sub: String(account.id), ver: account.token_version, ...(sid && { sid }) }, JWT_SECRET, {
    expiresIn: remember ? JWT_REMEMBER_EXPIRES_IN : JWT_EXPIRES_IN,
  });
}

// Cấp lại token, giữ nguyên phiên
export function reissueToken(account, exp, sid = null) {
  return jwt.sign({ sub: String(account.id), ver: account.token_version, exp, ...(sid && { sid }) }, JWT_SECRET);
}

// Thông tin phiên đăng nhập
export function toSessionUser(account, permissions) {
  return {
    id: account.id,
    username: account.username,
    uid: accountUid(account),
    sipExtension: account.sip_extension || null,
    staffId: account.staff_id,
    role: account.role_id,
    permissions,
    mustChangePassword: Boolean(account.must_change_password),
  };
}

// Kiểm tra token
export async function verifyToken(token) {
  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch {
    return { error: 'unauthorized' };
  }
  const [rows] = await pool.query('SELECT * FROM accounts WHERE id = ?', [Number(payload.sub)]);
  const account = rows[0];
  if (!account || account.status !== 'active' || payload.ver !== account.token_version)
    return { error: 'unauthorized' };
  if (isReplacedSession(account, payload)) return { error: 'session_replaced' };
  account.uid = accountUid(account);
  const permissions = await getEffectivePermissions(account);
  return { session: { account, permissions, expiresAt: payload.exp, sessionId: payload.sid || null } };
}

// Tài khoản và quyền của một token
export async function authenticate(token) {
  return (await verifyToken(token)).session || null;
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const writesPerMinute = createLimiter({ max: 120, windowMs: 60 * 1000 });
const writesPerHour = createLimiter({ max: 2000, windowMs: 60 * 60 * 1000 });

// Số giây phải chờ trước khi tài khoản được ghi tiếp
function writeWait(accountId) {
  const wait = writesPerHour.blocked(accountId) || writesPerMinute.take(accountId);
  if (!wait) writesPerHour.hit(accountId);
  return wait;
}

// Kiểm tra đăng nhập
async function checkAuth(req, res, next, allowMustChange) {
  try {
    const header = req.get('Authorization') || '';
    const { session, error } = await verifyToken(header.startsWith('Bearer ') ? header.slice(7) : '');
    if (!session) return res.status(401).json({ error });
    const { account } = session;
    if (account.must_change_password && !allowMustChange) {
      return res.status(403).json({ error: 'must_change_password' });
    }
    if (WRITE_METHODS.has(req.method)) {
      const wait = writeWait(account.id);
      if (wait) return sendRateLimited(res, wait);
    }
    req.account = account;
    req.permissions = session.permissions;
    req.tokenExpiresAt = session.expiresAt;
    req.sessionId = session.sessionId;
    await touchPresence(account.id).catch(() => {});
    return next();
  } catch (e) {
    return next(e);
  }
}

export function requireAuth(req, res, next) {
  return checkAuth(req, res, next, false);
}

// Kiểm tra đăng nhập, bỏ qua bắt buộc đổi mật khẩu
export function requireAuthAllowMustChange(req, res, next) {
  return checkAuth(req, res, next, true);
}

export function requirePermission(permission) {
  return (req, res, next) =>
    req.permissions?.includes(permission) ? next() : res.status(403).json({ error: 'forbidden' });
}

// Kiểm tra tài khoản admin
export function isAdminAccount(account) {
  return account?.role_id === 'admin';
}

export function requireAdmin(req, res, next) {
  return isAdminAccount(req.account) ? next() : res.status(403).json({ error: 'forbidden' });
}
