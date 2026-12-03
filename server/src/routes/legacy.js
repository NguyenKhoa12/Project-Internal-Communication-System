import { Router } from 'express';
import { withTransaction } from '../config/db.js';
import { isAdminAccount, requireAuth, requirePermission } from '../middleware/auth.js';
import { toClientId, toDate } from '../utils/helpers.js';
import { INSERT_MESSAGES, messageRow, parseConvId } from './chat.js';
import { INSERT_NOTIFICATIONS, notificationRow } from './notifications.js';
import { INSERT_ROOMS, roomRow } from './conferences.js';
import { INSERT_ASSIGNMENTS, assignmentRow } from './assignments.js';
import { INSERT_FAILED_CALLS, failedCallRow } from './calls.js';
import { SLOT_PATTERN } from './schedule.js';

const router = Router();
const BATCH = 500;
const USERNAME = /^[a-zA-Z0-9._-]{1,32}$/;

router.use(requireAuth, requirePermission('system.settings'), (req, res, next) =>
  isAdminAccount(req.account) ? next() : res.status(403).json({ error: 'forbidden' })
);

const asArray = (value) => (Array.isArray(value) ? value : []);
const asObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});

async function insertRows(conn, sql, rows) {
  const valid = rows.filter(Boolean);
  for (let i = 0; i < valid.length; i += BATCH) {
    await conn.query(sql, [valid.slice(i, i + BATCH)]);
  }
  return valid.length;
}

router.post('/import', async (req, res, next) => {
  try {
    const body = asObject(req.body);
    const now = new Date();
    const counts = await withTransaction(async (conn) => {
      const chatRows = Object.entries(asObject(body.chat)).flatMap(([convId, list]) =>
        asArray(list).map((m) =>
          messageRow(convId, m || {}, { clientId: toClientId(m?.id), time: toDate(m?.time) || now })
        )
      );

      const readRows = Object.entries(asObject(body.chatReads)).flatMap(([username, reads]) =>
        Object.entries(asObject(reads))
          .filter(([convId, time]) => USERNAME.test(username) && parseConvId(convId) && toDate(time))
          .map(([convId, time]) => [username, convId, toDate(time).toISOString()])
      );

      const notifications = asArray(body.notifications).filter((n) => n && toClientId(n.id));
      const notiRows = notifications.map((n) =>
        notificationRow(n, { clientId: toClientId(n.id), time: toDate(n.createdAt) || now })
      );

      const roomRows = asArray(body.rooms).map((r) => r && roomRow(r, { code: String(r.code || ''), now }));

      const scheduleRows = Object.entries(asObject(body.schedule))
        .filter(([slot, ev]) => SLOT_PATTERN.test(slot) && typeof ev?.title === 'string' && ev.title.trim())
        .map(([slot, ev]) => [slot, ev.title.trim().slice(0, 200)]);

      const assignmentRows = asArray(body.assignments).map(
        (a) => a && assignmentRow(a, { clientId: toClientId(a.id), time: now })
      );

      const failedRows = asArray(body.failedCalls).map(
        (c) => c && failedCallRow(c, { clientId: toClientId(c.id), time: toDate(`${c.date}T${c.time}`) || now })
      );

      const result = {
        messages: await insertRows(conn, INSERT_MESSAGES, chatRows),
        chatReads: await insertRows(
          conn,
          'INSERT IGNORE INTO chat_reads (username, conv_id, last_read) VALUES ?',
          readRows
        ),
        notifications: await insertRows(conn, INSERT_NOTIFICATIONS, notiRows),
        rooms: await insertRows(conn, INSERT_ROOMS, roomRows),
        schedule: await insertRows(conn, 'INSERT IGNORE INTO schedule_events (slot_key, title) VALUES ?', scheduleRows),
        assignments: await insertRows(conn, INSERT_ASSIGNMENTS, assignmentRows),
        failedCalls: await insertRows(conn, INSERT_FAILED_CALLS, failedRows),
      };

      const clientIds = notifications.map((n) => toClientId(n.id));
      if (clientIds.length) {
        const [saved] = await conn.query('SELECT id, client_id FROM notifications WHERE client_id IN (?)', [clientIds]);
        const idOf = new Map(saved.map((r) => [r.client_id, r.id]));
        const reads = notifications.flatMap((n) =>
          asArray(n.readBy)
            .filter((u) => USERNAME.test(String(u)) && idOf.has(toClientId(n.id)))
            .map((u) => [idOf.get(toClientId(n.id)), String(u)])
        );
        await insertRows(conn, 'INSERT IGNORE INTO notification_reads (notification_id, username) VALUES ?', reads);
      }
      return result;
    });
    res.json({ ok: true, counts });
  } catch (e) {
    next(e);
  }
});

export default router;
