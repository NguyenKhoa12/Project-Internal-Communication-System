import { pool } from '../config/db.js';
import { push } from './realtime.js';
import { toMessage } from './chatMessages.js';
import { toIso } from '../utils/helpers.js';

export const SUPPORT_USERNAME = 'support';
export const SUPPORT_PERMISSION = 'support.reply';
export const SUPPORT_ROLE = 'support';

// Tin trong hộp thư hỗ trợ, dạng gửi cho nhân viên hỗ trợ
export function toSupportMessage(row) {
  return {
    ...toMessage(row),
    ...(row.agent && { agent: row.agent, agentName: row.agent_name || row.agent }),
  };
}

export const SUPPORT_SENDER_NAME = 'Bộ phận hỗ trợ';

export const SELECT_WITH_AGENT = `SELECT m.*, COALESCE(s.name, a.username) AS agent_name FROM chat_messages m
  LEFT JOIN accounts a ON a.uid = m.agent LEFT JOIN staff s ON s.id = a.staff_id`;

// Đẩy tin tới nhân viên hỗ trợ
export function pushToAgents(type, row) {
  push({ type, data: toSupportMessage(row) }, { permission: SUPPORT_PERMISSION });
}

export const SUPPORT_STATUSES = ['new', 'in_progress', 'done'];

const SELECT_THREADS = `SELECT t.*, COALESCE(s.name, a.username) AS updated_by_name FROM support_threads t
  LEFT JOIN accounts a ON a.uid = t.updated_by LEFT JOIN staff s ON s.id = a.staff_id`;

export function toSupportThread(row) {
  return {
    convId: row.conv_id,
    status: row.status,
    updatedBy: row.updated_by || null,
    updatedByName: row.updated_by ? row.updated_by_name || row.updated_by : null,
    updatedAt: toIso(row.updated_at),
  };
}

export async function listSupportThreads() {
  const [rows] = await pool.query(SELECT_THREADS);
  return rows.map(toSupportThread);
}

// Đổi trạng thái rồi báo các nhân viên hỗ trợ
export async function setSupportStatus(convId, status, by, { from = null } = {}) {
  const [current] = await pool.query('SELECT status FROM support_threads WHERE conv_id = ?', [convId]);
  const now = current[0]?.status || 'new';
  if (from && !from.includes(now)) return null;
  if (current[0] && now === status) return null;
  await pool.query(
    `INSERT INTO support_threads (conv_id, status, updated_by, updated_at) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE status = VALUES(status), updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)`,
    [convId, status, by, new Date()]
  );
  const [rows] = await pool.query(`${SELECT_THREADS} WHERE t.conv_id = ?`, [convId]);
  const thread = toSupportThread(rows[0]);
  push({ type: 'support:thread', data: thread }, { permission: SUPPORT_PERMISSION });
  return { thread, previous: now };
}

// Ghi dòng hệ thống hỗ trợ
export async function postSupportEvent(convId, type, agent) {
  const [memberA, memberB] = String(convId).slice(3).split('__');
  const requester = [memberA, memberB].find((m) => m !== SUPPORT_USERNAME);
  const [result] = await pool.query(
    `INSERT INTO chat_messages (conv_id, member_a, member_b, sender_ext, sender_name, text, event, agent, created_at)
     VALUES (?, ?, ?, ?, ?, '', ?, ?, ?)`,
    [convId, memberA, memberB, SUPPORT_USERNAME, SUPPORT_SENDER_NAME, JSON.stringify({ type }), agent, new Date()]
  );
  const [rows] = await pool.query(`${SELECT_WITH_AGENT} WHERE m.id = ?`, [result.insertId]);
  push({ type: 'chat:message', data: toMessage(rows[0]) }, { to: [requester], permission: 'chat.use' });
  pushToAgents('support:message', rows[0]);
}

// Mở lại yêu cầu đã xong
export function reopenIfDone(convId) {
  return setSupportStatus(convId, 'new', null, { from: ['done'] });
}

// Chuyển yêu cầu mới sang đang xử lý
export function startIfNew(convId, agent) {
  return setSupportStatus(convId, 'in_progress', agent, { from: ['new'] });
}

// Người dùng của đoạn chat hỗ trợ
export function supportRequester(conv) {
  return conv.members.find((m) => m !== SUPPORT_USERNAME) || null;
}

// Kiểm tra tên đăng nhập dành riêng
export function isReservedUsername(username) {
  return String(username || '').toLowerCase() === SUPPORT_USERNAME;
}

// Kiểm tra đoạn chat hỗ trợ
export function isSupportConv(conv) {
  return Boolean(conv?.members?.includes(SUPPORT_USERNAME));
}

const SUPPORT_RATE_MAX = 10;
const SUPPORT_RATE_WINDOW_MS = 60 * 1000;
const sent = new Map();

// Giới hạn tốc độ gửi tin hỗ trợ
export function supportRateLimit(username, count = 1) {
  const now = Date.now();
  const recent = (sent.get(username) || []).filter((time) => now - time < SUPPORT_RATE_WINDOW_MS);
  if (recent.length + count > SUPPORT_RATE_MAX) {
    sent.set(username, recent);
    const oldest = recent[Math.max(0, recent.length + count - SUPPORT_RATE_MAX - 1)] ?? now;
    return Math.max(1, Math.ceil((oldest + SUPPORT_RATE_WINDOW_MS - now) / 1000));
  }
  for (let i = 0; i < count; i += 1) recent.push(now);
  sent.set(username, recent);
  return 0;
}

setInterval(() => {
  const now = Date.now();
  sent.forEach((times, username) => {
    if (!times.some((time) => now - time < SUPPORT_RATE_WINDOW_MS)) sent.delete(username);
  });
}, SUPPORT_RATE_WINDOW_MS).unref();
