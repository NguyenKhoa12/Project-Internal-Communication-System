import express, { Router } from 'express';
import { pool } from '../config/db.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { push } from '../services/realtime.js';
import { MEMBER_ID } from '../services/accountUid.js';
import { cleanReactions, postEvents, REACTIONS, toMessage } from '../services/chatMessages.js';
import { clip, getAccountName, idParam, parseId, parseJson, toDate } from '../utils/helpers.js';
import groupRoutes, { getGroupIds, getMemberNames, getMembership, groupConvId } from './chatGroups.js';
import {
  isSupportConv,
  reopenIfDone,
  SUPPORT_PERMISSION,
  SUPPORT_USERNAME,
  supportRateLimit,
} from '../services/support.js';
import { limitPerAccount } from '../middleware/rateLimit.js';
import {
  classifyUpload,
  contentDisposition,
  MAX_FILE_BYTES,
  releaseUnusedFiles,
  removeStoredFile,
  storagePath,
  writeStoredFile,
} from '../services/chatFiles.js';

const router = Router();
const GROUP_CONV = /^group:(\d{1,15})$/;
const MAX_TEXT = 4000;
const PAGE_SIZE = 2000;
const MAX_FORWARD = 20;
const MAX_PINNED = 3;

router.use(requireAuth, requirePermission('chat.use'));
router.use('/groups', groupRoutes);
router.param('id', idParam);

// Phân tích mã đoạn chat
export function parseConvId(convId) {
  const id = String(convId || '');
  const group = GROUP_CONV.exec(id);
  if (group) return { members: null, groupId: Number(group[1]) };
  if (!id.startsWith('dm:')) return null;
  const members = id.slice(3).split('__');
  return members.length === 2 && members.every((m) => MEMBER_ID.test(m)) ? { members } : null;
}

// Kiểm tra mã đoạn chat 1-1
function isCanonical(conv) {
  return !conv.members || conv.members[0] <= conv.members[1];
}

function cleanAttachment(value) {
  if (!value || typeof value !== 'object') return null;
  return { name: clip(value.name, 255), size: Number(value.size) || 0 };
}

function cleanMeeting(value) {
  if (!value || typeof value !== 'object' || !value.code) return null;
  return { code: clip(value.code, 16), title: clip(value.title, 200) };
}

// Dòng INSERT vào chat_messages
export function messageRow(convId, m, { clientId = null, time = new Date(), attachment: fileAttachment } = {}) {
  const conv = parseConvId(convId);
  if (!conv) return null;
  const text = clip(m.text, MAX_TEXT);
  const attachment = fileAttachment !== undefined ? fileAttachment : cleanAttachment(m.attachment);
  const meeting = cleanMeeting(m.meeting);
  if (!text && !attachment && !meeting) return null;
  return [
    clientId,
    convId,
    conv.members?.[0] ?? null,
    conv.members?.[1] ?? null,
    clip(m.senderExt, 32),
    clip(m.senderName, 100),
    text,
    attachment && JSON.stringify(attachment),
    meeting && JSON.stringify(meeting),
    time,
  ];
}

export const INSERT_MESSAGES =
  'INSERT IGNORE INTO chat_messages (client_id, conv_id, member_a, member_b, sender_ext, sender_name, text, attachment, meeting, created_at) VALUES ?';

// Thành viên của đoạn chat
function convMembers(conv) {
  return conv.groupId ? getMemberNames(conv.groupId) : Promise.resolve(conv.members);
}

// Đẩy tin mới tới các thành viên của đoạn chat
async function pushMessage(conv, message) {
  push({ type: 'chat:message', data: message }, { to: await convMembers(conv), permission: 'chat.use' });
  if (isSupportConv(conv)) {
    push({ type: 'support:message', data: message }, { permission: SUPPORT_PERMISSION });
    await reopenIfDone(message.convId);
  }
}

// Mình có xem được đoạn chat không
async function canView(conv, me) {
  if (conv.members) return conv.members.includes(me);
  return Boolean(await getMembership(conv.groupId, me));
}

