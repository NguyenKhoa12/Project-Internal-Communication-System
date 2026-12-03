import { Router } from 'express';
import { pool, withTransaction } from '../config/db.js';
import { isAdminAccount, requireAuth, requirePermission } from '../middleware/auth.js';
import { clip, getAccountDepartment, getAccountName, idParam, parseJson, toIso } from '../utils/helpers.js';
import { parseDataUrl, toDataUrl } from './media.js';
import { audit } from '../services/audit.js';
import { limitPerAccount } from '../middleware/rateLimit.js';
import { push } from '../services/realtime.js';

const router = Router();
const TARGET_TYPES = ['all', 'department', 'staff', 'group'];
const CATEGORIES = ['general', 'academic', 'event', 'urgent'];
const SELECT_NOTIFICATIONS = 'SELECT n.* FROM notifications n';
const PHOTO_LAYOUTS = ['grid', 'featured', 'banner', 'carousel'];
const MAX_PHOTOS = 10;

router.use(requireAuth);
router.param('id', idParam);

// Chuẩn hóa đối tượng nhận
function cleanTarget(type, value) {
  if (type === 'all') return { value: null };
  if (type === 'department' && typeof value === 'string' && value) return { value: clip(value, 32) };
  if (type === 'staff' && Number.isSafeInteger(value)) return { value };
  if (type === 'group' && Array.isArray(value) && value.length && value.every(Number.isSafeInteger)) return { value };
  return null;
}

// Dòng INSERT vào notifications
export function notificationRow(n, { clientId = null, time = new Date() } = {}) {
  const title = clip(n.title, 200);
  const message = clip(n.message, 10000);
  const target = TARGET_TYPES.includes(n.targetType) ? cleanTarget(n.targetType, n.targetValue) : null;
  if (!title || !message || !target) return null;
  return [
    clientId,
    title,
    message,
    clip(n.senderName, 100),
    clip(n.senderExt, 32),
    CATEGORIES.includes(n.category) ? n.category : 'general',
    n.pinned ? 1 : 0,
    n.targetType,
    target.value === null ? null : JSON.stringify(target.value),
    time,
  ];
}

export const INSERT_NOTIFICATIONS =
  'INSERT IGNORE INTO notifications (client_id, title, message, sender_name, sender_ext, category, pinned, target_type, target_value, created_at) VALUES ?';

let likesTableWarned = false;
function isMissingLikesTable(e) {
  if (e?.code !== 'ER_NO_SUCH_TABLE' || !String(e.sqlMessage || '').includes('notification_likes')) return false;
  if (!likesTableWarned) {
    likesTableWarned = true;
    console.error('Thiếu bảng notification_likes: chạy "sudo mysql < sql/schema.sql" để bật nút thích trên bảng tin');
  }
  return true;
}

// Lượt thích của các thông báo
async function likeInfo(ids, username) {
  const info = { counts: new Map(), mine: new Set() };
  if (!ids.length) return info;
  try {
    const [counts] = await pool.query(
      'SELECT notification_id, COUNT(*) AS likes FROM notification_likes WHERE notification_id IN (?) GROUP BY notification_id',
      [ids]
    );
    counts.forEach((r) => info.counts.set(r.notification_id, Number(r.likes)));
    if (username) {
      const [mine] = await pool.query(
        'SELECT notification_id FROM notification_likes WHERE username = ? AND notification_id IN (?)',
        [username, ids]
      );
      mine.forEach((r) => info.mine.add(r.notification_id));
    }
  } catch (e) {
    if (isMissingLikesTable(e)) return { counts: new Map(), mine: new Set() };
    throw e;
  }
  return info;
}

const NO_LIKES = { counts: new Map(), mine: new Set() };

let photosTableWarned = false;
function isMissingPhotosSchema(e) {
  const missingTable = e?.code === 'ER_NO_SUCH_TABLE' && String(e.sqlMessage || '').includes('notification_photos');
  const missingColumn = e?.code === 'ER_BAD_FIELD_ERROR' && /photo_layout|cover_photo/.test(String(e.sqlMessage || ''));
  if (!missingTable && !missingColumn) return false;
  if (!photosTableWarned) {
    photosTableWarned = true;
    console.error('Thiếu bảng notification_photos: chạy "sudo mysql < sql/schema.sql" để đăng nhiều ảnh trên bảng tin');
  }
  return true;
}

