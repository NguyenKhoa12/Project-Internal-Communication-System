import { pool } from '../config/db.js';
import { push } from './realtime.js';
import { getAccountName, parseJson, toIso } from '../utils/helpers.js';

export const REACTIONS = ['👍', '❤️', '😆', '😮', '😢', '😡'];
export const MAX_SAME_REACTION = 50;

// Chuẩn hóa cảm xúc của tin
export function cleanReactions(value) {
  const parsed = typeof value === 'string' ? parseJson(value, null) : value;
  if (!parsed || typeof parsed !== 'object') return {};
  const out = {};
  for (const emoji of REACTIONS) {
    if (!Array.isArray(parsed[emoji])) continue;
    const seen = new Map();
    const users = [];
    for (const user of parsed[emoji].map(String)) {
      const count = (seen.get(user) || 0) + 1;
      if (count > MAX_SAME_REACTION) continue;
      seen.set(user, count);
      users.push(user);
    }
    if (users.length) out[emoji] = users;
  }
  return out;
}

export function toMessage(row) {
  const reactions = row.reactions ? cleanReactions(row.reactions) : {};
  return {
    id: row.id,
    convId: row.conv_id,
    senderExt: row.sender_ext,
    senderName: row.sender_name,
    text: row.text,
    time: toIso(row.created_at),
    ...(row.attachment && { attachment: parseJson(row.attachment, null) }),
    ...(row.meeting && { meeting: parseJson(row.meeting, null) }),
    ...(row.event && { event: parseJson(row.event, null) }),
    ...(row.recalled_at && { recalled: true }),
    ...(row.forwarded && { forwarded: true }),
    ...(row.pinned_at && { pinned: true, pinnedBy: row.pinned_by, pinnedAt: toIso(row.pinned_at) }),
    ...(Object.keys(reactions).length && { reactions }),
  };
}

// Hai người của đoạn chat 1-1
function directMembers(convId) {
  if (!String(convId).startsWith('dm:')) return [null, null];
  const [a = null, b = null] = String(convId).slice(3).split('__');
  return [a, b];
}

// Ghi và gửi tin hệ thống
export async function postEvents(convId, account, events, to) {
  const senderName = await getAccountName(account);
  const [memberA, memberB] = directMembers(convId);
  for (const event of events) {
    const [result] = await pool.query(
      `INSERT INTO chat_messages (conv_id, member_a, member_b, sender_ext, sender_name, text, event, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [convId, memberA, memberB, account.uid, senderName, '', JSON.stringify(event), new Date()]
    );
    const [rows] = await pool.query('SELECT * FROM chat_messages WHERE id = ?', [result.insertId]);
    push({ type: 'chat:message', data: toMessage(rows[0]) }, { to, permission: 'chat.use' });
  }
}