// Lý do không gửi được tin
async function sendError(conv, me) {
  if (conv.members) return conv.members.includes(me) ? null : 'forbidden';
  const member = await getMembership(conv.groupId, me);
  if (!member) return 'forbidden';
  if (member.deleted) return 'group_deleted';
  if (member.blocked) return 'blocked';
  if (member.adminsOnly && !member.admin) return 'admins_only';
  return null;
}

// Lý do không gửi được tin 1-1
async function recipientError(conv, me) {
  if (!conv.members) return null;
  const other = conv.members[0] === me ? conv.members[1] : conv.members[0];
  if (other === SUPPORT_USERNAME || other === me) return null;
  const [rows] = await pool.query('SELECT uid FROM accounts WHERE uid = ?', [other]);
  return rows.some((r) => r.uid === other) ? null : 'recipient_not_found';
}

// Chặn gửi tin hỗ trợ quá nhanh
function rejectSupportFlood(res, me, count) {
  if (!count || me === SUPPORT_USERNAME) return false;
  const wait = supportRateLimit(me, count);
  if (!wait) return false;
  res.set('Retry-After', String(wait));
  res.status(429).json({ error: 'rate_limited', retryAfter: wait });
  return true;
}

// Tìm tin nhắn mình xem được
async function findVisibleMessage(id, me) {
  const [rows] = await pool.query(
    `SELECT * FROM chat_messages
     WHERE id = ? AND NOT EXISTS (SELECT 1 FROM chat_hidden h WHERE h.username = ? AND h.message_id = chat_messages.id)`,
    [id, me]
  );
  const row = rows[0];
  const conv = row && parseConvId(row.conv_id);
  if (!conv || !(await canView(conv, me))) return null;
  return { row, conv };
}

router.get('/messages', async (req, res, next) => {
  try {
    const after = Number(req.query.after) || 0;
    const me = req.account.uid;
    const only = req.query.conv ? String(req.query.conv) : '';
    if (only && !parseConvId(only)) return res.status(400).json({ error: 'invalid_conversation' });

    const groupConvs = (await getGroupIds(me)).map(groupConvId);
    const visible = ['member_a = ?', 'member_b = ?'];
    const params = [after, me, me];
    if (groupConvs.length) {
      visible.push('conv_id IN (?)');
      params.push(groupConvs);
    }
    if (only) params.push(only);
    params.push(me, PAGE_SIZE);

    const [rows] = await pool.query(
      `SELECT * FROM chat_messages
       WHERE id > ? AND (${visible.join(' OR ')})${only ? ' AND conv_id = ?' : ''}
         AND NOT EXISTS (SELECT 1 FROM chat_hidden h WHERE h.username = ? AND h.message_id = chat_messages.id)
       ORDER BY id LIMIT ?`,
      params
    );
    return res.json({ data: rows.map(toMessage), more: rows.length === PAGE_SIZE });
  } catch (e) {
    return next(e);
  }
});

router.post('/messages', async (req, res, next) => {
  try {
    const convId = String(req.body?.convId || '');
    const conv = parseConvId(convId);
    if (!conv || !isCanonical(conv)) return res.status(400).json({ error: 'invalid_conversation' });
    const me = req.account.uid;
    const error = await sendError(conv, me);
    if (error) return res.status(403).json({ error });
    const missing = await recipientError(conv, me);
    if (missing) return res.status(404).json({ error: missing });

    const row = messageRow(
      convId,
      { ...req.body, senderExt: me, senderName: await getAccountName(req.account) },
      { attachment: null }
    );
    if (!row) return res.status(400).json({ error: 'empty_message' });
    if (rejectSupportFlood(res, me, isSupportConv(conv) ? 1 : 0)) return undefined;
    const [result] = await pool.query(INSERT_MESSAGES, [[row]]);
    const [rows] = await pool.query('SELECT * FROM chat_messages WHERE id = ?', [result.insertId]);
    const message = toMessage(rows[0]);
    pushMessage(conv, message).catch(() => {});
    return res.status(201).json({ data: message });
  } catch (e) {
    return next(e);
  }
});