// Danh sách ảnh của các bài
async function photoInfo(ids) {
  const photos = new Map();
  if (!ids.length) return photos;
  const add = (id, photo) => photos.set(id, [...(photos.get(id) || []), photo]);
  try {
    const [rows] = await pool.query(
      'SELECT notification_id, position, caption FROM notification_photos WHERE notification_id IN (?) ORDER BY notification_id, position',
      [ids]
    );
    rows.forEach((r) => add(r.notification_id, { position: r.position, caption: r.caption || '' }));
  } catch (e) {
    if (!isMissingPhotosSchema(e)) throw e;
    const [rows] = await pool.query('SELECT notification_id FROM notification_images WHERE notification_id IN (?)', [
      ids,
    ]);
    rows.forEach((r) => add(r.notification_id, { position: 0, caption: '' }));
  }
  return photos;
}

// Vị trí ảnh đưa lên trang chủ
function coverPosition(row, photos) {
  const wanted = Number(row.cover_photo) || 0;
  return photos.some((p) => p.position === wanted) ? wanted : (photos[0]?.position ?? 0);
}

function toNotification(row, readBy, likes = NO_LIKES, photoMap = new Map()) {
  const photos = photoMap.get(row.id) || [];
  return {
    id: row.id,
    title: row.title,
    message: row.message,
    senderName: row.sender_name,
    senderExt: row.sender_ext,
    category: row.category,
    pinned: Boolean(row.pinned),
    targetType: row.target_type,
    targetValue: parseJson(row.target_value, null),
    hasImage: photos.length > 0,
    photos,
    photoLayout: PHOTO_LAYOUTS.includes(row.photo_layout) ? row.photo_layout : 'grid',
    coverPhoto: coverPosition(row, photos),
    createdAt: toIso(row.created_at),
    readBy: readBy.get(row.id) || [],
    likes: likes.counts.get(row.id) || 0,
    liked: likes.mine.has(row.id),
  };
}

function matches(n, { staffId, department }) {
  switch (n.targetType) {
    case 'all':
      return true;
    case 'department':
      return !!department && n.targetValue === department;
    case 'staff':
      return !!staffId && n.targetValue === staffId;
    case 'group':
      return !!staffId && Array.isArray(n.targetValue) && n.targetValue.includes(staffId);
    default:
      return false;
  }
}

// Người nhận ứng với tài khoản đang đăng nhập
async function recipientOf(account) {
  return {
    staffId: account.staff_id ? Number(account.staff_id) : null,
    department: await getAccountDepartment(account),
  };
}

async function findNotification(id, username = null) {
  const [rows] = await pool.query(`${SELECT_NOTIFICATIONS} WHERE n.id = ?`, [id]);
  if (!rows[0]) return null;
  const [reads] = await pool.query('SELECT username FROM notification_reads WHERE notification_id = ?', [id]);
  return toNotification(
    rows[0],
    new Map([[id, reads.map((r) => r.username)]]),
    await likeInfo([id], username),
    await photoInfo([id])
  );
}

router.get('/', async (req, res, next) => {
  try {
    const [rows] = await pool.query(`${SELECT_NOTIFICATIONS} ORDER BY n.created_at DESC`);
    const me = req.account.uid;
    const [reads] = await pool.query('SELECT notification_id FROM notification_reads WHERE username = ?', [me]);
    const readBy = new Map(reads.map((r) => [r.notification_id, [me]]));

    const ids = rows.map((r) => r.id);
    const likes = await likeInfo(ids, me);
    const photos = await photoInfo(ids);
    let list = rows.map((r) => toNotification(r, readBy, likes, photos));
    if (req.account.role_id !== 'admin') {
      const recipient = await recipientOf(req.account);
      list = list.filter((n) => matches(n, recipient));
    }
    res.json({ data: list });
  } catch (e) {
    next(e);
  }
});

