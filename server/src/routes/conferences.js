import crypto from 'node:crypto';
import { Router } from 'express';
import { pool } from '../config/db.js';
import { isAdminAccount, requireAuth, requirePermission } from '../middleware/auth.js';
import { push } from '../services/realtime.js';
import {
  clip,
  getAccountDepartment,
  getAccountName,
  idParam,
  parseId,
  parseJson,
  toDate,
  toIso,
} from '../utils/helpers.js';
import { limitPerAccount } from '../middleware/rateLimit.js';
import { audit } from '../services/audit.js';
import { signJitsiToken } from '../services/jitsi.js';
import { MEMBER_ID } from '../services/accountUid.js';

const router = Router();
const MEMBER_TOKEN_HOURS = 4;
export const GUEST_MIN_MINUTES = 5;
export const GUEST_MAX_MINUTES = 5 * 60;
const MAX_DEPARTMENTS = 100;
const limitGuestLink = limitPerAccount('conference-guest-link', { max: 30, windowMs: 60 * 60 * 1000 });
const CODE_LETTERS = 'abcdefghijkmnopqrstuvwxyz';
const CODE_PATTERN = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
const MAX_PARTICIPANTS = 100;
const limitRoomCreate = limitPerAccount('conference-create', { max: 20, windowMs: 60 * 60 * 1000 });
const limitInvite = limitPerAccount('conference-invite', { max: 30, windowMs: 60 * 60 * 1000 });

router.use(requireAuth);
router.param('id', idParam);

const STALE_HOURS = 4;
const STALE_CHECK_MS = 15 * 60 * 1000;
const STALE_BASE = 'IF(instant, started_at, GREATEST(started_at, start_time + INTERVAL duration_min MINUTE))';

// Đóng các phòng treo
async function closeStaleRooms() {
  const [result] = await pool.query(
    `UPDATE conference_rooms SET ended_at = ${STALE_BASE} + INTERVAL ${STALE_HOURS} HOUR
     WHERE ended_at IS NULL AND started_at IS NOT NULL AND ${STALE_BASE} <= ?`,
    [new Date(Date.now() - STALE_HOURS * 60 * 60 * 1000)]
  );
  if (result.affectedRows) push({ type: 'conferences:changed' });
  return result.affectedRows;
}

// Đóng phòng họp treo định kỳ
export function startStaleRoomClose() {
  const run = () => closeStaleRooms().catch((e) => console.error('Không đóng được phòng họp treo:', e.message));
  run();
  setInterval(run, STALE_CHECK_MS).unref();
}

// Kiểm tra quyền tạo phòng
function requireCreateRoom(req, res, next) {
  const needed = req.body?.instant ? 'conference.join' : 'conference.create';
  return req.permissions.includes(needed) ? next() : res.status(403).json({ error: 'forbidden' });
}

// Báo người được mời
function notifyInvited(extensions) {
  if (extensions.length) push({ type: 'conferences:changed' }, { to: extensions });
}

// Tạo mã phòng
function generateRoomCode() {
  const pick = (n) => Array.from({ length: n }, () => CODE_LETTERS[crypto.randomInt(CODE_LETTERS.length)]).join('');
  return `${pick(3)}-${pick(4)}-${pick(3)}`;
}

// Danh sách người được mời hợp lệ
function cleanExtensions(list) {
  return [...new Set(Array.isArray(list) ? list.map(String) : [])].filter((ext) => MEMBER_ID.test(ext));
}

const tooManyParticipants = (res) => res.status(400).json({ error: 'too_many_participants', max: MAX_PARTICIPANTS });

// Dòng INSERT vào conference_rooms
export function roomRow(r, { code, now = new Date() }) {
  const hostExt = clip(r.hostExt, 32);
  const startTime = toDate(r.startTime) || now;
  const durationMin = Math.min(Math.max(Number(r.durationMin) || 60, 5), 24 * 60);
  if (!hostExt || !CODE_PATTERN.test(code)) return null;
  return [
    code,
    clip(r.title, 200) || 'Cuộc họp mới',
    clip(r.description, 2000),
    hostExt,
    clip(r.hostName, 100),
    JSON.stringify(cleanExtensions(r.participants).filter((ext) => ext !== hostExt)),
    startTime,
    durationMin,
    r.instant ? 1 : 0,
    toDate(r.createdAt) || now,
  ];
}

