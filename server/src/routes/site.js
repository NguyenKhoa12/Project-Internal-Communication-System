import { Router } from 'express';
import { pool } from '../config/db.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { clip, parseJson } from '../utils/helpers.js';

const router = Router();
const MAX_CAMPUSES = 6;
const MAX_SOCIALS = 8;
const SOCIAL_TYPES = new Set(['facebook', 'youtube', 'tiktok', 'zalo', 'instagram', 'linkedin', 'other']);
const VISIT_GAP_MS = 30 * 60 * 1000;
const lastVisit = new Map();

// Chuẩn hóa liên kết http
function cleanUrl(value) {
  const text = clip(value, 300);
  if (!text) return '';
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

// Chỉ giữ các trường biết trước, cắt độ dài
function cleanFooter(body) {
  const campuses = Array.isArray(body?.campuses) ? body.campuses : [];
  const socials = Array.isArray(body?.socials) ? body.socials : [];
  return {
    schoolName: clip(body?.schoolName, 150),
    unit: clip(body?.unit, 150),
    campuses: campuses
      .map((c) => ({ name: clip(c?.name, 60), address: clip(c?.address, 250) }))
      .filter((c) => c.address)
      .slice(0, MAX_CAMPUSES),
    socials: socials
      .map((x) => ({
        type: SOCIAL_TYPES.has(x?.type) ? x.type : 'other',
        label: clip(x?.label, 60),
        url: cleanUrl(x?.url),
      }))
      .filter((x) => x.url)
      .slice(0, MAX_SOCIALS),
    phone: clip(body?.phone, 60),
    email: clip(body?.email, 120),
    website: clip(body?.website, 200),
  };
}

const MAX_LOGIN_LINES = 5;
function cleanLoginText(body) {
  const lines = Array.isArray(body?.features) ? body.features : [];
  return {
    headline: clip(body?.headline, 120),
    features: lines
      .map((line) => clip(line, 120))
      .filter(Boolean)
      .slice(0, MAX_LOGIN_LINES),
  };
}

router.get('/login-text', async (req, res, next) => {
  try {
    const [rows] = await pool.query("SELECT value FROM site_info WHERE name = 'login_text'");
    res.json({ data: cleanLoginText(parseJson(rows[0]?.value, {})) });
  } catch (e) {
    next(e);
  }
});

router.put('/login-text', requireAuth, requirePermission('system.settings'), async (req, res, next) => {
  try {
    const loginText = cleanLoginText(req.body);
    await pool.query(
      `INSERT INTO site_info (name, value, updated_by) VALUES ('login_text', ?, ?)
       ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by)`,
      [JSON.stringify(loginText), req.account.id]
    );
    res.json({ data: loginText });
  } catch (e) {
    next(e);
  }
});

router.get('/footer', async (req, res, next) => {
  try {
    const [rows] = await pool.query("SELECT value FROM site_info WHERE name = 'footer'");
    res.json({ data: cleanFooter(parseJson(rows[0]?.value, {})) });
  } catch (e) {
    next(e);
  }
});

router.put('/footer', requireAuth, requirePermission('system.settings'), async (req, res, next) => {
  try {
    const footer = cleanFooter(req.body);
    await pool.query(
      `INSERT INTO site_info (name, value, updated_by) VALUES ('footer', ?, ?)
       ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by)`,
      [JSON.stringify(footer), req.account.id]
    );
    res.json({ data: footer });
  } catch (e) {
    next(e);
  }
});

// Tổng lượt truy cập
async function getStats() {
  const [[row]] = await pool.query('SELECT COALESCE(SUM(visits), 0) AS total FROM site_visits');
  return { total: Number(row.total) };
}

router.get('/stats', requireAuth, async (req, res, next) => {
  try {
    res.json({ data: await getStats() });
  } catch (e) {
    next(e);
  }
});

router.post('/visits', requireAuth, async (req, res, next) => {
  try {
    const now = Date.now();
    const accountId = req.account.id;
    if (now - (lastVisit.get(accountId) || 0) > VISIT_GAP_MS) {
      lastVisit.set(accountId, now);
      await pool.query(
        'INSERT INTO site_visits (day, visits) VALUES (CURDATE(), 1) ON DUPLICATE KEY UPDATE visits = visits + 1'
      );
    }
    res.json({ data: await getStats() });
  } catch (e) {
    next(e);
  }
});

export default router;
