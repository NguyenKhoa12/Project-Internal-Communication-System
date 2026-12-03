import { pool } from '../config/db.js';
import { push } from './realtime.js';
import { getAccountDepartment, parseJson, toIso } from '../utils/helpers.js';
import { accountUid } from './accountUid.js';

export const PRIORITIES = ['normal', 'high', 'urgent'];
export const OPEN_STATUSES = ['pending', 'received', 'in_progress', 'waiting_approval', 'need_info'];
export const HANDLER_ROLES = ['support', 'it', 'academic', 'manager', 'board', 'operator', 'admin'];
export const APPROVER_ROLES = ['manager', 'board'];
export const DEPARTMENT_ROLE = 'manager';
const LIST_LIMIT = 2000;

export const isOpen = (status) => OPEN_STATUSES.includes(status);
export const requestCode = (id) => `REQ-${String(id).padStart(4, '0')}`;

// Thông tin tài khoản đang đăng nhập
export async function accountContext(account) {
  return {
    username: accountUid(account),
    role: account.role_id,
    admin: account.role_id === 'admin',
    department: await getAccountDepartment(account),
  };
}

// Kiểm tra vai trò phụ trách
export function coversRole(ctx, role, department) {
  if (!role || ctx.role !== role) return false;
  return role !== DEPARTMENT_ROLE || (Boolean(ctx.department) && ctx.department === department);
}

// Vai trò xử lý theo người gửi
export function forRequester(role, requesterRole) {
  return role === DEPARTMENT_ROLE && requesterRole === DEPARTMENT_ROLE ? 'board' : role;
}

// Bộ phận tiếp nhận và người phê duyệt
export function routeFor(type, requesterRole) {
  const handlerRole = forRequester(type.handler_role, requesterRole);
  const approverRole = type.approver_role ? forRequester(type.approver_role, requesterRole) : null;
  return { handlerRole, approverRole: approverRole && approverRole !== handlerRole ? approverRole : null };
}

// Tài khoản đang hoạt động của vai trò
export async function roleMembers(role, department) {
  if (!role) return [];
  const params = [role];
  let sql = `SELECT COALESCE(a.uid, a.username) AS username, COALESCE(s.name, a.username) AS name FROM accounts a LEFT JOIN staff s ON s.id = a.staff_id
    WHERE a.status = 'active' AND a.role_id = ?`;
  if (role === DEPARTMENT_ROLE) {
    if (!department) return [];
    sql += ' AND s.department = ?';
    params.push(department);
  }
  const [rows] = await pool.query(`${sql} ORDER BY name`, params);
  return rows.map((r) => ({ username: r.username, name: r.name }));
}

// Điều kiện SQL các yêu cầu xem được
function visibleWhere(ctx) {
  if (ctx.admin) return { sql: 'TRUE', params: [] };
  const parts = [];
  const params = [];
  const add = (sql, ...values) => {
    parts.push(sql);
    params.push(...values);
  };
  const me = ctx.username;
  add('r.requester = ?', me);
  add('r.created_by = ?', me);
  add('r.assignee = ?', me);
  add('EXISTS (SELECT 1 FROM support_request_events e WHERE e.request_id = r.id AND e.actor = ?)', me);
  if (ctx.role === DEPARTMENT_ROLE) {
    if (ctx.department) {
      add('(r.handler_role = ? AND r.requester_department = ?)', ctx.role, ctx.department);
      add(
        "(r.status = 'waiting_approval' AND r.approver_role = ? AND r.requester_department = ?)",
        ctx.role,
        ctx.department
      );
    }
  } else {
    add('r.handler_role = ?', ctx.role);
    add("(r.status = 'waiting_approval' AND r.approver_role = ?)", ctx.role);
  }
  return { sql: `(${parts.join(' OR ')})`, params };
}

