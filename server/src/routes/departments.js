import { Router } from 'express';
import { pool } from '../config/db.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import {
  applyConfigQuietly,
  deleteExtension,
  freepbxEnabled,
  listExtensions,
  PROTECTED_EXTENSIONS,
  sendFreepbxError,
} from '../services/freepbx.js';
import { push } from '../services/realtime.js';
import { clip } from '../utils/helpers.js';
import { audit } from '../services/audit.js';
import { managedDepartment, sendOutOfScope } from '../services/scope.js';

const router = Router();
const GROUPS = ['admin', 'faculty'];
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,32}$/;
const MAX_NAME = 100;
const CODE_PATTERN = /^\d{3}$/;
const SELECT_DEPARTMENT = 'SELECT id, name, code, sip_secret, group_id FROM departments';
const PROTECTED_DEPARTMENTS = ['reception'];

router.use(requireAuth);

// Chuyển dòng dữ liệu thành khoa
function toDepartment(row) {
  return { id: row.id, name: row.name, code: row.code || null, group: row.group_id, onPbx: Boolean(row.sip_secret) };
}

// Báo các trình duyệt tải lại danh sách khoa / phòng ban
function pushDepartmentsChanged() {
  push({ type: 'departments:changed' });
}

// Chuẩn hóa tên, mã số và khối
function cleanDepartment(input) {
  const name = clip(input?.name, MAX_NAME);
  const code = String(input?.code ?? '').trim() || null;
  const group = String(input?.group ?? '');
  if (!name || !GROUPS.includes(group) || (code !== null && !CODE_PATTERN.test(code))) return null;
  return { name, code, group };
}

async function codeTaken(code, exceptId = '') {
  if (!code) return false;
  const [rows] = await pool.query('SELECT id FROM departments WHERE code = ? AND id <> ?', [code, exceptId]);
  return rows.length > 0;
}

// Kiểm tra số đã có trên FreePBX
async function existsOnPbx(code) {
  return (await listExtensions()).has(code);
}

// Mã từ tên
function slugify(name) {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/, '');
  return slug || 'dept';
}

// Mã chưa có khoa / phòng ban nào dùng
async function newId(name) {
  const base = slugify(name);
  const [rows] = await pool.query('SELECT id FROM departments WHERE id = ? OR id LIKE ?', [base, `${base}-%`]);
  const taken = new Set(rows.map((r) => r.id));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

async function nameTaken(name, exceptId = '') {
  const [rows] = await pool.query('SELECT id FROM departments WHERE name = ? AND id <> ?', [name, exceptId]);
  return rows.length > 0;
}

async function findDepartmentRow(id) {
  const [rows] = await pool.query(`${SELECT_DEPARTMENT} WHERE id = ?`, [id]);
  return rows[0] || null;
}

async function findDepartment(id) {
  const row = await findDepartmentRow(id);
  return row ? toDepartment(row) : null;
}

router.get('/', async (req, res, next) => {
  try {
    const [rows] = await pool.query(`${SELECT_DEPARTMENT} ORDER BY sort_order, id`);
    res.json({ data: rows.map(toDepartment) });
  } catch (e) {
    next(e);
  }
});

router.post('/', requirePermission('staff.manage'), async (req, res, next) => {
  try {
    if ((await managedDepartment(req.account)) !== null) return sendOutOfScope(res);
    const dept = cleanDepartment(req.body);
    if (!dept) return res.status(400).json({ error: 'invalid_department' });
    if (!dept.code) return res.status(400).json({ error: 'code_required' });
    if (await nameTaken(dept.name)) return res.status(409).json({ error: 'name_taken' });
    if (await codeTaken(dept.code)) return res.status(409).json({ error: 'code_taken' });

    const id = await newId(dept.name);
    await pool.query(
      `INSERT INTO departments (id, name, code, group_id, sort_order)
       SELECT ?, ?, ?, ?, COALESCE(MAX(sort_order), -1) + 1 FROM departments`,
      [id, dept.name, dept.code, dept.group]
    );
    pushDepartmentsChanged();
    audit(req, 'department_created', { target: id, detail: { name: dept.name, code: dept.code } });
    return res.status(201).json({ data: await findDepartment(id), applied: null });
  } catch (e) {
    return next(e);
  }
});

router.patch('/:id', requirePermission('staff.manage'), async (req, res, next) => {
  try {
    const { id } = req.params;
    const current = ID_PATTERN.test(id) ? await findDepartmentRow(id) : null;
    if (!current) return res.status(404).json({ error: 'not_found' });
    if ((await managedDepartment(req.account)) !== null) return sendOutOfScope(res);
    const dept = cleanDepartment({ name: current.name, code: current.code, group: current.group_id, ...req.body });
    if (!dept) return res.status(400).json({ error: 'invalid_department' });
    if (await nameTaken(dept.name, id)) return res.status(409).json({ error: 'name_taken' });
    if (current.code && dept.code !== current.code) return res.status(409).json({ error: 'code_locked' });
    if (await codeTaken(dept.code, id)) return res.status(409).json({ error: 'code_taken' });

    await pool.query('UPDATE departments SET name = ?, code = ?, group_id = ? WHERE id = ?', [
      dept.name,
      dept.code,
      dept.group,
      id,
    ]);
    pushDepartmentsChanged();
    audit(req, 'department_updated', { target: id, detail: { name: dept.name, code: dept.code, group: dept.group } });
    return res.json({ data: await findDepartment(id), applied: null });
  } catch (e) {
    return next(e);
  }
});

router.delete('/:id', requirePermission('staff.manage'), async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!ID_PATTERN.test(id)) return res.status(404).json({ error: 'not_found' });
    if ((await managedDepartment(req.account)) !== null) return sendOutOfScope(res);
    if (PROTECTED_DEPARTMENTS.includes(id)) return res.status(409).json({ error: 'department_protected' });
    const current = await findDepartmentRow(id);
    if (!current) return res.status(404).json({ error: 'not_found' });
    const [staff] = await pool.query('SELECT id FROM staff WHERE department = ? LIMIT 1', [id]);
    if (staff.length) return res.status(409).json({ error: 'department_in_use' });
    if (current.code) {
      const [users] = await pool.query('SELECT 1 FROM accounts WHERE sip_extension = ? LIMIT 1', [current.code]);
      if (users.length) return res.status(409).json({ error: 'department_sip_in_use' });
    }

    let pbx = null;
    if (freepbxEnabled && current.code) {
      if (!current.sip_secret || PROTECTED_EXTENSIONS.has(current.code)) {
        pbx = { state: 'kept', extension: current.code };
      } else {
        const onPbx = await existsOnPbx(current.code);
        if (onPbx) await deleteExtension(current.code);
        pbx = { state: onPbx ? 'deleted' : 'not_found', extension: current.code };
      }
    }
    console.info(`Xóa khoa ${id}: máy nhánh ${current.code || '(không có)'} -> ${pbx?.state || 'bỏ qua'}`);

    const [result] = await pool.query('DELETE FROM departments WHERE id = ?', [id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'not_found' });
    pushDepartmentsChanged();
    audit(req, 'department_deleted', { target: id, detail: { code: current.code, pbx: pbx?.state || null } });
    if (pbx?.state === 'deleted') pbx.applied = await applyConfigQuietly();
    return res.json({ ok: true, pbx });
  } catch (e) {
    if (e.type === 'freepbx_error') return sendFreepbxError(res, e);
    return next(e);
  }
});

export default router;
