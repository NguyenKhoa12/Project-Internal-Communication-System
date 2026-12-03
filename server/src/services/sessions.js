import { randomBytes } from 'node:crypto';
import { pool } from '../config/db.js';

export const SESSION_ALIVE_SECONDS = 90;

export const newSessionId = () => randomBytes(12).toString('hex');

// Phiên hiện tại của tài khoản còn hoạt động không
export async function sessionInUse(account, open, db = pool) {
  if (!account.session_id) return false;
  if (open) return true;
  const [rows] = await db.query('SELECT last_seen > NOW() - INTERVAL ? SECOND AS alive FROM accounts WHERE id = ?', [
    SESSION_ALIVE_SECONDS,
    account.id,
  ]);
  return Boolean(Number(rows[0]?.alive));
}

// Phiên của token đã bị thay thế
export function isReplacedSession(account, payload) {
  return Boolean(account.session_id) && payload.sid !== account.session_id;
}

// Nâng cấp cột mã phiên
export async function ensureSessionColumn(db = pool) {
  await db.query('ALTER TABLE accounts ADD COLUMN IF NOT EXISTS session_id VARCHAR(32) NULL');
}