// Xem được một yêu cầu không
export async function canView(ctx, row) {
  if (ctx.admin) return true;
  if ([row.requester, row.created_by, row.assignee].includes(ctx.username)) return true;
  if (coversRole(ctx, row.handler_role, row.requester_department)) return true;
  if (row.status === 'waiting_approval' && coversRole(ctx, row.approver_role, row.requester_department)) return true;
  const [rows] = await pool.query(
    'SELECT 1 AS found FROM support_request_events WHERE request_id = ? AND actor = ? LIMIT 1',
    [row.id, ctx.username]
  );
  return rows.length > 0;
}

// Việc tài khoản này làm được với yêu cầu
export function permissionsFor(ctx, row) {
  const open = isOpen(row.status);
  const own = row.requester === ctx.username;
  const inUnit = coversRole(ctx, row.handler_role, row.requester_department);
  const handle = open && row.status !== 'waiting_approval' && !own && (ctx.admin || inUnit);
  const approve =
    row.status === 'waiting_approval' &&
    !own &&
    (ctx.admin || coversRole(ctx, row.approver_role, row.requester_department));
  const participant = own || row.created_by === ctx.username || row.assignee === ctx.username;
  return {
    handle,
    approve,
    comment: open && (participant || inUnit || approve || ctx.admin),
    cancel: open && (own || row.created_by === ctx.username),
  };
}

const SELECT_REQUESTS = `SELECT r.*,
    COALESCE(rs.name, r.requester) AS requester_name, ra.username AS requester_username,
    COALESCE(cs.name, r.created_by) AS created_by_name,
    COALESCE(xs.name, r.assignee) AS assignee_name,
    le.kind AS last_kind, le.actor AS last_actor, le.status AS last_status, le.created_at AS last_at
  FROM support_requests r
  LEFT JOIN accounts ra ON ra.uid = r.requester LEFT JOIN staff rs ON rs.id = ra.staff_id
  LEFT JOIN accounts ca ON ca.uid = r.created_by LEFT JOIN staff cs ON cs.id = ca.staff_id
  LEFT JOIN accounts xa ON xa.uid = r.assignee LEFT JOIN staff xs ON xs.id = xa.staff_id
  LEFT JOIN support_request_events le ON le.id = r.last_event_id`;

// Thông tin tóm tắt
export function toSummary(row) {
  return {
    id: row.id,
    code: requestCode(row.id),
    typeId: row.type_id,
    typeName: row.type_name,
    groupId: row.group_id,
    title: row.title,
    priority: row.priority,
    status: row.status,
    handlerRole: row.handler_role,
    approverRole: row.approver_role || null,
    approvalBefore: Boolean(row.approval_before),
    requester: row.requester,
    requesterName: row.requester_name || row.requester,
    requesterUsername: row.requester_username || null,
    requesterDepartment: row.requester_department || null,
    createdBy: row.created_by,
    createdByName: row.created_by_name || row.created_by,
    assignee: row.assignee || null,
    assigneeName: row.assignee ? row.assignee_name || row.assignee : null,
    convId: row.conv_id || null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    closedAt: row.closed_at ? toIso(row.closed_at) : null,
    lastEvent: row.last_event_id
      ? {
          id: row.last_event_id,
          kind: row.last_kind,
          actor: row.last_actor || null,
          status: row.last_status || null,
          at: toIso(row.last_at),
        }
      : null,
  };
}

export async function findRow(id) {
  const [rows] = await pool.query(`${SELECT_REQUESTS} WHERE r.id = ?`, [id]);
  return rows[0] || null;
}

export async function listVisible(ctx) {
  const { sql, params } = visibleWhere(ctx);
  const [rows] = await pool.query(`${SELECT_REQUESTS} WHERE ${sql} ORDER BY r.updated_at DESC, r.id DESC LIMIT ?`, [
    ...params,
    LIST_LIMIT,
  ]);
  return rows.map(toSummary);
}

async function listEvents(requestId) {
  const [rows] = await pool.query(
    `SELECT e.*, COALESCE(s.name, e.actor) AS actor_name FROM support_request_events e
     LEFT JOIN accounts a ON a.uid = e.actor LEFT JOIN staff s ON s.id = a.staff_id
     WHERE e.request_id = ? ORDER BY e.id`,
    [requestId]
  );
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    actor: r.actor || null,
    actorName: r.actor ? r.actor_name || r.actor : null,
    status: r.status || null,
    text: r.text || '',
    data: parseJson(r.data, {}) || {},
    at: toIso(r.created_at),
  }));
}