export const INSERT_ROOMS =
  'INSERT IGNORE INTO conference_rooms (code, title, description, host_ext, host_name, participants, start_time, duration_min, instant, created_at) VALUES ?';
const INSERT_ROOM_WITH_ACCESS =
  'INSERT IGNORE INTO conference_rooms (code, title, description, host_ext, host_name, participants, start_time, duration_min, instant, created_at, is_private, allowed_departments) VALUES ?';

// Mã khoa / phòng ban hợp lệ, bỏ trùng
async function cleanDepartments(list) {
  const ids = [...new Set(Array.isArray(list) ? list.map(String) : [])].slice(0, MAX_DEPARTMENTS);
  if (!ids.length) return [];
  const [rows] = await pool.query('SELECT id FROM departments WHERE id IN (?)', [ids]);
  const valid = new Set(rows.map((r) => r.id));
  return ids.filter((id) => valid.has(id));
}

// Khóa trong link khách chỉ lưu dạng băm
export function hashGuestKey(key) {
  return crypto.createHash('sha256').update(String(key)).digest('hex');
}

function toRoom(row) {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    description: row.description,
    hostExt: row.host_ext,
    hostName: row.host_name,
    participants: parseJson(row.participants, []),
    startTime: toIso(row.start_time),
    durationMin: row.duration_min,
    instant: Boolean(row.instant),
    createdAt: toIso(row.created_at),
    startedAt: toIso(row.started_at),
    endedAt: toIso(row.ended_at),
    private: Boolean(row.is_private),
    departments: parseJson(row.allowed_departments, []),
  };
}

export async function findRoom(field, value) {
  const [rows] = await pool.query(`SELECT * FROM conference_rooms WHERE ${field} = ?`, [value]);
  return rows[0] ? toRoom(rows[0]) : null;
}

// Mã của mình có thể có trong danh sách mời
async function myInviteIds(account) {
  const ids = [account.uid];
  if (account.staff_id) {
    const [rows] = await pool.query('SELECT extension FROM staff WHERE id = ?', [account.staff_id]);
    if (rows[0]?.extension && rows[0].extension !== account.uid) ids.push(rows[0].extension);
  }
  return ids;
}

function isInvited(room, ids) {
  return room.participants.some((ext) => ids.includes(ext));
}

// Người đang xem
async function viewerOf(account) {
  return { ids: await myInviteIds(account), department: await getAccountDepartment(account) };
}

// Chủ phòng hoặc admin
function isHostOrAdmin(req, room) {
  return room.hostExt === req.account.uid || isAdminAccount(req.account);
}

// Được vào / thao tác trên phòng
function canAccess(req, room, viewer, knowsCode = typeof req.body?.code === 'string' && req.body.code === room.code) {
  if (isHostOrAdmin(req, room) || isInvited(room, viewer.ids)) return true;
  if (room.private) return Boolean(viewer.department && room.departments.includes(viewer.department));
  return knowsCode;
}

// Tìm phòng theo id kèm kiểm tra quyền
async function findAccessibleRoom(req, res) {
  const room = await findRoom('id', Number(req.params.id));
  if (!room || !canAccess(req, room, await viewerOf(req.account))) {
    res.status(404).json({ error: 'not_found' });
    return null;
  }
  return room;
}

// Phòng mà mình là chủ phòng hoặc admin
async function findHostedRoom(req, res) {
  const room = await findAccessibleRoom(req, res);
  if (!room) return null;
  if (!isHostOrAdmin(req, room)) {
    res.status(403).json({ error: 'forbidden' });
    return null;
  }
  return room;
}

