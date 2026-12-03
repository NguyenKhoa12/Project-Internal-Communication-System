import { Router } from 'express';
import { pool, withTransaction } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { parseJson } from '../utils/helpers.js';
import { decryptSipPref, encryptSipPref } from '../services/secrets.js';

const router = Router();
const PREF_KEYS = ['settings', 'dialer', 'sip', 'recentCalls', 'theme', 'language', 'scheduleSeen', 'conferenceSeen'];
const MAX_VALUE_LENGTH = 64 * 1024;
const MAX_SEEN_IDS = 200;

router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT pref_key, value FROM user_prefs WHERE account_id = ?', [req.account.id]);
    // Giá trị cài đặt trả về
    const value = (r) => (r.pref_key === 'sip' ? decryptSipPref(parseJson(r.value, null)) : parseJson(r.value, null));
    res.json({ data: Object.fromEntries(rows.map((r) => [r.pref_key, value(r)])) });
  } catch (e) {
    next(e);
  }
});

router.post('/conferenceSeen/add', async (req, res, next) => {
  try {
    const raw = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids = [...new Set(raw.filter((id) => Number.isSafeInteger(id) && id > 0))].slice(0, MAX_SEEN_IDS);
    if (!ids.length) return res.status(400).json({ error: 'invalid_pref' });
    const accountId = req.account.id;
    const seen = await withTransaction(async (conn) => {
      await conn.query(
        "INSERT IGNORE INTO user_prefs (account_id, pref_key, value) VALUES (?, 'conferenceSeen', '[]')",
        [accountId]
      );
      const [rows] = await conn.query(
        "SELECT value FROM user_prefs WHERE account_id = ? AND pref_key = 'conferenceSeen' FOR UPDATE",
        [accountId]
      );
      const current = parseJson(rows[0]?.value, []);
      const saved = Array.isArray(current) ? current.filter((id) => Number.isSafeInteger(id)) : [];
      const merged = [...new Set([...saved, ...ids])];
      const [existing] = await conn.query('SELECT id FROM conference_rooms WHERE id IN (?)', [merged]);
      const alive = new Set(existing.map((r) => Number(r.id)));
      const next = merged.filter((id) => alive.has(id));
      await conn.query("UPDATE user_prefs SET value = ? WHERE account_id = ? AND pref_key = 'conferenceSeen'", [
        JSON.stringify(next),
        accountId,
      ]);
      return next;
    });
    return res.json({ data: seen });
  } catch (e) {
    return next(e);
  }
});

router.put('/:key', async (req, res, next) => {
  try {
    const { key } = req.params;
    if (!PREF_KEYS.includes(key)) return res.status(400).json({ error: 'invalid_pref' });
    const raw = req.body?.value ?? null;
    const value = JSON.stringify(key === 'sip' ? encryptSipPref(raw) : raw);
    if (value.length > MAX_VALUE_LENGTH) return res.status(400).json({ error: 'invalid_pref' });
    await pool.query(
      'INSERT INTO user_prefs (account_id, pref_key, value) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)',
      [req.account.id, key, value]
    );
    return res.json({ ok: true });
  } catch (e) {
    return next(e);
  }
});

export default router;
