import express, { Router } from 'express';
import { pool, withTransaction } from '../config/db.js';
import { isAdminAccount, requireAdmin, requireAuth } from '../middleware/auth.js';
import { clip, getAccountDepartment, idParam, parseId } from '../utils/helpers.js';
import { limitPerAccount } from '../middleware/rateLimit.js';
import { audit } from '../services/audit.js';
import {
  classifyUpload,
  contentDisposition,
  MAX_FILE_BYTES,
  removeStoredFile,
  storagePath,
  writeStoredFile,
} from '../services/chatFiles.js';
import { parseConvId } from './chat.js';
import { isSupportConv, SUPPORT_PERMISSION, supportRequester } from '../services/support.js';
import { accountUid } from '../services/accountUid.js';
import {
  accountContext,
  addEvent,
  APPROVER_ROLES,
  canView,
  detailFor,
  findRow,
  forRequester,
  HANDLER_ROLES,
  isOpen,
  listVisible,
  loadCatalog,
  permissionsFor,
  PRIORITIES,
  pushCatalog,
  pushRequest,
  roleMembers,
  routeFor,
  toFile,
  viewerUsernames,
} from '../services/supportRequests.js';

const router = Router();
const MAX_TITLE = 200;
const MAX_CONTENT = 5000;
const MAX_COMMENT = 3000;
const MAX_NOTE = 1000;
const MAX_TEMPLATE = 2000;
const MAX_FILES_PER_REQUEST = 20;
const HOUR = 60 * 60 * 1000;
const CATALOG_ID = /^[a-z0-9_-]{1,40}$/;

router.use(requireAuth);
router.param('id', idParam);

const fail = (res, status, error) => res.status(status).json({ error });