export function toFile(row) {
  return {
    id: row.id,
    name: row.name,
    size: row.size,
    kind: row.kind,
    mime: row.mime_type,
    uploader: row.uploader,
    at: toIso(row.created_at),
  };
}

async function listFiles(requestId) {
  const [rows] = await pool.query('SELECT * FROM support_request_files WHERE request_id = ? ORDER BY id', [requestId]);
  return rows.map(toFile);
}

// Chi tiết một yêu cầu cho tài khoản này
export async function detailFor(ctx, row) {
  const [events, files, members, admins] = await Promise.all([
    listEvents(row.id),
    listFiles(row.id),
    roleMembers(row.handler_role, row.requester_department),
    roleMembers('admin'),
  ]);
  const permissions = permissionsFor(ctx, row);
  return {
    ...toSummary(row),
    content: row.content,
    events,
    files,
    permissions,
    handlerCount: members.length,
    adminFallback: admins.some((a) => a.username !== row.requester),
    handlers: permissions.handle ? members.filter((m) => m.username !== row.requester) : [],
  };
}

// Thêm dòng lịch sử xử lý
export async function addEvent(
  db,
  requestId,
  { actor = null, kind, status = null, text = null, data = null, at = new Date() }
) {
  const [result] = await db.query(
    'INSERT INTO support_request_events (request_id, actor, kind, status, text, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [requestId, actor, kind, status, text || null, data ? JSON.stringify(data) : null, at]
  );
  await db.query('UPDATE support_requests SET last_event_id = ?, updated_at = ? WHERE id = ?', [
    result.insertId,
    at,
    requestId,
  ]);
  return result.insertId;
}

// Những người xem được yêu cầu
export async function viewerUsernames(row) {
  const users = new Set([row.requester, row.created_by, row.assignee].filter(Boolean));
  const [actors] = await pool.query(
    'SELECT DISTINCT actor FROM support_request_events WHERE request_id = ? AND actor IS NOT NULL',
    [row.id]
  );
  actors.forEach((a) => users.add(a.actor));
  (await roleMembers(row.handler_role, row.requester_department)).forEach((m) => users.add(m.username));
  if (row.status === 'waiting_approval') {
    (await roleMembers(row.approver_role, row.requester_department)).forEach((m) => users.add(m.username));
  }
  const [admins] = await pool.query(
    "SELECT COALESCE(uid, username) AS username FROM accounts WHERE role_id = 'admin' AND status = 'active'"
  );
  admins.forEach((a) => users.add(a.username));
  return users;
}

// Báo cập nhật yêu cầu
export async function pushRequest(id, previous = []) {
  const row = await findRow(id);
  if (!row) return;
  const users = await viewerUsernames(row);
  previous.forEach((u) => users.add(u));
  push({ type: 'support-request', data: toSummary(row) }, { to: [...users] });
}

function toGroup(row) {
  return { id: row.id, name: row.name, sortOrder: row.sort_order };
}

export function toType(row) {
  return {
    id: row.id,
    groupId: row.group_id,
    name: row.name,
    description: row.description || '',
    template: row.template || '',
    handlerRole: row.handler_role,
    approverRole: row.approver_role || null,
    defaultPriority: row.default_priority,
    common: Boolean(row.common),
    active: Boolean(row.active),
    sortOrder: row.sort_order,
  };
}

export async function loadCatalog() {
  const [groups] = await pool.query('SELECT * FROM support_request_groups ORDER BY sort_order, name');
  const [types] = await pool.query('SELECT * FROM support_request_types ORDER BY sort_order, name');
  return { groups: groups.map(toGroup), types: types.map(toType) };
}

// Báo danh mục vừa đổi
export function pushCatalog() {
  push({ type: 'support-catalog' });
}