// Báo nhân viên các khoa được chọn tải lại danh sách phòng
async function notifyDepartments(departments) {
  if (!departments.length) return;
  const [rows] = await pool.query(
    'SELECT COALESCE(a.uid, a.username) AS uid FROM accounts a JOIN staff s ON s.id = a.staff_id WHERE s.department IN (?)',
    [departments]
  );
  notifyInvited(rows.map((r) => r.uid));
}

router.get('/', async (req, res, next) => {
  try {
    const admin = isAdminAccount(req.account);
    const { ids, department } = admin ? { ids: [], department: null } : await viewerOf(req.account);
    const conditions = ['host_ext = ?', ...ids.map(() => 'JSON_CONTAINS(participants, JSON_QUOTE(?))')];
    if (department) conditions.push('(is_private = 1 AND JSON_CONTAINS(allowed_departments, JSON_QUOTE(?)))');
    const [rows] = await pool.query(
      `SELECT * FROM conference_rooms ${admin ? '' : `WHERE ${conditions.join(' OR ')}`} ORDER BY created_at DESC`,
      admin ? [] : [req.account.uid, ...ids, ...(department ? [department] : [])]
    );
    res.json({ data: rows.map(toRoom) });
  } catch (e) {
    next(e);
  }
});

router.get('/code/:code', requirePermission('conference.join'), async (req, res, next) => {
  try {
    const room = await findRoom('code', String(req.params.code).trim().toLowerCase());
    if (!room || !canAccess(req, room, await viewerOf(req.account), true)) {
      return res.status(404).json({ error: 'not_found' });
    }
    return res.json({ data: room });
  } catch (e) {
    return next(e);
  }
});

router.post('/', requireCreateRoom, limitRoomCreate, async (req, res, next) => {
  try {
    if (cleanExtensions(req.body?.participants).length > MAX_PARTICIPANTS) return tooManyParticipants(res);
    const isPrivate = Boolean(req.body?.private);
    const departments = isPrivate ? await cleanDepartments(req.body?.departments) : [];
    const hostName = await getAccountName(req.account);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = generateRoomCode();
      const row = roomRow({ ...req.body, hostExt: req.account.uid, hostName }, { code });
      if (!row) return res.status(400).json({ error: 'invalid_room' });
      const [result] = await pool.query(INSERT_ROOM_WITH_ACCESS, [
        [[...row, isPrivate ? 1 : 0, JSON.stringify(departments)]],
      ]);
      if (result.affectedRows) {
        const room = await findRoom('id', result.insertId);
        notifyInvited(room.participants);
        await notifyDepartments(departments);
        return res.status(201).json({ data: room });
      }
    }
    return res.status(500).json({ error: 'server_error' });
  } catch (e) {
    return next(e);
  }
});

router.post('/:id/participants', limitInvite, async (req, res, next) => {
  try {
    const room = await findAccessibleRoom(req, res);
    if (!room) return undefined;
    if (room.private && !isHostOrAdmin(req, room)) return res.status(403).json({ error: 'forbidden' });
    const participants = [...new Set([...room.participants, ...cleanExtensions(req.body?.extensions)])].filter(
      (ext) => ext !== room.hostExt
    );
    if (participants.length > MAX_PARTICIPANTS) return tooManyParticipants(res);
    await pool.query('UPDATE conference_rooms SET participants = ? WHERE id = ?', [
      JSON.stringify(participants),
      room.id,
    ]);
    notifyInvited(participants.filter((ext) => !room.participants.includes(ext)));
    return res.json({ data: { ...room, participants } });
  } catch (e) {
    return next(e);
  }
});

router.post('/:id/end', async (req, res, next) => {
  try {
    const room = await findAccessibleRoom(req, res);
    if (!room) return undefined;
    const now = new Date();
    await pool.query('UPDATE conference_rooms SET ended_at = ? WHERE id = ? AND ended_at IS NULL AND start_time <= ?', [
      now,
      room.id,
      now,
    ]);
    return res.json({ data: await findRoom('id', room.id) });
  } catch (e) {
    return next(e);
  }
});

