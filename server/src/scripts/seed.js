import crypto from 'node:crypto';
import { pool, withTransaction } from '../config/db.js';
import { replaceAccountPermissions, replaceRolePermissions } from '../services/permissions.js';
import { pendingUid, uidFor } from '../services/accountUid.js';
import { hashPassword, MAX_PASSWORD_BYTES, MIN_PASSWORD_LENGTH, passwordError } from '../services/passwords.js';
import { DEFAULT_ACCOUNTS, DEFAULT_ROLE_PERMISSIONS, DEFAULT_STAFF, PERMISSIONS, ROLES } from '../config/defaults.js';

const adminPassword = process.env.ADMIN_PASSWORD;
if (!adminPassword) {
  console.error('Thiếu ADMIN_PASSWORD trong file .env');
  process.exit(1);
}
const ADMIN_PASSWORD_ERRORS = {
  password_short: `ADMIN_PASSWORD phải có ít nhất ${MIN_PASSWORD_LENGTH} ký tự`,
  password_long: `ADMIN_PASSWORD dài quá ${MAX_PASSWORD_BYTES} byte`,
  password_composition: 'ADMIN_PASSWORD phải có ít nhất 1 chữ in hoa và 1 ký tự đặc biệt (vd. @ # - !)',
  password_username: 'ADMIN_PASSWORD không được chứa tên đăng nhập "admin"',
  password_weak: 'ADMIN_PASSWORD quá dễ đoán (mật khẩu phổ biến, lặp ký tự hoặc dãy liên tiếp như 12345678)',
};
const adminPasswordError = passwordError(adminPassword, 'admin');
if (adminPasswordError) {
  console.error(ADMIN_PASSWORD_ERRORS[adminPasswordError]);
  process.exit(1);
}

const UPPER_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const SPECIAL_CHARS = '@#$%';

// Mật khẩu ngẫu nhiên cho tài khoản mẫu
function randomPassword() {
  const chars = [...crypto.randomBytes(9).toString('base64url')];
  const upperAt = crypto.randomInt(chars.length);
  let specialAt = crypto.randomInt(chars.length - 1);
  if (specialAt >= upperAt) specialAt += 1;
  chars[upperAt] = UPPER_CHARS[crypto.randomInt(UPPER_CHARS.length)];
  chars[specialAt] = SPECIAL_CHARS[crypto.randomInt(SPECIAL_CHARS.length)];
  return chars.join('');
}

await withTransaction(async (conn) => {
  await conn.query('INSERT IGNORE INTO roles (id, sort_order) VALUES ?', [ROLES.map((id, i) => [id, i])]);
  await conn.query('INSERT IGNORE INTO permissions (id, group_id) VALUES ?', [PERMISSIONS.map((p) => [p.id, p.group])]);

  const [[{ total }]] = await conn.query('SELECT COUNT(*) AS total FROM role_permissions');
  if (total === 0) await replaceRolePermissions(conn, DEFAULT_ROLE_PERMISSIONS);

  const [[{ staffTotal }]] = await conn.query('SELECT COUNT(*) AS staffTotal FROM staff');
  if (staffTotal === 0) {
    await conn.query('INSERT INTO staff (id, name, position, extension, department, status) VALUES ?', [
      DEFAULT_STAFF.map((p) => [p.id, p.name, p.position, p.extension, p.department, p.status]),
    ]);
    console.log(`Đã tạo ${DEFAULT_STAFF.length} nhân viên ban đầu`);
  }

  const [[{ accountTotal }]] = await conn.query('SELECT COUNT(*) AS accountTotal FROM accounts');
  if (accountTotal === 0) {
    for (const a of DEFAULT_ACCOUNTS) {
      const isMainAdmin = a.username === 'admin';
      const password = isMainAdmin ? adminPassword : randomPassword();
      const hash = await hashPassword(password);
      const [result] = await conn.query(
        `INSERT INTO accounts (staff_id, username, uid, password_hash, role_id, status, must_change_password)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [a.staffId, a.username, pendingUid(), hash, a.role, a.status, isMainAdmin ? 0 : 1]
      );
      await conn.query('UPDATE accounts SET uid = ? WHERE id = ?', [uidFor(result.insertId), result.insertId]);
      await replaceAccountPermissions(conn, result.insertId, a.customPermissions);
      console.log(
        isMainAdmin ? `Đã tạo tài khoản ${a.username}` : `Đã tạo tài khoản ${a.username}, mật khẩu: ${password}`
      );
    }
    if (DEFAULT_ACCOUNTS.some((a) => a.username !== 'admin')) {
      console.log('Lưu lại các mật khẩu trên ngay, chúng không được in lại.');
    }
  }
});

console.log('Seed xong.');
await pool.end();
