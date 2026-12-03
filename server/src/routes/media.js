import { createHash } from 'node:crypto';
import { Router } from 'express';
import { pool } from '../config/db.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { getMembership } from './chatGroups.js';
import { limitPerAccount } from '../middleware/rateLimit.js';
import { inScope, managedDepartment } from '../services/scope.js';
import { MEMBER_ID } from '../services/accountUid.js';

const DATA_URL = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const GROUP_PHOTO = /^group-(\d{1,15})$/;

// Nhận dạng loại ảnh
export function detectImageType(data) {
  if (data.length >= 8 && data.subarray(0, 8).equals(PNG_SIGNATURE)) return 'image/png';
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.length >= 12 && data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

// Đọc ảnh từ data URL
export function parseDataUrl(value) {
  const match = DATA_URL.exec(String(value || ''));
  if (!match) return null;
  const data = Buffer.from(match[2], 'base64');
  if (!data.length || data.length > MAX_IMAGE_BYTES) return null;
  const mime = detectImageType(data);
  return mime ? { mime, data } : null;
}

export function toDataUrl(row) {
  return `data:${row.mime_type};base64,${row.data.toString('base64')}`;
}

export const photoRoutes = Router();

photoRoutes.use(requireAuth);

// Quyền sửa ảnh
async function canEditPhoto(req, extension) {
  const group = GROUP_PHOTO.exec(extension);
  if (group) {
    const member = await getMembership(Number(group[1]), req.account.uid);
    return member?.admin === true && !member.deleted;
  }
  if (req.account.uid === extension) return true;
  if (!req.permissions.includes('staff.manage')) return false;
  const scope = await managedDepartment(req.account);
  if (scope === null) return true;
  const [rows] = await pool.query(
    `SELECT s.department FROM staff s LEFT JOIN accounts a ON a.staff_id = s.id
     WHERE a.uid = ? OR s.extension = ? LIMIT 1`,
    [extension, extension]
  );
  return inScope(scope, rows[0]?.department);
}

const PHOTO_VERSION = "CONCAT(UNIX_TIMESTAMP(updated_at), '-', LENGTH(data))";

photoRoutes.get('/', async (req, res, next) => {
  try {
    const [rows] = await pool.query(`SELECT extension, ${PHOTO_VERSION} AS version FROM profile_photos`);
    res.json({ data: Object.fromEntries(rows.map((r) => [r.extension, String(r.version)])) });
  } catch (e) {
    next(e);
  }
});

photoRoutes.get('/:extension', async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT mime_type, data, ${PHOTO_VERSION} AS version FROM profile_photos WHERE extension = ?`,
      [req.params.extension]
    );
    if (!rows[0]) return res.status(404).json({ error: 'not_found' });
    return res.json({ data: toDataUrl(rows[0]), version: String(rows[0].version) });
  } catch (e) {
    return next(e);
  }
});

photoRoutes.put(
  '/:extension',
  limitPerAccount('photo-upload', { max: 30, windowMs: 60 * 60 * 1000 }),
  async (req, res, next) => {
    try {
      const { extension } = req.params;
      if (!MEMBER_ID.test(extension)) return res.status(400).json({ error: 'invalid_extension' });
      if (!(await canEditPhoto(req, extension))) return res.status(403).json({ error: 'forbidden' });
      const image = parseDataUrl(req.body?.dataUrl);
      if (!image) return res.status(400).json({ error: 'invalid_image' });
      await pool.query(
        `INSERT INTO profile_photos (extension, mime_type, data, updated_by) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE mime_type = VALUES(mime_type), data = VALUES(data), updated_by = VALUES(updated_by)`,
        [extension, image.mime, image.data, req.account.id]
      );
      const [rows] = await pool.query(`SELECT ${PHOTO_VERSION} AS version FROM profile_photos WHERE extension = ?`, [
        extension,
      ]);
      return res.json({ ok: true, version: String(rows[0]?.version ?? '') });
    } catch (e) {
      return next(e);
    }
  }
);

photoRoutes.delete('/:extension', async (req, res, next) => {
  try {
    const { extension } = req.params;
    if (!(await canEditPhoto(req, extension))) return res.status(403).json({ error: 'forbidden' });
    await pool.query('DELETE FROM profile_photos WHERE extension = ?', [extension]);
    return res.json({ ok: true });
  } catch (e) {
    return next(e);
  }
});

export const siteRoutes = Router();

function saveAsset(name, image, accountId) {
  return pool.query(
    `INSERT INTO site_assets (name, mime_type, data, updated_by) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE mime_type = VALUES(mime_type), data = VALUES(data), updated_by = VALUES(updated_by)`,
    [name, image.mime, image.data, accountId]
  );
}

siteRoutes.get('/logo', async (req, res, next) => {
  try {
    const [rows] = await pool.query("SELECT mime_type, data FROM site_assets WHERE name = 'logo'");
    res.json({ data: rows[0] ? toDataUrl(rows[0]) : null });
  } catch (e) {
    next(e);
  }
});

siteRoutes.put('/logo', requireAuth, requirePermission('system.settings'), async (req, res, next) => {
  try {
    const image = parseDataUrl(req.body?.dataUrl);
    if (!image) return res.status(400).json({ error: 'invalid_image' });
    await saveAsset('logo', image, req.account.id);
    return res.json({ ok: true });
  } catch (e) {
    return next(e);
  }
});

siteRoutes.delete('/logo', requireAuth, requirePermission('system.settings'), async (req, res, next) => {
  try {
    await pool.query("DELETE FROM site_assets WHERE name = 'logo'");
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

const LOGIN_IMAGES = new Map([
  ['background', 'login-background'],
  ['side', 'login-side'],
]);
const manageSite = [requireAuth, requirePermission('system.settings')];

// Vị trí ảnh trên trang đăng nhập
function loginImage(req, res, next) {
  req.assetName = LOGIN_IMAGES.get(req.params.slot);
  if (!req.assetName) return res.status(404).json({ error: 'not_found' });
  return next();
}

siteRoutes.get('/login', async (req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT name, MD5(data) AS version FROM site_assets WHERE name IN (?)', [
      [...LOGIN_IMAGES.values()],
    ]);
    const versionOf = new Map(rows.map((r) => [r.name, r.version]));
    res.json({
      data: Object.fromEntries([...LOGIN_IMAGES].map(([slot, name]) => [slot, versionOf.get(name) || null])),
    });
  } catch (e) {
    next(e);
  }
});

siteRoutes.get('/login/:slot/image', loginImage, async (req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT mime_type, data, MD5(data) AS version FROM site_assets WHERE name = ?', [
      req.assetName,
    ]);
    if (!rows[0]) return res.status(404).json({ error: 'not_found' });
    const current = req.query.v === rows[0].version;
    res.set({
      'Content-Type': rows[0].mime_type,
      'Cache-Control': current ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.send(rows[0].data);
  } catch (e) {
    return next(e);
  }
});

siteRoutes.put('/login/:slot', manageSite, loginImage, async (req, res, next) => {
  try {
    const image = parseDataUrl(req.body?.dataUrl);
    if (!image) return res.status(400).json({ error: 'invalid_image' });
    await saveAsset(req.assetName, image, req.account.id);
    return res.json({ ok: true, version: createHash('md5').update(image.data).digest('hex') });
  } catch (e) {
    return next(e);
  }
});

siteRoutes.delete('/login/:slot', manageSite, loginImage, async (req, res, next) => {
  try {
    await pool.query('DELETE FROM site_assets WHERE name = ?', [req.assetName]);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});
