import { Router } from 'express';
import { pool } from '../config/db.js';
import { isAdminAccount, requireAuth, requirePermission } from '../middleware/auth.js';
import { push } from '../services/realtime.js';
import { idParam } from '../utils/helpers.js';
import { audit } from '../services/audit.js';
import { inScope, managedDepartment, sendOutOfScope } from '../services/scope.js';
import { findDepartment, positionHolder, positionsForDepartment, UNIQUE_POSITIONS } from '../config/positions.js';

const router = Router();
const EXTENSION_PATTERN = /^[a-zA-Z0-9._-]{0,32}$/;
const DEPARTMENT_PATTERN = /^[a-zA-Z0-9_-]{1,32}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_STATUS = 'Đang làm việc';
const SELF_FIELDS = ['phone', 'birthDate'];
const ALL_FIELDS = ['name', 'position', ...SELF_FIELDS, 'extension', 'department', 'status'];
const AUDITED_FIELDS = ['name', 'position', 'extension', 'department', 'status'];
const SELECT_STAFF = `SELECT s.id, s.name, s.position, s.extension, s.department, s.status, s.phone,
          DATE_FORMAT(s.birth_date, '%Y-%m-%d') AS birth_date, a.username, COALESCE(a.uid, a.username) AS uid, a.sip_extension
   FROM staff s LEFT JOIN accounts a ON a.staff_id = s.id`;

router.use(requireAuth);
router.param('id', idParam);

// Kiểm tra quyền xem dữ liệu riêng
function canSeePrivate(req, row, scope) {
  if (Number(req.account.staff_id) === Number(row.id)) return true;
  return req.permissions.includes('staff.manage') && inScope(scope, row.department);
}

function toStaff(row, showPrivate = true) {
  if (!showPrivate) return { ...toStaff(row), phone: null, birthDate: null, sipExtension: null };
  return {
    id: row.id,
    name: row.name,
    position: row.position,
    extension: row.extension,
    department: row.department,
    status: row.status,
    phone: row.phone,
    birthDate: row.birth_date || '',
    username: row.username || null,
    uid: row.uid || null,
    sipExtension: row.sip_extension || null,
  };
}

// Báo các trình duyệt tải lại danh bạ
export function pushStaffChanged() {
  push({ type: 'staff:changed' });
}

