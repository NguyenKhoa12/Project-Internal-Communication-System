import { Router } from 'express';
import { pool, withTransaction } from '../config/db.js';
import {
  applyConfigQuietly,
  createExtension,
  deleteExtension,
  freepbxEnabled,
  listExtensions,
  PROTECTED_EXTENSIONS,
  rotateSecret,
  sendFreepbxError,
} from '../services/freepbx.js';
import { isAdminAccount, requireAuth, requirePermission } from '../middleware/auth.js';
import {
  getEffectivePermissions,
  replaceAccountPermissions,
  resolvePermissions,
  roleExists,
} from '../services/permissions.js';
import { hashPassword, passwordError } from '../services/passwords.js';
import { idParam } from '../utils/helpers.js';
import { isReservedUsername } from '../services/support.js';
import { encryptSipPref } from '../services/secrets.js';
import { audit } from '../services/audit.js';
import { clearLoginLocks, loginLockedUntil } from '../services/loginThrottle.js';
import { pushStaffChanged } from './staff.js';
import { findDepartment, rolesForDepartment } from '../config/positions.js';
import { pendingUid, uidFor } from '../services/accountUid.js';

const router = Router();
const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{3,32}$/;
const STATUSES = ['active', 'locked'];
const DEPARTMENT_EXTENSION = /^\d{3}$/;
const SIP_FIRST = 1;
const SIP_LAST = 999;

router.use(requireAuth, requirePermission('accounts.manage'));
router.param('id', idParam);

function apiError(status, type) {
  return Object.assign(new Error(type), { status, type });
}

// Cấp số SIP cho nhân viên
async function pickSipExtension(db, staffId, { existing = new Set(), lock = false } = {}) {
  const [depts] = await db.query(
    `SELECT s.name, d.code FROM staff s JOIN departments d ON d.id = s.department
     WHERE s.id = ?${lock ? ' FOR UPDATE' : ''}`,
    [staffId]
  );
  if (!depts.length) throw apiError(400, 'invalid_staff');
  const { name, code } = depts[0];
  if (!code) throw apiError(400, 'department_no_code');
  const candidates = Array.from(
    { length: SIP_LAST - SIP_FIRST + 1 },
    (_, i) => `${code}${String(SIP_FIRST + i).padStart(3, '0')}`
  );
  const [rows] = await db.query(
    `SELECT sip_extension AS ext FROM accounts WHERE sip_extension IN (?)
     UNION SELECT extension FROM staff WHERE extension IN (?) AND id <> ?`,
    [candidates, candidates, staffId]
  );
  const taken = new Set([...rows.map((r) => r.ext), ...existing]);
  const free = candidates.find((ext) => !taken.has(ext));
  if (!free) throw apiError(409, 'sip_range_full');
  return { extension: free, name };
}

// Các số đang có trên FreePBX
function freepbxExtensions() {
  return freepbxEnabled ? listExtensions() : Promise.resolve(new Set());
}

// Thu hồi máy nhánh khi khóa / xóa tài khoản
async function revokeSip(account, { keepPref = false } = {}) {
  const extension = account.sip_extension;
  if (!extension || !freepbxEnabled) return null;
  const [departments] = await pool.query('SELECT 1 FROM departments WHERE code = ? LIMIT 1', [extension]);
  if (departments.length || DEPARTMENT_EXTENSION.test(extension)) return { state: 'department', extension };
  try {
    if (!(await listExtensions()).has(extension)) return null;
    const secret = await rotateSecret(extension);
    if (keepPref) {
      const [prefs] = await pool.query("SELECT value FROM user_prefs WHERE account_id = ? AND pref_key = 'sip'", [
        account.id,
      ]);
      let current = {};
      try {
        current = JSON.parse(prefs[0]?.value || '{}') || {};
      } catch {
        current = {};
      }
      const value = { wsServer: '', domain: '', ...current, sipExtension: extension, secret };
      await pool.query(
        `INSERT INTO user_prefs (account_id, pref_key, value) VALUES (?, 'sip', ?)
         ON DUPLICATE KEY UPDATE value = VALUES(value)`,
        [account.id, JSON.stringify(encryptSipPref(value))]
      );
    }
    return { state: 'rotated', extension, applied: await applyConfigQuietly() };
  } catch (e) {
    console.error(e.message);
    const state = { freepbx_unsupported: 'unsupported', freepbx_recreate_failed: 'missing' }[e.type] || 'failed';
    if (state === 'missing') await applyConfigQuietly();
    return { state, extension };
  }
}