router.get('/sent', requirePermission('notifications.send'), async (req, res, next) => {
  try {
    const admin = isAdminAccount(req.account);
    const [rows] = await pool.query(
      `${SELECT_NOTIFICATIONS}${admin ? '' : ' WHERE n.sender_ext = ?'} ORDER BY n.created_at DESC`,
      admin ? [] : [req.account.uid]
    );
    const ids = rows.map((r) => r.id);
    const [reads] = ids.length
      ? await pool.query('SELECT notification_id, username FROM notification_reads WHERE notification_id IN (?)', [ids])
      : [[]];
    const readBy = new Map();
    reads.forEach((r) => readBy.set(r.notification_id, [...(readBy.get(r.notification_id) || []), r.username]));
    const likes = await likeInfo(ids, req.account.uid);
    const photos = await photoInfo(ids);
    res.json({ data: rows.map((r) => toNotification(r, readBy, likes, photos)) });
  } catch (e) {
    next(e);
  }
});

router.post(
  '/',
  requirePermission('notifications.send'),
  limitPerAccount('notification-create', { max: 30, windowMs: 60 * 60 * 1000 }),
  async (req, res, next) => {
    try {
      const row = notificationRow({
        ...req.body,
        senderExt: req.account.uid,
        senderName: await getAccountName(req.account),
      });
      if (!row) return res.status(400).json({ error: 'invalid_notification' });
      const photos = parsePhotos(req.body);
      if (!photos) return res.status(400).json({ error: 'invalid_image' });
      const layout = PHOTO_LAYOUTS.includes(req.body?.photoLayout) ? req.body.photoLayout : 'grid';
      const wantedCover = req.body?.coverPhoto;
      const cover =
        Number.isSafeInteger(wantedCover) && wantedCover >= 0 && wantedCover < photos.length ? wantedCover : 0;
      const id = await withTransaction(async (conn) => {
        const [result] = await conn.query(INSERT_NOTIFICATIONS, [[row]]);
        if (photos.length) {
          await conn.query(
            'INSERT INTO notification_photos (notification_id, position, caption, mime_type, data) VALUES ?',
            [photos.map((p, i) => [result.insertId, i, p.caption, p.mime, p.data])]
          );
          await conn.query('UPDATE notifications SET photo_layout = ?, cover_photo = ? WHERE id = ?', [
            layout,
            cover,
            result.insertId,
          ]);
        }
        return result.insertId;
      });
      return res.status(201).json({ data: await findNotification(id, req.account.uid) });
    } catch (e) {
      if (isMissingPhotosSchema(e)) return res.status(503).json({ error: 'photos_unavailable' });
      return next(e);
    }
  }
);

// Ảnh gửi kèm bài
function parsePhotos(body) {
  let list = [];
  if (Array.isArray(body?.photos)) list = body.photos;
  else if (body?.image != null && body.image !== '') list = [{ image: body.image }];
  if (list.length > MAX_PHOTOS) return null;
  const photos = [];
  for (const item of list) {
    const image = parseDataUrl(item?.image);
    if (!image) return null;
    photos.push({ ...image, caption: clip(item?.caption, 500) });
  }
  return photos;
}

// Bài mà tài khoản đang đăng nhập được xem
async function visibleNotification(req) {
  const noti = await findNotification(Number(req.params.id));
  if (!noti) return null;
  const isSender = noti.senderExt === req.account.uid;
  if (req.account.role_id !== 'admin' && !isSender && !matches(noti, await recipientOf(req.account))) return null;
  return noti;
}

// Dữ liệu một ảnh của bài
async function photoData(id, position) {
  try {
    const [rows] = await pool.query(
      'SELECT mime_type, data FROM notification_photos WHERE notification_id = ? AND position = ?',
      [id, position]
    );
    return rows[0] || null;
  } catch (e) {
    if (!isMissingPhotosSchema(e)) throw e;
    if (position !== 0) return null;
    const [rows] = await pool.query('SELECT mime_type, data FROM notification_images WHERE notification_id = ?', [id]);
    return rows[0] || null;
  }
}

// Ảnh đưa lên trang chủ của bài
router.get('/:id/image', async (req, res, next) => {
  try {
    const noti = await visibleNotification(req);
    if (!noti) return res.status(404).json({ error: 'not_found' });
    const photo = await photoData(noti.id, noti.coverPhoto);
    if (!photo) return res.status(404).json({ error: 'not_found' });
    return res.json({ data: toDataUrl(photo) });
  } catch (e) {
    return next(e);
  }
});