router.post('/messages/:id/recall', async (req, res, next) => {
  try {
    const me = req.account.uid;
    const found = await findVisibleMessage(parseId(req.params.id), me);
    if (!found) return res.status(404).json({ error: 'not_found' });
    const { row, conv } = found;
    if (row.sender_ext !== me || row.event) return res.status(403).json({ error: 'forbidden' });
    if (!row.recalled_at) {
      await pool.query(
        `UPDATE chat_messages SET text = '', attachment = NULL, meeting = NULL, recalled_at = ?,
           pinned_at = NULL, pinned_by = NULL, reactions = NULL, file_id = NULL WHERE id = ?`,
        [new Date(), row.id]
      );
      if (row.file_id) await releaseUnusedFiles([row.file_id]).catch(() => {});
    }
    const [rows] = await pool.query('SELECT * FROM chat_messages WHERE id = ?', [row.id]);
    const message = toMessage(rows[0]);
    push({ type: 'chat:recall', data: message }, { to: await convMembers(conv), permission: 'chat.use' });
    if (isSupportConv(conv)) push({ type: 'support:recall', data: message }, { permission: SUPPORT_PERMISSION });
    return res.json({ data: message });
  } catch (e) {
    return next(e);
  }
});

router.post('/messages/:id/pin', async (req, res, next) => {
  try {
    const me = req.account.uid;
    const found = await findVisibleMessage(parseId(req.params.id), me);
    if (!found) return res.status(404).json({ error: 'not_found' });
    const { row, conv } = found;
    const error = await sendError(conv, me);
    if (error) return res.status(403).json({ error });
    if (row.event || row.recalled_at) return res.status(400).json({ error: 'cannot_pin' });

    const pinned = req.body?.pinned !== false;
    if (pinned === Boolean(row.pinned_at)) return res.json({ data: toMessage(row) });
    if (pinned) {
      const [[{ total }]] = await pool.query(
        'SELECT COUNT(*) AS total FROM chat_messages WHERE conv_id = ? AND pinned_at IS NOT NULL',
        [row.conv_id]
      );
      if (total >= MAX_PINNED) return res.status(409).json({ error: 'pin_limit' });
    }

    const now = new Date();
    await pool.query('UPDATE chat_messages SET pinned_at = ?, pinned_by = ?, pin_changed_at = ? WHERE id = ?', [
      pinned ? now : null,
      pinned ? me : null,
      now,
      row.id,
    ]);
    const [rows] = await pool.query('SELECT * FROM chat_messages WHERE id = ?', [row.id]);
    const message = toMessage(rows[0]);
    const members = await convMembers(conv);
    push({ type: 'chat:pin', data: message }, { to: members, permission: 'chat.use' });
    await postEvents(row.conv_id, req.account, [{ type: pinned ? 'pinned' : 'unpinned', messageId: row.id }], members);
    return res.json({ data: message });
  } catch (e) {
    return next(e);
  }
});

