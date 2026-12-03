import { randomBytes } from 'node:crypto';
import { pool } from '../config/db.js';

export const MEMBER_ID = /^(?:~[a-z0-9]{1,31}|[a-zA-Z0-9._-]{1,32})$/;

// Mã định danh của tài khoản tạo mới
export const uidFor = (accountId) => `~${accountId}`;

// Mã tạm trong lúc thêm tài khoản
export const pendingUid = () => `~t${randomBytes(8).toString('hex')}`;

// Mã của tài khoản
export function accountUid(account) {
  return account?.uid || account?.username || null;
}

// Nâng cấp mã định danh tài khoản
export async function ensureAccountUids(db = pool) {
  await db.query('ALTER TABLE accounts ADD COLUMN IF NOT EXISTS uid VARCHAR(32) NULL AFTER username');
  const [legacy] = await db.query('UPDATE accounts SET uid = username WHERE uid IS NULL');
  await db.query("UPDATE accounts SET uid = CONCAT('~', id) WHERE uid LIKE '~t%'");
  await db.query('ALTER TABLE accounts ADD UNIQUE KEY IF NOT EXISTS uq_accounts_uid (uid)');
  return legacy.affectedRows || 0;
}