// Máy nhánh cần xóa khi xóa tài khoản
async function extensionToDelete(account) {
  const extension = account.sip_extension;
  if (!extension || !freepbxEnabled) return null;
  const [departments] = await pool.query('SELECT 1 FROM departments WHERE code = ? LIMIT 1', [extension]);
  if (departments.length) return { state: 'department', extension };
  const [others] = await pool.query('SELECT 1 FROM accounts WHERE sip_extension = ? AND id <> ? LIMIT 1', [
    extension,
    account.id,
  ]);
  if (others.length || PROTECTED_EXTENSIONS.has(extension) || !/^\d{4,}$/.test(extension)) {
    return { state: 'kept', extension };
  }
  return { state: 'delete', extension };
}

function toAccount(row, customMap) {
  return {
    id: row.id,
    staffId: row.staff_id,
    username: row.username,
    uid: row.uid || row.username,
    sipExtension: row.sip_extension || null,
    role: row.role_id,
    customPermissions: row.use_custom_permissions ? customMap.get(row.id) || [] : null,
    status: row.status,
    mustChangePassword: Boolean(row.must_change_password),
    createdAt: row.created_at,
    lastLogin: row.last_login,
    loginLockedUntil: loginLockedUntil(row.username),
  };
}

// Lỗi trùng tài khoản
function duplicateError(e) {
  if (e?.code !== 'ER_DUP_ENTRY') return null;
  return String(e.sqlMessage).includes('uq_accounts_staff') ? 'staff_taken' : 'username_taken';
}

// Vai trò có hợp với phòng ban của nhân viên không
async function roleFitsStaff(role, staffId) {
  const [rows] = await pool.query('SELECT department FROM staff WHERE id = ?', [staffId]);
  if (!rows[0]) return true;
  return rolesForDepartment(await findDepartment(rows[0].department)).includes(role);
}

function touchesAdmin(req, ...roles) {
  return !isAdminAccount(req.account) && roles.includes('admin');
}

// Kiểm tra vượt quyền của mình
function exceedsOwn(req, permissions) {
  return !isAdminAccount(req.account) && permissions.some((p) => !req.permissions.includes(p));
}

async function findAccount(id) {
  const [rows] = await pool.query('SELECT * FROM accounts WHERE id = ?', [id]);
  return rows[0];
}

// Lý do không được động tới tài khoản này
async function targetError(req, account) {
  if (touchesAdmin(req, account.role_id)) return 'forbidden';
  return exceedsOwn(req, await getEffectivePermissions(account)) ? 'account_exceeds' : null;
}

// Kiểm tra tên đăng nhập trùng số máy
async function usernameClashes(username, { staffId = null, accountId = null } = {}) {
  const [rows] = await pool.query(
    `SELECT 1 FROM staff WHERE extension = ? AND id <> ?
     UNION ALL SELECT 1 FROM accounts WHERE sip_extension = ? AND id <> ?
     UNION ALL SELECT 1 FROM departments WHERE code = ?
     LIMIT 1`,
    [username, staffId ?? 0, username, accountId ?? 0, username]
  );
  return rows.length > 0;
}

// Chuẩn hóa quyền riêng
function normalizeCustom(role, customPermissions) {
  return role === 'admin' || !Array.isArray(customPermissions) ? null : customPermissions;
}

router.get('/', async (req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT * FROM accounts ORDER BY id');
    const [perms] = await pool.query('SELECT account_id, permission_id FROM account_permissions');
    const customMap = new Map();
    perms.forEach((p) => customMap.set(p.account_id, [...(customMap.get(p.account_id) || []), p.permission_id]));
    res.json({ data: rows.map((r) => toAccount(r, customMap)) });
  } catch (e) {
    next(e);
  }
});

