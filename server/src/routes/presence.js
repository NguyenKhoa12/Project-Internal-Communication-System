import { Router } from 'express';
import { pool } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
const ONLINE_WINDOW_SECONDS = 90;

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT COALESCE(a.uid, a.username) AS uid, a.sip_extension, s.extension
       FROM accounts a LEFT JOIN staff s ON s.id = a.staff_id
       WHERE a.status = 'active' AND a.last_seen > NOW() - INTERVAL ? SECOND`,
      [ONLINE_WINDOW_SECONDS]
    );
    const online = new Set();
    rows.forEach((r) => {
      online.add(r.uid);
      if (r.extension) online.add(r.extension);
      if (r.sip_extension) online.add(r.sip_extension);
    });
    res.json({ data: [...online] });
  } catch (e) {
    next(e);
  }
});

export default router;