// Mã cho nhóm / loại yêu cầu admin thêm mới
function newCatalogId(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

router.get('/catalog', async (req, res, next) => {
  try {
    const catalog = await loadCatalog();
    if (!isAdminAccount(req.account)) catalog.types = catalog.types.filter((t) => t.active);
    return res.json({ data: catalog });
  } catch (e) {
    return next(e);
  }
});

async function groupExists(id) {
  const [rows] = await pool.query('SELECT 1 AS found FROM support_request_groups WHERE id = ?', [id]);
  return rows.length > 0;
}

router.post('/catalog/groups', requireAdmin, async (req, res, next) => {
  try {
    const name = clip(req.body?.name, 100);
    if (!name) return fail(res, 400, 'name_required');
    const [[{ order }]] = await pool.query(
      'SELECT COALESCE(MAX(sort_order), 0) + 1 AS `order` FROM support_request_groups'
    );
    const id = newCatalogId('g');
    await pool.query('INSERT INTO support_request_groups (id, name, sort_order) VALUES (?, ?, ?)', [id, name, order]);
    audit(req, 'support_group_created', { target: id, detail: { name } });
    pushCatalog();
    return res.status(201).json({ data: await loadCatalog() });
  } catch (e) {
    return next(e);
  }
});

router.put('/catalog/groups/:groupId', requireAdmin, async (req, res, next) => {
  try {
    const id = String(req.params.groupId);
    if (!CATALOG_ID.test(id)) return fail(res, 404, 'not_found');
    const name = clip(req.body?.name, 100);
    if (!name) return fail(res, 400, 'name_required');
    const [result] = await pool.query('UPDATE support_request_groups SET name = ? WHERE id = ?', [name, id]);
    if (!result.affectedRows) return fail(res, 404, 'not_found');
    audit(req, 'support_group_updated', { target: id, detail: { name } });
    pushCatalog();
    return res.json({ data: await loadCatalog() });
  } catch (e) {
    return next(e);
  }
});

// Kiểm tra dữ liệu loại yêu cầu admin gửi lên
async function cleanType(body) {
  const name = clip(body?.name, 120);
  if (!name) return { error: 'name_required' };
  const groupId = String(body?.groupId || '');
  if (!CATALOG_ID.test(groupId) || !(await groupExists(groupId))) return { error: 'invalid_group' };
  const handlerRole = String(body?.handlerRole || '');
  if (!HANDLER_ROLES.includes(handlerRole)) return { error: 'invalid_handler' };
  const approverRole = body?.approverRole ? String(body.approverRole) : null;
  if (approverRole && (!APPROVER_ROLES.includes(approverRole) || approverRole === handlerRole)) {
    return { error: 'invalid_approver' };
  }
  const defaultPriority = PRIORITIES.includes(body?.defaultPriority) ? body.defaultPriority : 'normal';
  return {
    value: {
      group_id: groupId,
      name,
      description: clip(body?.description ?? '', 300),
      template: typeof body?.template === 'string' ? body.template.slice(0, MAX_TEMPLATE) : '',
      handler_role: handlerRole,
      approver_role: approverRole,
      default_priority: defaultPriority,
      common: body?.common ? 1 : 0,
      active: body?.active === false ? 0 : 1,
    },
  };
}

router.post('/catalog/types', requireAdmin, async (req, res, next) => {
  try {
    const { value, error } = await cleanType(req.body);
    if (error) return fail(res, 400, error);
    const [[{ order }]] = await pool.query(
      'SELECT COALESCE(MAX(sort_order), 0) + 1 AS `order` FROM support_request_types WHERE group_id = ?',
      [value.group_id]
    );
    const id = newCatalogId('t');
    await pool.query('INSERT INTO support_request_types SET ?', [{ id, ...value, sort_order: order }]);
    audit(req, 'support_type_created', { target: id, detail: value });
    pushCatalog();
    return res.status(201).json({ data: await loadCatalog() });
  } catch (e) {
    return next(e);
  }
});

router.put('/catalog/types/:typeId', requireAdmin, async (req, res, next) => {
  try {
    const id = String(req.params.typeId);
    if (!CATALOG_ID.test(id)) return fail(res, 404, 'not_found');
    const { value, error } = await cleanType(req.body);
    if (error) return fail(res, 400, error);
    const [result] = await pool.query('UPDATE support_request_types SET ? WHERE id = ?', [value, id]);
    if (!result.affectedRows) return fail(res, 404, 'not_found');
    audit(req, 'support_type_updated', { target: id, detail: value });
    pushCatalog();
    return res.json({ data: await loadCatalog() });
  } catch (e) {
    return next(e);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const ctx = await accountContext(req.account);
    return res.json({
      data: await listVisible(ctx),
      context: { role: ctx.role, admin: ctx.admin, department: ctx.department },
    });
  } catch (e) {
    return next(e);
  }
});

router.post('/', limitPerAccount('support-request', { max: 30, windowMs: HOUR }), async (req, res, next) => {
  try {
    const typeId = String(req.body?.typeId || '');
    const [types] = await pool.query('SELECT * FROM support_request_types WHERE id = ? AND active = 1', [typeId]);
    const type = types[0];
    if (!type) return fail(res, 400, 'invalid_type');
    const content = clip(req.body?.content, MAX_CONTENT);
    if (!content) return fail(res, 400, 'empty_content');
    const title = clip(req.body?.title, MAX_TITLE) || type.name;
    const priority = PRIORITIES.includes(req.body?.priority) ? req.body.priority : type.default_priority;

    let requester = req.account;
    let convId = null;
    if (req.body?.onBehalfOf) {
      if (!req.permissions.includes(SUPPORT_PERMISSION)) return fail(res, 403, 'forbidden');
      const [accounts] = await pool.query("SELECT * FROM accounts WHERE uid = ? AND status = 'active'", [
        String(req.body.onBehalfOf),
      ]);
      if (!accounts[0]) return fail(res, 404, 'requester_not_found');
      convId = String(req.body?.convId || '');
      const conv = parseConvId(convId);
      if (!conv || !isSupportConv(conv) || supportRequester(conv) !== accountUid(accounts[0])) {
        return fail(res, 400, 'invalid_conversation');
      }
      requester = accounts[0];
    }

    const department = await getAccountDepartment(requester);
    const { handlerRole, approverRole } = routeFor(type, requester.role_id);
    const me = req.account.uid;
    const now = new Date();
    const id = await withTransaction(async (db) => {
      const [result] = await db.query(
        `INSERT INTO support_requests (type_id, type_name, group_id, title, content, priority, status, handler_role,
           approver_role, approval_before, requester, requester_department, created_by, conv_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          type.id,
          type.name,
          type.group_id,
          title,
          content,
          priority,
          approverRole ? 'waiting_approval' : 'pending',
          handlerRole,
          approverRole,
          approverRole ? 1 : 0,
          accountUid(requester),
          department,
          me,
          convId,
          now,
          now,
        ]
      );
      const requestId = result.insertId;
      await addEvent(db, requestId, {
        actor: me,
        kind: 'created',
        status: 'pending',
        data: accountUid(requester) !== me ? { onBehalfOf: accountUid(requester) } : null,
        at: now,
      });
      if (approverRole) {
        await addEvent(db, requestId, {
          kind: 'approval_request',
          status: 'waiting_approval',
          data: { role: approverRole, before: true },
          at: now,
        });
      }
      return requestId;
    });
    await pushRequest(id);
    const ctx = await accountContext(req.account);
    return res.status(201).json({ data: await detailFor(ctx, await findRow(id)) });
  } catch (e) {
    return next(e);
  }
});

router.get('/files/:fileId', async (req, res, next) => {
  try {
    const fileId = parseId(req.params.fileId);
    if (!fileId) return fail(res, 404, 'not_found');
    const [files] = await pool.query('SELECT * FROM support_request_files WHERE id = ?', [fileId]);
    const file = files[0];
    if (!file) return fail(res, 404, 'not_found');
    const ctx = await accountContext(req.account);
    const row = await findRow(file.request_id);
    if (!row || !(await canView(ctx, row))) return fail(res, 404, 'not_found');
    const inline = file.kind === 'image' || file.kind === 'audio';
    res.set({
      'Content-Type': inline ? file.mime_type : 'application/octet-stream',
      'Content-Disposition': contentDisposition(inline ? 'inline' : 'attachment', file.name),
      'Cache-Control': 'private, max-age=86400',
    });
    return res.sendFile(storagePath(file.storage_path), { dotfiles: 'deny', lastModified: false }, (err) => {
      if (!err) return;
      if (err.code === 'ENOENT' && !res.headersSent) {
        res.removeHeader('Content-Disposition');
        res.status(410).json({ error: 'file_gone' });
      } else if (!res.headersSent) {
        next(err);
      }
    });
  } catch (e) {
    return next(e);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const ctx = await accountContext(req.account);
    const row = await findRow(Number(req.params.id));
    if (!row || !(await canView(ctx, row))) return fail(res, 404, 'not_found');
    return res.json({ data: await detailFor(ctx, row) });
  } catch (e) {
    return next(e);
  }
});

// Đọc và khóa yêu cầu trong transaction
async function lockRequest(db, id) {
  const [rows] = await db.query('SELECT * FROM support_requests WHERE id = ? FOR UPDATE', [id]);
  return rows[0] || null;
}

router.post(
  '/:id/comments',
  limitPerAccount('support-request-comment', { max: 120, windowMs: HOUR }),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const ctx = await accountContext(req.account);
      const text = clip(req.body?.text, MAX_COMMENT);
      if (!text) return fail(res, 400, 'empty_comment');
      const me = ctx.username;
      const error = await withTransaction(async (db) => {
        const row = await lockRequest(db, id);
        if (!row || !(await canView(ctx, row))) return [404, 'not_found'];
        if (!isOpen(row.status)) return [409, 'request_closed'];
        if (!permissionsFor(ctx, row).comment) return [403, 'forbidden'];
        const now = new Date();
        if (row.status === 'need_info' && (row.requester === me || row.created_by === me)) {
          await db.query("UPDATE support_requests SET status = 'in_progress' WHERE id = ?", [id]);
          await addEvent(db, id, {
            actor: me,
            kind: 'status',
            status: 'in_progress',
            data: { reason: 'info_added' },
            at: now,
          });
        }
        await addEvent(db, id, { actor: me, kind: 'comment', text, at: now });
        return null;
      });
      if (error) return fail(res, error[0], error[1]);
      await pushRequest(id);
      return res.status(201).json({ data: await detailFor(ctx, await findRow(id)) });
    } catch (e) {
      return next(e);
    }
  }
);

const HANDLER_FROM = {
  receive: ['pending'],
  start: ['pending', 'received', 'need_info'],
  need_info: ['pending', 'received', 'in_progress'],
  request_approval: ['pending', 'received', 'in_progress', 'need_info'],
  complete: ['pending', 'received', 'in_progress', 'need_info'],
  reject: ['pending', 'received', 'in_progress', 'need_info'],
  transfer: ['pending', 'received', 'in_progress', 'need_info'],
  assign: ['pending', 'received', 'in_progress', 'need_info'],
  priority: ['pending', 'received', 'in_progress', 'need_info'],
};
const NOTE_REQUIRED = ['need_info', 'reject', 'decline'];

async function requesterRole(username) {
  const [rows] = await pool.query('SELECT role_id FROM accounts WHERE uid = ?', [username]);
  return rows[0]?.role_id || null;
}

router.post(
  '/:id/actions',
  limitPerAccount('support-request-action', { max: 200, windowMs: HOUR }),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const ctx = await accountContext(req.account);
      const me = ctx.username;
      const action = String(req.body?.action || '');
      const note = clip(req.body?.note ?? '', MAX_NOTE);
      if (NOTE_REQUIRED.includes(action) && !note) return fail(res, 400, 'note_required');
      const before = await findRow(id);
      if (!before || !(await canView(ctx, before))) return fail(res, 404, 'not_found');
      const previousViewers = await viewerUsernames(before);
      const roleOfRequester = await requesterRole(before.requester);

      const error = await withTransaction(async (db) => {
        const row = await lockRequest(db, id);
        if (!row) return [404, 'not_found'];
        const perms = permissionsFor(ctx, row);
        const now = new Date();
        const set = (fields) => db.query('UPDATE support_requests SET ? WHERE id = ?', [fields, id]);
        const event = (fields) => addEvent(db, id, { actor: me, at: now, ...fields });
        const closeWith = async (status, extra = {}) => {
          await set({ status, closed_at: now, ...extra });
        };

        if (HANDLER_FROM[action]) {
          if (!perms.handle) return [403, 'forbidden'];
          if (!HANDLER_FROM[action].includes(row.status)) return [409, 'invalid_status'];
        }

        switch (action) {
          case 'receive':
            await set({ status: 'received', assignee: row.assignee || me });
            await event({ kind: 'status', status: 'received', text: note });
            return null;
          case 'start':
            await set({ status: 'in_progress', assignee: row.assignee || me });
            await event({ kind: 'status', status: 'in_progress', text: note });
            return null;
          case 'need_info':
            await set({ status: 'need_info', assignee: row.assignee || me });
            await event({ kind: 'status', status: 'need_info', text: note });
            return null;
          case 'complete':
            await closeWith('completed', { assignee: row.assignee || me });
            await event({ kind: 'status', status: 'completed', text: note });
            return null;
          case 'reject':
            await closeWith('rejected', { assignee: row.assignee || me });
            await event({ kind: 'status', status: 'rejected', text: note });
            return null;
          case 'request_approval': {
            const role = String(req.body?.role || '');
            if (!APPROVER_ROLES.includes(role)) return [400, 'invalid_approver'];
            const approver = forRequester(role, roleOfRequester);
            if (approver === row.handler_role) return [400, 'invalid_approver'];
            await set({
              status: 'waiting_approval',
              approver_role: approver,
              approval_before: 0,
              assignee: row.assignee || me,
            });
            await event({ kind: 'approval_request', status: 'waiting_approval', text: note, data: { role: approver } });
            return null;
          }
          case 'transfer': {
            const role = String(req.body?.role || '');
            if (!HANDLER_ROLES.includes(role)) return [400, 'invalid_handler'];
            const target = forRequester(role, roleOfRequester);
            if (target === row.handler_role) return [400, 'invalid_handler'];
            await set({
              status: 'pending',
              handler_role: target,
              assignee: null,
              approver_role: null,
              approval_before: 0,
            });
            await event({
              kind: 'transfer',
              status: 'pending',
              text: note,
              data: { from: row.handler_role, to: target },
            });
            return null;
          }
          case 'assign': {
            const username = String(req.body?.assignee || '');
            const members = await roleMembers(row.handler_role, row.requester_department);
            const member = members.find((m) => m.username === username);
            if (!member || username === row.requester) return [400, 'invalid_assignee'];
            if (username === row.assignee) return [409, 'unchanged'];
            const status = row.status === 'pending' ? 'received' : row.status;
            await set({ assignee: username, status });
            await event({
              kind: 'assign',
              status: status !== row.status ? status : null,
              text: note,
              data: { assignee: username, assigneeName: member.name },
            });
            return null;
          }
          case 'priority': {
            const priority = String(req.body?.priority || '');
            if (!PRIORITIES.includes(priority)) return [400, 'invalid_priority'];
            if (priority === row.priority) return [409, 'unchanged'];
            await set({ priority });
            await event({ kind: 'priority', data: { from: row.priority, to: priority } });
            return null;
          }
          case 'approve':
          case 'decline': {
            if (!perms.approve) return [403, 'forbidden'];
            const role = row.approver_role;
            if (action === 'decline') {
              await closeWith('rejected', { approver_role: null, approval_before: 0 });
              await event({ kind: 'approval', status: 'rejected', text: note, data: { role, result: 'rejected' } });
              return null;
            }
            const status = row.approval_before ? 'pending' : 'in_progress';
            await set({ status, approver_role: null, approval_before: 0 });
            await event({ kind: 'approval', status, text: note, data: { role, result: 'approved' } });
            return null;
          }
          case 'cancel':
            if (!perms.cancel) return [403, 'forbidden'];
            await closeWith('cancelled');
            await event({ kind: 'status', status: 'cancelled', text: note });
            return null;
          default:
            return [400, 'invalid_action'];
        }
      });
      if (error) return fail(res, error[0], error[1]);
      await pushRequest(id, [...previousViewers]);
      const row = await findRow(id);
      if (!(await canView(ctx, row))) return res.json({ data: null });
      return res.json({ data: await detailFor(ctx, row) });
    } catch (e) {
      return next(e);
    }
  }
);

const rawFile = express.raw({ type: () => true, limit: MAX_FILE_BYTES });
router.post(
  '/:id/files',
  limitPerAccount('support-request-file', { max: 60, windowMs: HOUR }),
  rawFile,
  async (req, res, next) => {
    let stored = null;
    try {
      const id = Number(req.params.id);
      const ctx = await accountContext(req.account);
      const row = await findRow(id);
      if (!row || !(await canView(ctx, row))) return fail(res, 404, 'not_found');
      if (!isOpen(row.status)) return fail(res, 409, 'request_closed');
      if (!permissionsFor(ctx, row).comment) return fail(res, 403, 'forbidden');
      const [[{ total }]] = await pool.query(
        'SELECT COUNT(*) AS total FROM support_request_files WHERE request_id = ?',
        [id]
      );
      if (total >= MAX_FILES_PER_REQUEST) return fail(res, 409, 'too_many_files');
      const data = Buffer.isBuffer(req.body) ? req.body : null;
      if (!data?.length) return fail(res, 400, 'empty_file');
      const info = classifyUpload(data, {
        name: req.query.name,
        kind: req.query.kind,
        width: req.query.width,
        height: req.query.height,
      });
      if (info.error) return fail(res, info.error === 'blocked_type' ? 415 : 400, info.error);

      stored = await writeStoredFile(data);
      const now = new Date();
      const fileId = await withTransaction(async (db) => {
        const [result] = await db.query(
          `INSERT INTO support_request_files (request_id, uploader, kind, name, mime_type, size, storage_path, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, ctx.username, info.kind, info.name, info.mime, data.length, stored, now]
        );
        await addEvent(db, id, {
          actor: ctx.username,
          kind: 'file',
          data: { fileId: result.insertId, name: info.name, size: data.length, kind: info.kind },
          at: now,
        });
        return result.insertId;
      });
      stored = null;
      await pushRequest(id);
      const [files] = await pool.query('SELECT * FROM support_request_files WHERE id = ?', [fileId]);
      return res.status(201).json({ data: toFile(files[0]) });
    } catch (e) {
      if (stored) await removeStoredFile(stored).catch(() => {});
      return next(e);
    }
  }
);

export default router;