router.get('/sip-preview', async (req, res, next) => {
  try {
    const staffId = Number(req.query.staffId);
    const role = String(req.query.role || '');
    if (!(Number.isSafeInteger(staffId) && staffId > 0)) return res.status(400).json({ error: 'invalid_staff' });
    if (!(await roleExists(role))) return res.status(400).json({ error: 'invalid_role' });
    const sip = await pickSipExtension(pool, staffId, { existing: await freepbxExtensions() });
    const freepbx = freepbxEnabled ? 'create' : null;
    return res.json({ sipExtension: sip.extension, freepbx });
  } catch (e) {
    if (e.type === 'freepbx_error') return sendFreepbxError(res, e);
    return next(e);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const { staffId = null, password = '', role, customPermissions = null, status = 'active' } = req.body || {};
    const username = String(req.body?.username || '').trim();
    if (staffId !== null && !(Number.isSafeInteger(staffId) && staffId > 0)) {
      return res.status(400).json({ error: 'invalid_staff' });
    }
    if (!USERNAME_PATTERN.test(username)) return res.status(400).json({ error: 'invalid_username' });
    if (isReservedUsername(username)) return res.status(400).json({ error: 'reserved_username' });
    const weak = passwordError(password, username);
    if (weak) return res.status(400).json({ error: weak });
    if (typeof role !== 'string' || !(await roleExists(role))) return res.status(400).json({ error: 'invalid_role' });
    if (touchesAdmin(req, role)) return res.status(403).json({ error: 'forbidden' });
    if (!STATUSES.includes(status)) return res.status(400).json({ error: 'invalid_status' });
    if (staffId !== null && !(await roleFitsStaff(role, staffId))) {
      return res.status(400).json({ error: 'role_not_in_department' });
    }
    if (exceedsOwn(req, await resolvePermissions(role, normalizeCustom(role, customPermissions)))) {
      return res.status(403).json({ error: 'permission_exceeds' });
    }
    if (await usernameClashes(username, { staffId })) return res.status(409).json({ error: 'username_is_extension' });

    const hash = await hashPassword(password);
    const existing = staffId === null ? new Set() : await freepbxExtensions();
    const { id, sipExtension, freepbx } = await withTransaction(async (conn) => {
      const sip = staffId === null ? null : await pickSipExtension(conn, staffId, { existing, lock: true });
      const [result] = await conn.query(
        'INSERT INTO accounts (staff_id, username, uid, sip_extension, password_hash, role_id, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [staffId, username, pendingUid(), sip?.extension ?? null, hash, role, status]
      );
      await conn.query('UPDATE accounts SET uid = ? WHERE id = ?', [uidFor(result.insertId), result.insertId]);
      const done = (state) => ({ id: result.insertId, sipExtension: sip?.extension ?? null, freepbx: state });
      await replaceAccountPermissions(conn, result.insertId, normalizeCustom(role, customPermissions));
      if (!sip) return done('none');
      await conn.query('UPDATE staff SET extension = ? WHERE id = ?', [sip.extension, staffId]);
      if (!freepbxEnabled) return done('disabled');
      // Lưu SIP secret vào cài đặt
      const saveSip = (secret) =>
        conn.query("INSERT INTO user_prefs (account_id, pref_key, value) VALUES (?, 'sip', ?)", [
          result.insertId,
          JSON.stringify(encryptSipPref({ wsServer: '', domain: '', sipExtension: sip.extension, secret })),
        ]);
      await saveSip(await createExtension({ extension: sip.extension, name: sip.name }));
      return done('created');
    });
    pushStaffChanged();
    const applied = freepbx === 'created' ? await applyConfigQuietly() : false;
    audit(req, 'account_created', { target: username, detail: { role, customPermissions, staffId } });
    return res.status(201).json({ id, sipExtension, freepbx, applied });
  } catch (e) {
    if (duplicateError(e)) return res.status(409).json({ error: duplicateError(e) });
    if (e.type === 'freepbx_error') return sendFreepbxError(res, e);
    return next(e);
  }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const current = await findAccount(id);
    if (!current) return res.status(404).json({ error: 'not_found' });

    const isSelf = id === req.account.id;
    const username = req.body?.username !== undefined ? String(req.body.username).trim() : current.username;
    const role = req.body?.role ?? current.role_id;
    const status = req.body?.status ?? current.status;
    if (!USERNAME_PATTERN.test(username)) return res.status(400).json({ error: 'invalid_username' });
    if (username !== current.username && isReservedUsername(username)) {
      return res.status(400).json({ error: 'reserved_username' });
    }
    if (typeof role !== 'string' || !(await roleExists(role))) return res.status(400).json({ error: 'invalid_role' });
    if (!STATUSES.includes(status)) return res.status(400).json({ error: 'invalid_status' });
    if (touchesAdmin(req, current.role_id, role)) return res.status(403).json({ error: 'forbidden' });
    if (isSelf && (status !== 'active' || role !== current.role_id)) {
      return res.status(400).json({ error: 'cannot_change_self' });
    }
    if (role !== current.role_id && current.staff_id && !(await roleFitsStaff(role, current.staff_id))) {
      return res.status(400).json({ error: 'role_not_in_department' });
    }
    const renamed = username !== current.username;
    if (isSelf && !isAdminAccount(req.account) && (req.body?.customPermissions !== undefined || renamed)) {
      return res.status(400).json({ error: 'cannot_change_self' });
    }
    if (renamed && (await usernameClashes(username, { staffId: current.staff_id, accountId: id }))) {
      return res.status(409).json({ error: 'username_is_extension' });
    }
    const denied = await targetError(req, current);
    if (denied) return res.status(403).json({ error: denied });
    const custom = req.body?.customPermissions;
    const keepCustom = custom === undefined && role !== 'admin' && current.use_custom_permissions;
    const nextPermissions = keepCustom
      ? await getEffectivePermissions(current)
      : await resolvePermissions(role, normalizeCustom(role, custom));
    if (exceedsOwn(req, nextPermissions)) return res.status(403).json({ error: 'permission_exceeds' });

    await withTransaction(async (conn) => {
      await conn.query('UPDATE accounts SET username = ?, role_id = ?, status = ? WHERE id = ?', [
        username,
        role,
        status,
        id,
      ]);
      if (req.body?.customPermissions !== undefined || role === 'admin') {
        await replaceAccountPermissions(conn, id, normalizeCustom(role, req.body?.customPermissions));
      }
    });
    if (username !== current.username) pushStaffChanged();
    if (status === 'active' && current.status !== 'active') clearLoginLocks(username);
    const sip =
      status === 'locked' && current.status !== 'locked'
        ? await revokeSip({ ...current, role_id: role }, { keepPref: true })
        : null;
    if (sip) audit(req, 'sip_revoked', { target: current.username, detail: sip });
    audit(req, 'account_updated', {
      target: current.username,
      detail: {
        ...(username !== current.username && { username }),
        ...(role !== current.role_id && { role }),
        ...(status !== current.status && { status }),
        ...(custom !== undefined && { customPermissions: custom }),
      },
    });
    return res.json({ ok: true, sip });
  } catch (e) {
    if (duplicateError(e)) return res.status(409).json({ error: duplicateError(e) });
    return next(e);
  }
});

