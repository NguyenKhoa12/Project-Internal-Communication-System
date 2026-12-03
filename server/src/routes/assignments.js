import { Router } from 'express';
import { pool } from '../config/db.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { push } from '../services/realtime.js';
import { clip, idParam, parseJson, toIso } from '../utils/helpers.js';
import { managedDepartment, sendOutOfScope } from '../services/scope.js';

const router = Router();
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const KINDS = ['teaching', 'meeting', 'other'];
const DEFAULT_STATUS = 'Chưa bắt đầu';
const MAX_ASSIGNEES = 200;
const VIEW_ALL_ROLES = ['admin', 'board', 'manager'];

export function canViewAllAssignments(account, permissions) {
  return VIEW_ALL_ROLES.includes(account?.role_id) || Boolean(permissions?.includes('schedule.manage'));
}

router.use(requireAuth);
router.param('id', idParam);

// Dòng INSERT vào assignments
export function assignmentRow(a, { clientId = null, time = new Date() } = {}) {
  const staffName = clip(a.staffName, 100);
  const task = clip(a.task, 500);
  const status = clip(a.status, 32);
  const deadline = DATE_PATTERN.test(a.deadline) ? a.deadline : '';
  if (!staffName || !task || !status) return null;
  return [clientId, staffName, task, deadline, status, time];
}

export const INSERT_ASSIGNMENTS =
  'INSERT IGNORE INTO assignments (client_id, staff_name, task, deadline, status, created_at) VALUES ?';

// Ngày theo giờ máy chủ, dạng YYYY-MM-DD
function localDate(value) {
  const d = new Date(value);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function toAssignment(row) {
  return {
    id: row.id,
    kind: KINDS.includes(row.kind) ? row.kind : 'other',
    task: row.task,
    date: row.work_date || (DATE_PATTERN.test(row.deadline) ? row.deadline : localDate(row.created_at)),
    startTime: row.start_time,
    endTime: row.end_time,
    location: row.location,
    staffIds: parseJson(row.staff_ids, []),
    staffName: row.staff_name,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at || row.created_at),
  };
}

// Báo các máy đang mở web tải lại bảng phân công
function notifyChanged() {
  push({ type: 'assignments:changed' });
}

const CONTENT_FIELDS = ['task', 'kind', 'date', 'startTime', 'endTime', 'location'];

function sameContent(a, b) {
  return CONTENT_FIELDS.every((key) => a[key] === b[key]) && JSON.stringify(a.staffIds) === JSON.stringify(b.staffIds);
}

// Chuẩn hóa phân công theo ngày giờ
async function cleanAssignment(input) {
  const ids = [...new Set(Array.isArray(input?.staffIds) ? input.staffIds : [])]
    .filter((id) => Number.isSafeInteger(id) && id > 0)
    .slice(0, MAX_ASSIGNEES);
  const item = {
    task: clip(input?.task, 500),
    kind: String(input?.kind ?? ''),
    date: String(input?.date ?? ''),
    startTime: String(input?.startTime ?? ''),
    endTime: String(input?.endTime ?? ''),
    location: clip(input?.location, 100),
  };
  const valid =
    ids.length &&
    item.task &&
    KINDS.includes(item.kind) &&
    DATE_PATTERN.test(item.date) &&
    TIME_PATTERN.test(item.startTime) &&
    TIME_PATTERN.test(item.endTime) &&
    item.startTime < item.endTime;
  if (!valid) return null;

  const [rows] = await pool.query('SELECT id, name FROM staff WHERE id IN (?)', [ids]);
  const nameOf = new Map(rows.map((r) => [Number(r.id), r.name]));
  const staffIds = ids.filter((id) => nameOf.has(id));
  if (!staffIds.length) return null;
  return { ...item, staffIds, staffName: clip(staffIds.map((id) => nameOf.get(id)).join(', '), 500) };
}

async function findAssignment(id) {
  const [rows] = await pool.query('SELECT * FROM assignments WHERE id = ?', [id]);
  return rows[0] ? toAssignment(rows[0]) : null;
}

// Kiểm tra phạm vi khoa của phân công
async function canManageStaff(account, staffIds) {
  const scope = await managedDepartment(account);
  if (scope === null) return true;
  if (!scope || !staffIds.length) return false;
  const [rows] = await pool.query('SELECT department FROM staff WHERE id IN (?)', [staffIds]);
  return rows.length > 0 && rows.every((r) => r.department === scope);
}

router.get('/', async (req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT * FROM assignments ORDER BY created_at, id');
    let list = rows.map(toAssignment);
    if (!canViewAllAssignments(req.account, req.permissions)) {
      const staffId = Number(req.account.staff_id);
      list = list.filter((a) => staffId && a.staffIds.includes(staffId));
    }
    res.json({ data: list });
  } catch (e) {
    next(e);
  }
});

router.post('/', requirePermission('schedule.manage'), async (req, res, next) => {
  try {
    const item = await cleanAssignment(req.body);
    if (!item) return res.status(400).json({ error: 'invalid_assignment' });
    if (!(await canManageStaff(req.account, item.staffIds))) return sendOutOfScope(res);
    const now = new Date();
    const [result] = await pool.query(
      `INSERT INTO assignments (staff_name, staff_ids, task, kind, work_date, start_time, end_time, location, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        item.staffName,
        JSON.stringify(item.staffIds),
        item.task,
        item.kind,
        item.date,
        item.startTime,
        item.endTime,
        item.location,
        DEFAULT_STATUS,
        now,
        now,
      ]
    );
    res.status(201).json({ data: await findAssignment(result.insertId) });
    return notifyChanged();
  } catch (e) {
    return next(e);
  }
});

router.patch('/:id', requirePermission('schedule.manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const current = await findAssignment(id);
    if (!current) return res.status(404).json({ error: 'not_found' });
    if (!(await canManageStaff(req.account, current.staffIds))) return sendOutOfScope(res);
    const item = await cleanAssignment({ ...current, ...req.body });
    if (!item) return res.status(400).json({ error: 'invalid_assignment' });
    if (!(await canManageStaff(req.account, item.staffIds))) return sendOutOfScope(res);
    if (sameContent(current, item)) return res.json({ data: current });
    await pool.query(
      `UPDATE assignments
       SET staff_name = ?, staff_ids = ?, task = ?, kind = ?, work_date = ?, start_time = ?, end_time = ?, location = ?, updated_at = ?
       WHERE id = ?`,
      [
        item.staffName,
        JSON.stringify(item.staffIds),
        item.task,
        item.kind,
        item.date,
        item.startTime,
        item.endTime,
        item.location,
        new Date(),
        id,
      ]
    );
    res.json({ data: await findAssignment(id) });
    return notifyChanged();
  } catch (e) {
    return next(e);
  }
});

router.delete('/:id', requirePermission('schedule.manage'), async (req, res, next) => {
  try {
    const current = await findAssignment(Number(req.params.id));
    if (!current) return res.status(404).json({ error: 'not_found' });
    if (!(await canManageStaff(req.account, current.staffIds))) return sendOutOfScope(res);
    const [result] = await pool.query('DELETE FROM assignments WHERE id = ?', [current.id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'not_found' });
    notifyChanged();
    return res.json({ ok: true });
  } catch (e) {
    return next(e);
  }
});

export default router;
