import crypto from 'node:crypto';
import { Router } from 'express';
import { pool } from '../config/db.js';
import { clip, toIso } from '../utils/helpers.js';
import { createLimiter, sendRateLimited } from '../middleware/rateLimit.js';
import { signJitsiToken } from '../services/jitsi.js';
import { findRoom, hashGuestKey } from './conferences.js';

const router = Router();
const KEY_PATTERN = /^[A-Za-z0-9_-]{20,64}$/;
const MAX_NAME = 60;
const limiter = createLimiter({ max: 30, windowMs: 10 * 60 * 1000 });

function limitGuest(req, res, next) {
  const wait = limiter.take(`guest:${req.ip}`);
  return wait ? sendRateLimited(res, wait) : next();
}

// Link còn hạn, chưa thu hồi, kèm phòng
async function findLink(key) {
  if (!KEY_PATTERN.test(String(key || ''))) return null;
  const [rows] = await pool.query(
    'SELECT * FROM conference_guest_links WHERE key_hash = ? AND revoked_at IS NULL AND expires_at > ?',
    [hashGuestKey(key), new Date()]
  );
  if (!rows[0]) return null;
  const room = await findRoom('id', rows[0].room_id);
  return room ? { link: rows[0], room } : null;
}

// Thông tin hiện ở trang khách trước khi nhập tên
function preview({ link, room }) {
  return { title: room.title, hostName: room.hostName, startTime: room.startTime, expiresAt: toIso(link.expires_at) };
}

router.post('/join', limitGuest, async (req, res, next) => {
  try {
    const found = await findLink(req.body?.key);
    if (!found) return res.status(404).json({ error: 'link_invalid' });
    const name = clip(req.body?.name, MAX_NAME);
    if (!name) return res.status(400).json({ error: 'name_required' });
    const { link, room } = found;
    const jwt = signJitsiToken({
      room: room.code,
      user: { id: `guest-${link.id}-${crypto.randomBytes(4).toString('hex')}`, name: `${name} (Khách)` },
      moderator: false,
      expiresAt: link.expires_at,
    });
    return res.json({ data: { ...preview(found), code: room.code, name: `${name} (Khách)`, jwt } });
  } catch (e) {
    return next(e);
  }
});

router.get('/:key', limitGuest, async (req, res, next) => {
  try {
    const found = await findLink(req.params.key);
    if (!found) return res.status(404).json({ error: 'link_invalid' });
    return res.json({ data: preview(found) });
  } catch (e) {
    return next(e);
  }
});

export default router;