// Một ảnh trong bài
router.get('/:id/photos/:position', async (req, res, next) => {
  try {
    const position = Number(req.params.position);
    if (!Number.isSafeInteger(position) || position < 0 || position >= MAX_PHOTOS) {
      return res.status(404).json({ error: 'not_found' });
    }
    const noti = await visibleNotification(req);
    if (!noti) return res.status(404).json({ error: 'not_found' });
    const photo = await photoData(noti.id, position);
    if (!photo) return res.status(404).json({ error: 'not_found' });
    return res.json({ data: toDataUrl(photo) });
  } catch (e) {
    return next(e);
  }
});

// Chỉ người gửi hoặc admin được ghim / xóa thông báo
async function ownNotificationId(req, res) {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id)) {
    res.status(404).json({ error: 'not_found' });
    return null;
  }
  const [rows] = await pool.query('SELECT sender_ext FROM notifications WHERE id = ?', [id]);
  if (!rows[0]) {
    res.status(404).json({ error: 'not_found' });
    return null;
  }
  if (!isAdminAccount(req.account) && rows[0].sender_ext !== req.account.uid) {
    res.status(403).json({ error: 'forbidden' });
    return null;
  }
  return id;
}

router.patch('/:id', requirePermission('notifications.send'), async (req, res, next) => {
  try {
    if (typeof req.body?.pinned !== 'boolean') return res.status(400).json({ error: 'invalid_notification' });
    const id = await ownNotificationId(req, res);
    if (id === null) return undefined;
    await pool.query('UPDATE notifications SET pinned = ? WHERE id = ?', [req.body.pinned ? 1 : 0, id]);
    return res.json({ data: await findNotification(id, req.account.uid) });
  } catch (e) {
    return next(e);
  }
});

router.delete('/:id', requirePermission('notifications.send'), async (req, res, next) => {
  try {
    const id = await ownNotificationId(req, res);
    if (id === null) return undefined;
    await pool.query('DELETE FROM notifications WHERE id = ?', [id]);
    audit(req, 'notification_deleted', { target: id });
    return res.json({ ok: true });
  } catch (e) {
    return next(e);
  }
});

router.put(
  '/:id/like',
  limitPerAccount('notification-like', { max: 120, windowMs: 60 * 1000 }),
  async (req, res, next) => {
    try {
      if (typeof req.body?.liked !== 'boolean') return res.status(400).json({ error: 'invalid_like' });
      const noti = await findNotification(Number(req.params.id));
      if (!noti) return res.status(404).json({ error: 'not_found' });
      const me = req.account.uid;
      const isSender = noti.senderExt === me;
      if (req.account.role_id !== 'admin' && !isSender && !matches(noti, await recipientOf(req.account))) {
        return res.status(404).json({ error: 'not_found' });
      }
      if (req.body.liked) {
        await pool.query('INSERT IGNORE INTO notification_likes (notification_id, username) VALUES (?, ?)', [
          noti.id,
          me,
        ]);
      } else {
        await pool.query('DELETE FROM notification_likes WHERE notification_id = ? AND username = ?', [noti.id, me]);
      }
      const [[{ likes }]] = await pool.query(
        'SELECT COUNT(*) AS likes FROM notification_likes WHERE notification_id = ?',
        [noti.id]
      );
      push({ type: 'notifications:like', id: noti.id, likes: Number(likes) });
      return res.json({ data: { id: noti.id, liked: req.body.liked, likes: Number(likes) } });
    } catch (e) {
      if (isMissingLikesTable(e)) return res.status(503).json({ error: 'likes_unavailable' });
      return next(e);
    }
  }
);

router.post('/read', async (req, res, next) => {
  try {
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).filter(Number.isSafeInteger).slice(0, 1000);
    if (ids.length) {
      const [rows] = await pool.query('SELECT id, target_type, target_value FROM notifications WHERE id IN (?)', [ids]);
      const me = isAdminAccount(req.account) ? null : await recipientOf(req.account);
      const mine = rows
        .filter((r) => !me || matches({ targetType: r.target_type, targetValue: parseJson(r.target_value, null) }, me))
        .map((r) => [r.id, req.account.uid]);
      if (mine.length) {
        await pool.query('INSERT IGNORE INTO notification_reads (notification_id, username) VALUES ?', [mine]);
      }
    }
    return res.json({ ok: true });
  } catch (e) {
    return next(e);
  }
});

export default router;