const rawFile = express.raw({ type: () => true, limit: MAX_FILE_BYTES });
router.post(
  '/files',
  limitPerAccount('chat-file', { max: 200, windowMs: 60 * 60 * 1000 }),
  rawFile,
  async (req, res, next) => {
    let stored = null;
    let db = null;
    try {
      const convId = String(req.query.convId || '');
      const conv = parseConvId(convId);
      if (!conv || !isCanonical(conv)) return res.status(400).json({ error: 'invalid_conversation' });
      const me = req.account.uid;
      const error = await sendError(conv, me);
      if (error) return res.status(403).json({ error });
      const missing = await recipientError(conv, me);
      if (missing) return res.status(404).json({ error: missing });

      const data = Buffer.isBuffer(req.body) ? req.body : null;
      if (!data?.length) return res.status(400).json({ error: 'empty_file' });
      const info = classifyUpload(data, {
        name: req.query.name,
        kind: req.query.kind,
        voice: req.query.voice === '1',
        width: req.query.width,
        height: req.query.height,
        duration: req.query.duration,
      });
      if (info.error) return res.status(info.error === 'blocked_type' ? 415 : 400).json({ error: info.error });
      if (rejectSupportFlood(res, me, isSupportConv(conv) ? 1 : 0)) return undefined;

      stored = await writeStoredFile(data);
      const senderName = await getAccountName(req.account);
      db = await pool.getConnection();
      await db.beginTransaction();
      const [file] = await db.query(
        `INSERT INTO chat_files (conv_id, uploader, kind, name, mime_type, size, storage_path, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [convId, me, info.kind, info.name, info.mime, data.length, stored, new Date()]
      );
      const attachment = {
        fileId: file.insertId,
        kind: info.kind,
        name: info.name,
        size: data.length,
        mime: info.mime,
        ...info.extra,
      };
      const values = messageRow(convId, { text: '', senderExt: me, senderName }, { attachment });
      const [result] = await db.query(INSERT_MESSAGES, [[values]]);
      await db.query('UPDATE chat_messages SET file_id = ? WHERE id = ?', [file.insertId, result.insertId]);
      await db.commit();
      db.release();
      db = null;

      const [rows] = await pool.query('SELECT * FROM chat_messages WHERE id = ?', [result.insertId]);
      const message = toMessage(rows[0]);
      pushMessage(conv, message).catch(() => {});
      return res.status(201).json({ data: message });
    } catch (e) {
      if (db) {
        await db.rollback().catch(() => {});
        db.release();
      }
      if (stored) await removeStoredFile(stored).catch(() => {});
      return next(e);
    }
  }
);

router.get('/files/:id', async (req, res, next) => {
  try {
    const me = req.account.uid;
    const id = parseId(req.params.id);
    const groupConvs = (await getGroupIds(me)).map(groupConvId);
    const visible = ['m.member_a = ?', 'm.member_b = ?'];
    const params = [id, me, me];
    if (groupConvs.length) {
      visible.push('m.conv_id IN (?)');
      params.push(groupConvs);
    }
    const [rows] = await pool.query(
      `SELECT f.* FROM chat_files f
       WHERE f.id = ? AND EXISTS (
         SELECT 1 FROM chat_messages m WHERE m.file_id = f.id AND m.recalled_at IS NULL AND (${visible.join(' OR ')})
       )`,
      params
    );
    const file = rows[0];
    if (!file) return res.status(404).json({ error: 'not_found' });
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

router.post('/messages/:id/react', async (req, res, next) => {
  let db = null;
  try {
    const me = req.account.uid;
    const emoji = req.body?.emoji ? String(req.body.emoji) : null;
    const action = req.body?.action ?? null;
    const toggle = req.body?.toggle === true;
    if (action !== null && action !== 'add' && action !== 'remove')
      return res.status(400).json({ error: 'invalid_reaction' });
    if (emoji && !REACTIONS.includes(emoji)) return res.status(400).json({ error: 'invalid_reaction' });
    if ((action || toggle) && !emoji) return res.status(400).json({ error: 'invalid_reaction' });
    const found = await findVisibleMessage(parseId(req.params.id), me);
    if (!found) return res.status(404).json({ error: 'not_found' });
    const { row, conv } = found;
    const error = await sendError(conv, me);
    if (error) return res.status(403).json({ error });
    if (row.event || row.recalled_at) return res.status(400).json({ error: 'cannot_react' });

    db = await pool.getConnection();
    await db.beginTransaction();
    const [[locked]] = await db.query('SELECT reactions FROM chat_messages WHERE id = ? FOR UPDATE', [row.id]);
    const reactions = cleanReactions(locked?.reactions);
    const before = JSON.stringify(reactions);
    const users = emoji ? reactions[emoji] || [] : [];
    const removeMine = action === 'remove' || (toggle && users.includes(me));
    if (removeMine) {
      reactions[emoji] = users.filter((u) => u !== me);
      if (!reactions[emoji].length) delete reactions[emoji];
    } else if (action === 'add' || toggle) {
      reactions[emoji] = [...users, me];
    } else {
      for (const key of Object.keys(reactions)) {
        reactions[key] = reactions[key].filter((u) => u !== me);
        if (!reactions[key].length) delete reactions[key];
      }
      if (emoji) reactions[emoji] = [...(reactions[emoji] || []), me];
    }
    const after = cleanReactions(reactions);
    if (JSON.stringify(after) !== before) {
      await db.query('UPDATE chat_messages SET reactions = ?, reaction_changed_at = ? WHERE id = ?', [
        Object.keys(after).length ? JSON.stringify(after) : null,
        new Date(),
        row.id,
      ]);
    }
    await db.commit();
    db.release();
    db = null;

    const [rows] = await pool.query('SELECT * FROM chat_messages WHERE id = ?', [row.id]);
    const message = toMessage(rows[0]);
    push({ type: 'chat:react', data: message }, { to: await convMembers(conv), permission: 'chat.use' });
    return res.json({ data: message });
  } catch (e) {
    if (db) {
      await db.rollback().catch(() => {});
      db.release();
    }
    return next(e);
  }
});

router.post('/messages/:id/hide', async (req, res, next) => {
  try {
    const me = req.account.uid;
    const found = await findVisibleMessage(parseId(req.params.id), me);
    if (!found) return res.status(404).json({ error: 'not_found' });
    await pool.query('INSERT IGNORE INTO chat_hidden (username, message_id, hidden_at) VALUES (?, ?, ?)', [
      me,
      found.row.id,
      new Date(),
    ]);
    push({ type: 'chat:hide', ids: [found.row.id], convId: found.row.conv_id }, { to: [me] });
    return res.json({ ok: true });
  } catch (e) {
    return next(e);
  }
});

router.post('/conversations/hide', async (req, res, next) => {
  try {
    const me = req.account.uid;
    const convId = String(req.body?.convId || '');
    const conv = parseConvId(convId);
    if (!conv) return res.status(400).json({ error: 'invalid_conversation' });
    if (!(await canView(conv, me))) return res.status(404).json({ error: 'not_found' });
    const [rows] = await pool.query(
      `SELECT id FROM chat_messages
       WHERE conv_id = ?
         AND NOT EXISTS (SELECT 1 FROM chat_hidden h WHERE h.username = ? AND h.message_id = chat_messages.id)`,
      [convId, me]
    );
    const ids = rows.map((r) => r.id);
    if (ids.length) {
      const now = new Date();
      await pool.query('INSERT IGNORE INTO chat_hidden (username, message_id, hidden_at) VALUES ?', [
        ids.map((id) => [me, id, now]),
      ]);
      push({ type: 'chat:hide', ids, convId }, { to: [me] });
    }
    return res.json({ ok: true, ids });
  } catch (e) {
    return next(e);
  }
});

router.post('/messages/:id/forward', async (req, res, next) => {
  try {
    const me = req.account.uid;
    const found = await findVisibleMessage(parseId(req.params.id), me);
    if (!found) return res.status(404).json({ error: 'not_found' });
    const { row } = found;
    if (row.event || row.recalled_at || row.meeting) return res.status(400).json({ error: 'cannot_forward' });

    const raw = Array.isArray(req.body?.convIds) ? req.body.convIds : [];
    const targets = [...new Set(raw.map(String))].slice(0, MAX_FORWARD);
    if (!targets.length) return res.status(400).json({ error: 'invalid_conversation' });
    const convs = targets.map((id) => ({ id, conv: parseConvId(id) }));
    if (convs.some((c) => !c.conv || !isCanonical(c.conv)))
      return res.status(400).json({ error: 'invalid_conversation' });
    for (const { conv } of convs) {
      const error = await sendError(conv, me);
      if (error) return res.status(403).json({ error });
      const missing = await recipientError(conv, me);
      if (missing) return res.status(404).json({ error: missing });
    }
    if (rejectSupportFlood(res, me, convs.filter(({ conv }) => isSupportConv(conv)).length)) return undefined;

    const senderName = await getAccountName(req.account);
    const content = {
      text: row.text,
      attachment: parseJson(row.attachment, null),
    };
    const fileAttachment = row.file_id && content.attachment?.fileId ? content.attachment : undefined;
    const created = [];
    for (const { id, conv } of convs) {
      const values = messageRow(id, { ...content, senderExt: me, senderName }, { attachment: fileAttachment });
      if (!values) continue;
      const [result] = await pool.query(INSERT_MESSAGES, [[values]]);
      await pool.query('UPDATE chat_messages SET forwarded = 1, file_id = ? WHERE id = ?', [
        fileAttachment ? row.file_id : null,
        result.insertId,
      ]);
      const [rows] = await pool.query('SELECT * FROM chat_messages WHERE id = ?', [result.insertId]);
      const message = toMessage(rows[0]);
      created.push(message);
      pushMessage(conv, message).catch(() => {});
    }
    return res.status(201).json({ data: created });
  } catch (e) {
    return next(e);
  }
});

router.get('/changes', async (req, res, next) => {
  try {
    const me = req.account.uid;
    const now = new Date();
    const since = toDate(req.query.since);
    if (!since) return res.json({ now: now.toISOString(), changed: [], recalled: [], hidden: [] });

    const groupConvs = (await getGroupIds(me)).map(groupConvId);
    const visible = ['member_a = ?', 'member_b = ?'];
    const params = [since, since, since, me, me];
    if (groupConvs.length) {
      visible.push('conv_id IN (?)');
      params.push(groupConvs);
    }
    const [changed] = await pool.query(
      `SELECT * FROM chat_messages
       WHERE (recalled_at > ? OR pin_changed_at > ? OR reaction_changed_at > ?) AND (${visible.join(' OR ')})
       ORDER BY id LIMIT ${PAGE_SIZE}`,
      params
    );
    const [hidden] = await pool.query(
      `SELECT h.message_id, m.conv_id FROM chat_hidden h JOIN chat_messages m ON m.id = h.message_id
       WHERE h.username = ? AND h.hidden_at > ? LIMIT ${PAGE_SIZE}`,
      [me, since]
    );
    return res.json({
      now: now.toISOString(),
      changed: changed.map(toMessage),
      recalled: changed.map(toMessage),
      hidden: hidden.map((h) => ({ id: h.message_id, convId: h.conv_id })),
    });
  } catch (e) {
    return next(e);
  }
});

router.get('/reads', async (req, res, next) => {
  try {
    const me = req.account.uid;
    const [rows] = await pool.query('SELECT conv_id, last_read FROM chat_reads WHERE username = ?', [me]);
    const [muted] = await pool.query('SELECT conv_id FROM chat_mutes WHERE username = ?', [me]);
    res.json({
      data: Object.fromEntries(rows.map((r) => [r.conv_id, r.last_read])),
      muted: muted.map((r) => r.conv_id),
    });
  } catch (e) {
    next(e);
  }
});

router.put('/mutes', async (req, res, next) => {
  try {
    const convId = String(req.body?.convId || '');
    if (!parseConvId(convId)) return res.status(400).json({ error: 'invalid_conversation' });
    const me = req.account.uid;
    if (req.body?.muted) {
      await pool.query('INSERT IGNORE INTO chat_mutes (username, conv_id) VALUES (?, ?)', [me, convId]);
    } else {
      await pool.query('DELETE FROM chat_mutes WHERE username = ? AND conv_id = ?', [me, convId]);
    }
    push({ type: 'chat:mute', convId, muted: Boolean(req.body?.muted) }, { to: [me] });
    return res.json({ ok: true });
  } catch (e) {
    return next(e);
  }
});

router.put('/reads', async (req, res, next) => {
  try {
    const convId = String(req.body?.convId || '');
    const time = toDate(req.body?.time);
    if (!parseConvId(convId) || !time) return res.status(400).json({ error: 'invalid_read' });
    await pool.query(
      'INSERT INTO chat_reads (username, conv_id, last_read) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE last_read = VALUES(last_read)',
      [req.account.uid, convId, time.toISOString()]
    );
    push({ type: 'chat:read', convId, time: time.toISOString() }, { to: [req.account.uid] });
    return res.json({ ok: true });
  } catch (e) {
    return next(e);
  }
});

export default router;
