import { Router } from 'express';
import { pool } from '../config/db.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { parseId, parseJson, toIso } from '../utils/helpers.js';

const router = Router();
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;

router.use(requireAuth, requireAdmin);

router.get('/', async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || DEFAULT_LIMIT, 1), MAX_LIMIT);
    const before = parseId(req.query.before);
    const action = /^[a-z_]{1,40}$/.test(String(req.query.action || '')) ? req.query.action : null;
    const where = [];
    const params = [];
    if (before) {
      where.push('id < ?');
      params.push(before);
    }
    if (action) {
      where.push('action = ?');
      params.push(action);
    }
    const [rows] = await pool.query(
      `SELECT * FROM audit_log ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`,
      [...params, limit]
    );
    res.json({
      data: rows.map((r) => ({
        id: r.id,
        time: toIso(r.created_at),
        accountId: r.account_id,
        username: r.username,
        ip: r.ip,
        action: r.action,
        target: r.target,
        detail: parseJson(r.detail, null),
      })),
      more: rows.length === limit,
    });
  } catch (e) {
    next(e);
  }
});

export default router;
