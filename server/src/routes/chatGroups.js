import { Router } from 'express';
import { pool, withTransaction } from '../config/db.js';
import { push } from '../services/realtime.js';
import { postEvents } from '../services/chatMessages.js';
import { MEMBER_ID } from '../services/accountUid.js';
import { clip, getAccountDepartment, toIso } from '../utils/helpers.js';
import { limitPerAccount } from '../middleware/rateLimit.js';

const router = Router();
const limitGroupCreate = limitPerAccount('chat-group-create', { max: 20, windowMs: 60 * 60 * 1000 });
const DEPARTMENT = /^[a-zA-Z0-9_-]{1,32}$/;
const DEPARTMENT_GROUP = 'chat.department_group';
const MAX_NAME = 100;
const MAX_MEMBERS = 200;
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const PURGE_INTERVAL_MS = 60 * 60 * 1000;

export const groupConvId = (id) => `group:${id}`;
// Khóa ảnh nhóm
export const groupPhotoKey = (id) => `group-${id}`;

// Vai trò trong nhóm
export async function getMembership(groupId, username) {
  const [rows] = await pool.query(
    `SELECT m.role, m.blocked, g.*
     FROM chat_group_members m JOIN chat_groups g ON g.id = m.group_id
     WHERE m.group_id = ? AND m.username = ?`,
    [groupId, username]
  );
  if (!rows[0]) return null;
  return {
    admin: rows[0].role === 'admin',
    blocked: Boolean(rows[0].blocked),
    adminsOnly: Boolean(rows[0].admins_only),
    deleted: rows[0].deleted_at != null,
  };
}

export async function getGroupIds(username) {
  const [rows] = await pool.query('SELECT group_id FROM chat_group_members WHERE username = ?', [username]);
  return rows.map((r) => r.group_id);
}

export async function getMemberNames(groupId) {
  const [rows] = await pool.query('SELECT username FROM chat_group_members WHERE group_id = ?', [groupId]);
  return rows.map((r) => r.username);
}

// Báo các thành viên tải lại danh sách nhóm
function pushGroupsChanged(usernames) {
  push({ type: 'chat:groups' }, { to: usernames, permission: 'chat.use' });
}

async function loadGroups(ids) {
  if (!ids.length) return [];
  const [groups] = await pool.query('SELECT * FROM chat_groups WHERE id IN (?) ORDER BY id', [ids]);
  const [members] = await pool.query(
    'SELECT group_id, username, role, blocked FROM chat_group_members WHERE group_id IN (?) ORDER BY joined_at, username',
    [ids]
  );
  return groups.map((g) => ({
    id: g.id,
    name: g.name,
    department: g.department ?? null,
    adminsOnly: Boolean(g.admins_only),
    createdBy: g.created_by,
    deletedAt: toIso(g.deleted_at) ?? null,
    purgeAt: g.deleted_at ? new Date(new Date(g.deleted_at).getTime() + RETENTION_MS).toISOString() : null,
    members: members
      .filter((m) => m.group_id === g.id)
      .map((m) => ({ username: m.username, admin: m.role === 'admin', blocked: Boolean(m.blocked) })),
  }));
}

// Lọc thành viên hợp lệ
async function existingMembers(value) {
  const list = [...new Set((Array.isArray(value) ? value : []).map(String).filter((u) => MEMBER_ID.test(u)))];
  if (!list.length) return [];
  const [staff] = await pool.query(
    'SELECT s.extension, COALESCE(a.uid, a.username) AS uid FROM staff s LEFT JOIN accounts a ON a.staff_id = s.id WHERE s.extension IN (?)',
    [list]
  );
  const [accounts] = await pool.query('SELECT uid FROM accounts WHERE uid IN (?)', [list]);
  const known = new Map(staff.map((r) => [r.extension, r.uid || r.extension]));
  accounts.forEach((r) => known.set(r.uid, r.uid));
  return [...new Set(list.filter((u) => known.has(u)).map((u) => known.get(u)))];
}

// Nhân viên của phòng ban
async function departmentMembers(department) {
  const [rows] = await pool.query(
    `SELECT COALESCE(a.uid, a.username, NULLIF(s.extension, '')) AS username
     FROM staff s LEFT JOIN accounts a ON a.staff_id = s.id
     WHERE s.department = ? ORDER BY s.id`,
    [department]
  );
  return [...new Set(rows.map((r) => r.username).filter(Boolean))];
}

