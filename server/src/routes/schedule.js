import { Router } from 'express';
import { pool } from '../config/db.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { push } from '../services/realtime.js';
import { clip } from '../utils/helpers.js';
import { managedDepartment, sendOutOfScope } from '../services/scope.js';

const router = Router();
export const SLOT_PATTERN = /^\d{4}-\d{2}-\d{2}_\d{1,2}$/;

router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT slot_key, title FROM schedule_events');
    res.json({ data: Object.fromEntries(rows.map((r) => [r.slot_key, { title: r.title }])) });
  } catch (e) {
    next(e);
  }
});

router.put('/:slot', requirePermission('schedule.manage'), async (req, res, next) => {
  try {
    const { slot } = req.params;
    if (!SLOT_PATTERN.test(slot)) return res.status(400).json({ error: 'invalid_slot' });
    if ((await managedDepartment(req.account)) !== null) return sendOutOfScope(res);
    const title = clip(req.body?.title, 200);
    if (title) {
      await pool.query(
        'INSERT INTO schedule_events (slot_key, title) VALUES (?, ?) ON DUPLICATE KEY UPDATE title = VALUES(title)',
        [slot, title]
      );
    } else {
      await pool.query('DELETE FROM schedule_events WHERE slot_key = ?', [slot]);
    }
    push({ type: 'schedule:changed' });
    return res.json({ ok: true });
  } catch (e) {
    return next(e);
  }
});

export default router;
