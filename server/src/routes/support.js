import { Router } from 'express';
import { pool } from '../config/db.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { hasOnlineWith, push } from '../services/realtime.js';
import { toMessage } from '../services/chatMessages.js';
import { clip } from '../utils/helpers.js';
import { parseConvId } from './chat.js';
import {
  isSupportConv,
  listSupportThreads,
  postSupportEvent,
  SELECT_WITH_AGENT,
  SUPPORT_SENDER_NAME,
  pushToAgents,
  setSupportStatus,
  startIfNew,
  SUPPORT_PERMISSION,
  SUPPORT_ROLE,
  SUPPORT_STATUSES,
  SUPPORT_USERNAME,
  supportRequester,
  toSupportMessage,
} from '../services/support.js';

const router = Router();
const MAX_TEXT = 4000;
const PAGE_SIZE = 2000;

router.use(requireAuth, requirePermission('chat.use'));

router.get('/status', (req, res) => {
  res.json({ online: hasOnlineWith({ role: SUPPORT_ROLE }, req.account.uid) });
});

router.use(requirePermission(SUPPORT_PERMISSION));

// Đoạn chat hỗ trợ đã có tin chưa
async function supportConvExists(convId) {
  const [[exists]] = await pool.query('SELECT 1 AS found FROM chat_messages WHERE conv_id = ? LIMIT 1', [convId]);
  return Boolean(exists);
}

router.get('/threads', async (req, res, next) => {
  try {
    return res.json({ data: await listSupportThreads() });
  } catch (e) {
    return next(e);
  }
});

router.put('/threads/status', async (req, res, next) => {
  try {
    const convId = String(req.body?.convId || '');
    const conv = parseConvId(convId);
    if (!conv || !isSupportConv(conv)) return res.status(400).json({ error: 'invalid_conversation' });
    const status = String(req.body?.status || '');
    if (!SUPPORT_STATUSES.includes(status)) return res.status(400).json({ error: 'invalid_status' });
    if (!(await supportConvExists(convId))) return res.status(404).json({ error: 'not_found' });
    const me = req.account.uid;
    const changed = await setSupportStatus(convId, status, me);
    if (changed && status === 'done') await postSupportEvent(convId, 'support_done', me);
    else if (changed && changed.previous === 'done') await postSupportEvent(convId, 'support_reopened', me);
    return res.json({ data: changed?.thread ?? null });
  } catch (e) {
    return next(e);
  }
});

router.get('/messages', async (req, res, next) => {
  try {
    const after = Number(req.query.after) || 0;
    const [rows] = await pool.query(
      `${SELECT_WITH_AGENT} WHERE m.id > ?
         AND ((m.member_a = ? AND BINARY m.member_a = ?) OR (m.member_b = ? AND BINARY m.member_b = ?))
       ORDER BY m.id LIMIT ?`,
      [after, SUPPORT_USERNAME, SUPPORT_USERNAME, SUPPORT_USERNAME, SUPPORT_USERNAME, PAGE_SIZE]
    );
    return res.json({ data: rows.map(toSupportMessage), more: rows.length === PAGE_SIZE });
  } catch (e) {
    return next(e);
  }
});

router.post('/messages', async (req, res, next) => {
  try {
    const convId = String(req.body?.convId || '');
    const conv = parseConvId(convId);
    if (!conv || !isSupportConv(conv)) return res.status(400).json({ error: 'invalid_conversation' });
    const me = req.account.uid;
    const requester = supportRequester(conv);
    if (!requester || requester === me) return res.status(403).json({ error: 'own_conversation' });
    const text = clip(req.body?.text, MAX_TEXT);
    if (!text) return res.status(400).json({ error: 'empty_message' });
    const reopened = await setSupportStatus(convId, 'in_progress', me, { from: ['done'] });
    if (reopened) await postSupportEvent(convId, 'support_reopened', me);

    const [memberA, memberB] = conv.members;
    const [result] = await pool.query(
      `INSERT INTO chat_messages (conv_id, member_a, member_b, sender_ext, sender_name, text, agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [convId, memberA, memberB, SUPPORT_USERNAME, SUPPORT_SENDER_NAME, text, me, new Date()]
    );
    const [rows] = await pool.query(`${SELECT_WITH_AGENT} WHERE m.id = ?`, [result.insertId]);
    push({ type: 'chat:message', data: toMessage(rows[0]) }, { to: [requester], permission: 'chat.use' });
    pushToAgents('support:message', rows[0]);
    await startIfNew(convId, me);
    return res.status(201).json({ data: toSupportMessage(rows[0]) });
  } catch (e) {
    return next(e);
  }
});

export default router;