// Lý do không được tạo nhóm của phòng ban
async function departmentGroupError(req, department) {
  if (!DEPARTMENT.test(department)) return { status: 400, error: 'invalid_group' };
  const allowed =
    req.permissions.includes(DEPARTMENT_GROUP) &&
    (req.account.role_id === 'admin' || department === (await getAccountDepartment(req.account)));
  if (!allowed) return { status: 403, error: 'department_forbidden' };
  const [rows] = await pool.query('SELECT id FROM chat_groups WHERE department = ? AND deleted_at IS NULL LIMIT 1', [
    department,
  ]);
  return rows.length ? { status: 409, error: 'department_group_exists' } : null;
}

// Ghi tin hệ thống vào nhóm
async function announce(groupId, account, events) {
  try {
    await postEvents(groupConvId(groupId), account, events, await getMemberNames(groupId));
  } catch (e) {
    console.error('Không ghi được tin hệ thống của nhóm chat:', e.message);
  }
}

// Xóa hẳn nhóm cùng toàn bộ tin nhắn
async function deleteGroup(conn, id) {
  const convId = groupConvId(id);
  await conn.query('DELETE FROM chat_messages WHERE conv_id = ?', [convId]);
  await conn.query('DELETE FROM chat_reads WHERE conv_id = ?', [convId]);
  await conn.query('DELETE FROM chat_mutes WHERE conv_id = ?', [convId]);
  await conn.query('DELETE FROM profile_photos WHERE extension = ?', [groupPhotoKey(id)]);
  await conn.query('DELETE FROM chat_groups WHERE id = ?', [id]);
}

router.param('id', async (req, res, next, value) => {
  try {
    const id = Number(value);
    const member = Number.isInteger(id) && id > 0 ? await getMembership(id, req.account.uid) : null;
    if (!member) return res.status(404).json({ error: 'not_found' });
    req.groupId = id;
    req.member = member;
    return next();
  } catch (e) {
    return next(e);
  }
});

const requireLeader = (req, res, next) => (req.member.admin ? next() : res.status(403).json({ error: 'forbidden' }));

// Nhóm đã xóa chỉ còn xem lại, không sửa được
const requireActive = (req, res, next) =>
  req.member.deleted ? res.status(409).json({ error: 'group_deleted' }) : next();

router.get('/', async (req, res, next) => {
  try {
    res.json({ data: await loadGroups(await getGroupIds(req.account.uid)) });
  } catch (e) {
    next(e);
  }
});

router.post('/', limitGroupCreate, async (req, res, next) => {
  try {
    const me = req.account.uid;
    const name = clip(req.body?.name, MAX_NAME);
    if (!name) return res.status(400).json({ error: 'invalid_group' });
    const department = req.body?.department == null ? null : String(req.body.department);
    if (department !== null) {
      const denied = await departmentGroupError(req, department);
      if (denied) return res.status(denied.status).json({ error: denied.error });
    }
    const invited =
      department !== null ? await departmentMembers(department) : await existingMembers(req.body?.members);
    const others = invited.filter((u) => u !== me).slice(0, MAX_MEMBERS - 1);
    if (!others.length) return res.status(400).json({ error: 'no_members' });
    const [chosen] = await existingMembers([req.body?.leader]);
    const leader = others.includes(chosen) ? chosen : me;

    const now = new Date();
    const id = await withTransaction(async (conn) => {
      const [result] = await conn.query(
        'INSERT INTO chat_groups (name, department, created_by, created_at) VALUES (?, ?, ?, ?)',
        [name, department, me, now]
      );
      await conn.query('INSERT INTO chat_group_members (group_id, username, role, joined_at) VALUES ?', [
        [me, ...others].map((u) => [result.insertId, u, u === leader ? 'admin' : 'member', now]),
      ]);
      return result.insertId;
    });
    await announce(id, req.account, [{ type: 'created' }, { type: 'added', members: others }]);
    pushGroupsChanged([me, ...others]);
    return res.status(201).json({ id });
  } catch (e) {
    return next(e);
  }
});

router.patch('/:id', requireLeader, requireActive, async (req, res, next) => {
  try {
    const { name, adminsOnly } = req.body || {};
    if (name !== undefined) {
      const clean = clip(name, MAX_NAME);
      if (!clean) return res.status(400).json({ error: 'invalid_group' });
      await pool.query('UPDATE chat_groups SET name = ? WHERE id = ?', [clean, req.groupId]);
    }
    if (typeof adminsOnly === 'boolean') {
      await pool.query('UPDATE chat_groups SET admins_only = ? WHERE id = ?', [adminsOnly ? 1 : 0, req.groupId]);
    }
    pushGroupsChanged(await getMemberNames(req.groupId));
    return res.json({ ok: true });
  } catch (e) {
    return next(e);
  }
});