router.post('/:id/reopen', async (req, res, next) => {
  try {
    const room = await findAccessibleRoom(req, res);
    if (!room) return undefined;
    await pool.query('UPDATE conference_rooms SET ended_at = NULL, started_at = COALESCE(started_at, ?) WHERE id = ?', [
      new Date(),
      room.id,
    ]);
    return res.json({ data: await findRoom('id', room.id) });
  } catch (e) {
    return next(e);
  }
});

router.post('/:id/jitsi-token', requirePermission('conference.join'), async (req, res, next) => {
  try {
    const room = await findAccessibleRoom(req, res);
    if (!room) return undefined;
    const jwt = signJitsiToken({
      room: room.code,
      user: { id: req.account.uid, name: await getAccountName(req.account) },
      moderator: isHostOrAdmin(req, room),
      expiresAt: new Date(Date.now() + MEMBER_TOKEN_HOURS * 60 * 60 * 1000),
    });
    return res.json({ jwt });
  } catch (e) {
    return next(e);
  }
});

// Chuyển dòng dữ liệu thành link khách
function toGuestLink(row) {
  return {
    id: row.id,
    label: row.label,
    expiresAt: toIso(row.expires_at),
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
  };
}

router.get('/:id/guest-links', async (req, res, next) => {
  try {
    const room = await findHostedRoom(req, res);
    if (!room) return undefined;
    const [rows] = await pool.query(
      `SELECT * FROM conference_guest_links WHERE room_id = ? AND revoked_at IS NULL AND expires_at > ?
       ORDER BY created_at DESC`,
      [room.id, new Date()]
    );
    return res.json({ data: rows.map(toGuestLink) });
  } catch (e) {
    return next(e);
  }
});

router.post('/:id/guest-links', limitGuestLink, async (req, res, next) => {
  try {
    const room = await findHostedRoom(req, res);
    if (!room) return undefined;
    const minutes = Number(req.body?.minutes);
    if (!Number.isInteger(minutes) || minutes < GUEST_MIN_MINUTES || minutes > GUEST_MAX_MINUTES) {
      return res.status(400).json({ error: 'invalid_duration', min: GUEST_MIN_MINUTES, max: GUEST_MAX_MINUTES });
    }
    const label = clip(req.body?.label, 100);
    const key = crypto.randomBytes(24).toString('base64url');
    const now = new Date();
    const [result] = await pool.query(
      `INSERT INTO conference_guest_links (room_id, key_hash, label, expires_at, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [room.id, hashGuestKey(key), label, new Date(now.getTime() + minutes * 60000), req.account.uid, now]
    );
    const [rows] = await pool.query('SELECT * FROM conference_guest_links WHERE id = ?', [result.insertId]);
    audit(req, 'guest_link_created', { target: room.code, detail: { id: result.insertId, minutes, label } });
    return res.status(201).json({ data: toGuestLink(rows[0]), key });
  } catch (e) {
    return next(e);
  }
});

router.delete('/:id/guest-links/:linkId', async (req, res, next) => {
  try {
    const room = await findHostedRoom(req, res);
    if (!room) return undefined;
    const linkId = parseId(req.params.linkId);
    if (!linkId) return res.status(404).json({ error: 'not_found' });
    const [result] = await pool.query(
      'UPDATE conference_guest_links SET revoked_at = ? WHERE id = ? AND room_id = ? AND revoked_at IS NULL',
      [new Date(), linkId, room.id]
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'not_found' });
    audit(req, 'guest_link_revoked', { target: room.code, detail: { id: linkId } });
    return res.json({ ok: true });
  } catch (e) {
    return next(e);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const room = await findRoom('id', Number(req.params.id));
    if (!room) return res.status(404).json({ error: 'not_found' });
    if (room.hostExt !== req.account.uid && !isAdminAccount(req.account)) {
      return res.status(403).json({ error: 'forbidden' });
    }
    await pool.query('DELETE FROM conference_rooms WHERE id = ?', [room.id]);
    if (room.hostExt !== req.account.uid) audit(req, 'conference_deleted', { target: room.code });
    return res.json({ ok: true });
  } catch (e) {
    return next(e);
  }
});

export default router;