router.post('/:id/reset-password', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { password } = req.body || {};
    if (id === req.account.id) return res.status(400).json({ error: 'cannot_reset_self' });
    const target = await findAccount(id);
    if (!target) return res.status(404).json({ error: 'not_found' });
    const denied = await targetError(req, target);
    if (denied) return res.status(403).json({ error: denied });
    const weak = passwordError(password, target.username);
    if (weak) return res.status(400).json({ error: weak });
    const hash = await hashPassword(password);
    const [result] = await pool.query(
      `UPDATE accounts SET password_hash = ?, must_change_password = ?, failed_logins = 0, login_locked_until = NULL,
         token_version = token_version + 1, session_id = NULL
       WHERE id = ?`,
      [hash, req.body?.mustChange ? 1 : 0, id]
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'not_found' });
    clearLoginLocks(target.username);
    audit(req, 'password_reset', { target: target.username, detail: { mustChange: Boolean(req.body?.mustChange) } });
    return res.json({ ok: true });
  } catch (e) {
    return next(e);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (id === req.account.id) return res.status(400).json({ error: 'cannot_change_self' });
    const target = await findAccount(id);
    if (!target) return res.status(404).json({ error: 'not_found' });
    const denied = await targetError(req, target);
    if (denied) return res.status(403).json({ error: denied });

    const plan = await extensionToDelete(target);
    let sip = plan?.state === 'delete' ? null : plan;
    if (plan?.state === 'delete') {
      try {
        const onPbx = (await listExtensions()).has(plan.extension);
        if (onPbx) await deleteExtension(plan.extension);
        sip = { state: onPbx ? 'deleted' : 'not_found', extension: plan.extension };
      } catch (e) {
        console.error(`Xóa tài khoản ${target.username}: không xóa được máy nhánh ${plan.extension}: ${e.message}`);
        if (String(e.type || '').startsWith('freepbx')) return sendFreepbxError(res, e);
        throw e;
      }
    }
    console.info(
      `Xóa tài khoản ${target.username}: máy nhánh ${target.sip_extension || '(không có)'} -> ${sip?.state || 'bỏ qua'}`
    );

    const [result] = await pool.query('DELETE FROM accounts WHERE id = ?', [id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'not_found' });
    if (target.staff_id) {
      const old = [target.sip_extension, target.username].filter(Boolean);
      if (old.length) {
        await pool.query('UPDATE staff SET extension = ? WHERE id = ? AND extension IN (?)', [
          '',
          target.staff_id,
          old,
        ]);
      }
    }
    audit(req, 'account_deleted', {
      target: target.username,
      detail: { role: target.role_id, sip: target.sip_extension || null, pbx: sip?.state || null },
    });
    pushStaffChanged();
    if (sip?.state === 'deleted') {
      sip.applied = await applyConfigQuietly();
      audit(req, 'sip_deleted', { target: target.username, detail: sip });
    }
    return res.json({ ok: true, sip });
  } catch (e) {
    return next(e);
  }
});

export default router;