router.delete('/:id', requireLeader, requireActive, async (req, res, next) => {
  try {
    await pool.query('UPDATE chat_groups SET deleted_at = ?, deleted_by = ? WHERE id = ?', [
      new Date(),
      req.account.uid,
      req.groupId,
    ]);
    pushGroupsChanged(await getMemberNames(req.groupId));
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

router.post('/:id/members', requireLeader, requireActive, async (req, res, next) => {
  try {
    const members = await existingMembers(req.body?.members);
    if (!members.length) return res.status(400).json({ error: 'no_members' });
    const current = await getMemberNames(req.groupId);
    const added = members.filter((u) => !current.includes(u));
    if (current.length + added.length > MAX_MEMBERS) return res.status(400).json({ error: 'too_many_members' });
    if (added.length) {
      const now = new Date();
      await pool.query('INSERT IGNORE INTO chat_group_members (group_id, username, role, joined_at) VALUES ?', [
        added.map((u) => [req.groupId, u, 'member', now]),
      ]);
      await announce(req.groupId, req.account, [{ type: 'added', members: added }]);
    }
    pushGroupsChanged([...current, ...added]);
    return res.json({ ok: true });
  } catch (e) {
    return next(e);
  }
});

router.patch('/:id/members/:username', requireLeader, requireActive, async (req, res, next) => {
  try {
    const target = await getMembership(req.groupId, req.params.username);
    if (!target) return res.status(404).json({ error: 'not_found' });
    const admin = typeof req.body?.admin === 'boolean' ? req.body.admin : target.admin;
    const blocked = !admin && (typeof req.body?.blocked === 'boolean' ? req.body.blocked : target.blocked);

    if (target.admin && !admin) {
      const [[{ leaders }]] = await pool.query(
        "SELECT COUNT(*) AS leaders FROM chat_group_members WHERE group_id = ? AND role = 'admin'",
        [req.groupId]
      );
      if (leaders <= 1) return res.status(409).json({ error: 'last_admin' });
    }
    await pool.query('UPDATE chat_group_members SET role = ?, blocked = ? WHERE group_id = ? AND username = ?', [
      admin ? 'admin' : 'member',
      blocked ? 1 : 0,
      req.groupId,
      req.params.username,
    ]);
    pushGroupsChanged(await getMemberNames(req.groupId));
    return res.json({ ok: true });
  } catch (e) {
    return next(e);
  }
});

router.delete('/:id/members/:username', async (req, res, next) => {
  try {
    const { username } = req.params;
    if (username !== req.account.uid && !req.member.admin) return res.status(403).json({ error: 'forbidden' });
    if (username !== req.account.uid && req.member.deleted) return res.status(409).json({ error: 'group_deleted' });
    const members = await getMemberNames(req.groupId);
    await withTransaction(async (conn) => {
      await conn.query('DELETE FROM chat_group_members WHERE group_id = ? AND username = ?', [req.groupId, username]);
      const [rest] = await conn.query(
        'SELECT username, role FROM chat_group_members WHERE group_id = ? ORDER BY joined_at, username',
        [req.groupId]
      );
      if (!rest.length) {
        await deleteGroup(conn, req.groupId);
      } else if (!rest.some((m) => m.role === 'admin')) {
        await conn.query(
          "UPDATE chat_group_members SET role = 'admin', blocked = 0 WHERE group_id = ? AND username = ?",
          [req.groupId, rest[0].username]
        );
      }
    });
    pushGroupsChanged(members);
    return res.json({ ok: true });
  } catch (e) {
    return next(e);
  }
});

// Xóa hẳn các nhóm đã hết thời gian xem lại
async function purgeDeletedGroups() {
  const [rows] = await pool.query('SELECT id FROM chat_groups WHERE deleted_at IS NOT NULL AND deleted_at <= ?', [
    new Date(Date.now() - RETENTION_MS),
  ]);
  for (const { id } of rows) {
    const members = await getMemberNames(id);
    await withTransaction((conn) => deleteGroup(conn, id));
    pushGroupsChanged(members);
  }
}

// Dọn nhóm đã xóa định kỳ
export function startGroupPurge() {
  const run = () => purgeDeletedGroups().catch((e) => console.error('Không dọn được nhóm chat đã xóa:', e.message));
  run();
  setInterval(run, PURGE_INTERVAL_MS).unref();
}

export default router;