// Chuẩn hóa giá trị chuỗi
function text(value) {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

// Chuẩn hóa nhân viên
function cleanStaff(input) {
  const person = {
    name: text(input?.name),
    position: text(input?.position),
    extension: text(input?.extension),
    department: text(input?.department),
    status: text(input?.status),
    phone: text(input?.phone),
    birthDate: text(input?.birthDate),
  };
  const valid =
    person.name &&
    person.name.length <= 100 &&
    person.position.length <= 100 &&
    EXTENSION_PATTERN.test(person.extension) &&
    DEPARTMENT_PATTERN.test(person.department) &&
    person.status &&
    person.status.length <= 32 &&
    person.phone.length <= 20 &&
    (!person.birthDate || DATE_PATTERN.test(person.birthDate));
  return valid ? person : null;
}

function toRow(p) {
  return [p.name, p.position, p.extension, p.department, p.status, p.phone, p.birthDate || null];
}

// Kiểm tra máy nhánh
async function extensionError(extension, exceptId = null) {
  if (!extension) return 'extension_required';
  const [rows] = await pool.query('SELECT id FROM staff WHERE extension = ? AND id <> ?', [extension, exceptId ?? 0]);
  if (rows.length) return 'extension_taken';
  const [accounts] = await pool.query(
    `SELECT id FROM accounts WHERE (username = ? OR sip_extension = ?) AND (staff_id IS NULL OR staff_id <> ?) LIMIT 1`,
    [extension, extension, exceptId ?? 0]
  );
  return accounts.length ? 'extension_taken' : null;
}

// Chức vụ có thuộc phòng ban không
async function positionAllowed(position, departmentId) {
  return positionsForDepartment(await findDepartment(departmentId)).includes(position);
}

// Nhân viên gắn với tài khoản vai trò admin
async function linkedToAdmin(staffId) {
  const [rows] = await pool.query("SELECT 1 FROM accounts WHERE staff_id = ? AND role_id = 'admin' LIMIT 1", [staffId]);
  return rows.length > 0;
}

async function findStaff(id) {
  const [rows] = await pool.query(`${SELECT_STAFF} WHERE s.id = ?`, [id]);
  return rows[0] ? toStaff(rows[0]) : null;
}

router.get('/', requirePermission('staff.view'), async (req, res, next) => {
  try {
    const [rows] = await pool.query(`${SELECT_STAFF} ORDER BY s.id`);
    const scope = await managedDepartment(req.account);
    res.json({ data: rows.map((row) => toStaff(row, canSeePrivate(req, row, scope))) });
  } catch (e) {
    next(e);
  }
});

router.post('/', requirePermission('staff.manage'), async (req, res, next) => {
  try {
    const person = cleanStaff({ status: DEFAULT_STATUS, ...req.body });
    if (!person) return res.status(400).json({ error: 'invalid_staff' });
    if (!inScope(await managedDepartment(req.account), person.department)) return sendOutOfScope(res);
    if (!(await positionAllowed(person.position, person.department))) {
      return res.status(400).json({ error: 'position_not_in_department' });
    }
    const holder = await positionHolder(person.position, person.department);
    if (holder !== null) return res.status(409).json({ error: 'department_head_taken', holder });
    const extError = person.extension ? await extensionError(person.extension) : null;
    if (extError) return res.status(extError === 'extension_taken' ? 409 : 400).json({ error: extError });
    const [result] = await pool.query(
      'INSERT INTO staff (name, position, extension, department, status, phone, birth_date) VALUES (?, ?, ?, ?, ?, ?, ?)',
      toRow(person)
    );
    pushStaffChanged();
    return res.status(201).json({ data: await findStaff(result.insertId) });
  } catch (e) {
    return next(e);
  }
});

router.post('/import', requirePermission('staff.manage'), async (req, res, next) => {
  try {
    const list = Array.isArray(req.body?.staff) ? req.body.staff : [];
    const scope = await managedDepartment(req.account);
    const valid = list
      .filter((p) => Number.isSafeInteger(p?.id) && p.id > 0)
      .map((p) => [p.id, cleanStaff(p)])
      .filter(([, person]) => person && inScope(scope, person.department));
    const rows = [];
    const heads = new Set();
    let skipped = list.length - valid.length;
    for (const [id, person] of valid) {
      const headKey = `${person.department}|${person.position}`;
      const unfit =
        (person.extension && (await extensionError(person.extension, id))) ||
        !(await positionAllowed(person.position, person.department)) ||
        heads.has(headKey) ||
        (await positionHolder(person.position, person.department, id)) !== null;
      if (unfit) {
        skipped += 1;
        continue;
      }
      if (UNIQUE_POSITIONS.includes(person.position)) heads.add(headKey);
      rows.push([id, ...toRow(person)]);
    }
    if (rows.length) {
      await pool.query(
        'INSERT IGNORE INTO staff (id, name, position, extension, department, status, phone, birth_date) VALUES ?',
        [rows]
      );
      pushStaffChanged();
    }
    return res.json({ ok: true, skipped });
  } catch (e) {
    return next(e);
  }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const current = await findStaff(id);
    if (!current) return res.status(404).json({ error: 'not_found' });

    const canManage = req.permissions.includes('staff.manage');
    const admin = isAdminAccount(req.account);
    const isSelf = Number(req.account.staff_id) === id;
    if (!canManage && !isSelf) return res.status(403).json({ error: 'forbidden' });
    const scope = isSelf ? null : await managedDepartment(req.account);
    if (!inScope(scope, current.department)) return sendOutOfScope(res);
    if (!admin && !isSelf && (await linkedToAdmin(id))) return res.status(403).json({ error: 'staff_is_admin' });

    const fields = canManage && (admin || !isSelf) ? ALL_FIELDS : SELF_FIELDS;
    const locked = ALL_FIELDS.filter(
      (f) => !fields.includes(f) && req.body?.[f] !== undefined && text(req.body[f]) !== text(current[f])
    );
    if (locked.length) return res.status(403).json({ error: 'cannot_change_self', fields: locked });
    const patch = Object.fromEntries(fields.filter((f) => req.body?.[f] !== undefined).map((f) => [f, req.body[f]]));
    const person = cleanStaff({ ...current, ...patch });
    if (!person) return res.status(400).json({ error: 'invalid_staff' });
    if (!inScope(scope, person.department)) return sendOutOfScope(res);
    const moved = person.position !== text(current.position) || person.department !== text(current.department);
    if (moved && !(await positionAllowed(person.position, person.department))) {
      return res.status(400).json({ error: 'position_not_in_department' });
    }
    if (moved) {
      const holder = await positionHolder(person.position, person.department, id);
      if (holder !== null) return res.status(409).json({ error: 'department_head_taken', holder });
    }
    if (current.sipExtension && person.extension !== current.extension) {
      return res.status(400).json({ error: 'extension_locked' });
    }
    if (patch.extension !== undefined) {
      const extError = !person.extension
        ? 'extension_required'
        : person.extension !== current.extension && (await extensionError(person.extension, id));
      if (extError) return res.status(extError === 'extension_taken' ? 409 : 400).json({ error: extError });
    }

    await pool.query(
      'UPDATE staff SET name = ?, position = ?, extension = ?, department = ?, status = ?, phone = ?, birth_date = ? WHERE id = ?',
      [...toRow(person), id]
    );
    pushStaffChanged();
    const changed = AUDITED_FIELDS.filter((f) => person[f] !== text(current[f]));
    if (changed.length) {
      audit(req, 'staff_updated', {
        target: id,
        detail: Object.fromEntries(changed.map((f) => [f, { from: current[f], to: person[f] }])),
      });
    }
    return res.json({ data: await findStaff(id) });
  } catch (e) {
    return next(e);
  }
});

router.delete('/:id', requirePermission('staff.manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const scope = await managedDepartment(req.account);
    if (scope !== null) {
      const [found] = await pool.query('SELECT department FROM staff WHERE id = ?', [id]);
      if (!found[0]) return res.status(404).json({ error: 'not_found' });
      if (!inScope(scope, found[0].department)) return sendOutOfScope(res);
    }
    const [result] = await pool.query(
      'DELETE FROM staff WHERE id = ? AND NOT EXISTS (SELECT 1 FROM accounts WHERE staff_id = ?)',
      [id, id]
    );
    if (!result.affectedRows) {
      const [accounts] = await pool.query('SELECT id FROM accounts WHERE staff_id = ? LIMIT 1', [id]);
      if (accounts.length) return res.status(409).json({ error: 'staff_has_account' });
      return res.status(404).json({ error: 'not_found' });
    }
    audit(req, 'staff_deleted', { target: id });
    pushStaffChanged();
    return res.json({ ok: true });
  } catch (e) {
    return next(e);
  }
});

export default router;
