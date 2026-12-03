import { timingSafeEqual } from 'node:crypto';
import express, { Router } from 'express';
import { pool } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { push } from '../services/realtime.js';
import { clip, idParam, parseJson, toIso } from '../utils/helpers.js';
import { limitPerAccount } from '../middleware/rateLimit.js';

const router = Router();
export const pbxVoicemailRoutes = Router();

const KINDS = ['recording', 'message'];
const MAX_AUDIO_BYTES = 12 * 1024 * 1024;
const MAX_DURATION = 60 * 60;
const NAME_PATTERN = /^(0[1-9]|1[0-2])-[0-5]\d (AM|PM), (0[1-9]|[12]\d|3[01])-(0[1-9]|1[0-2])-\d{4}$/;
const MAX_NAME_RETRIES = 5;
const PEER_NUMBER_PATTERN = /^[0-9*#+]{0,32}$/;
const LIST_COLUMNS =
  'id, kind, name, mime_type, LENGTH(data) AS size, duration_sec, peer_number, peer_name, heard_at, created_at';
const PBX_SETTINGS_KEY = 'pbx_voicemail';
const MAX_RING_ENTRIES = 5000;

const MAILBOX_PATTERN = /^[0-9]{1,32}$/;
const PBX_MSG_ID_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/;
const PBX_TOKEN = Buffer.from(process.env.PBX_VOICEMAIL_TOKEN || '');
const PBX_TOKEN_MIN_LENGTH = 32;
const NAME_TIME_ZONE = (() => {
  const zone = process.env.VOICEMAIL_TIMEZONE || 'Asia/Ho_Chi_Minh';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone;
  } catch {
    console.error(`VOICEMAIL_TIMEZONE không hợp lệ (${zone}), dùng Asia/Ho_Chi_Minh`);
    return 'Asia/Ho_Chi_Minh';
  }
})();
const nameFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: NAME_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

router.use(requireAuth);
router.param('id', idParam);

// Nhận dạng loại âm thanh
export function detectAudioType(data) {
  if (data.length >= 4 && data[0] === 0x1a && data[1] === 0x45 && data[2] === 0xdf && data[3] === 0xa3)
    return 'audio/webm';
  if (data.length >= 4 && data.toString('latin1', 0, 4) === 'OggS') return 'audio/ogg';
  if (data.length >= 8 && data.toString('latin1', 4, 8) === 'ftyp') return 'audio/mp4';
  if (data.length >= 12 && data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WAVE')
    return 'audio/wav';
  return null;
}

function toVoicemail(row) {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    mimeType: row.mime_type,
    size: Number(row.size) || 0,
    duration: row.duration_sec,
    peerNumber: row.peer_number,
    peerName: row.peer_name,
    heard: row.kind !== 'message' || row.heard_at !== null,
    createdAt: toIso(row.created_at),
  };
}

// Báo các tab của tài khoản tải lại hộp thư
function notifyChanged(uid, kind) {
  push({ type: 'voicemail:changed', kind }, { to: [uid] });
}

// Tên chưa dùng của tài khoản
async function nextFreeName(accountId, base) {
  const [rows] = await pool.query(
    "SELECT name FROM voicemails WHERE account_id = ? AND (name = ? OR name LIKE CONCAT(?, ' (%)'))",
    [accountId, base, base]
  );
  if (!rows.length) return base;
  let max = 1;
  rows.forEach(({ name }) => {
    const match = /\((\d+)\)$/.exec(name.slice(base.length));
    if (match) max = Math.max(max, Number(match[1]));
  });
  return `${base} (${max + 1})`;
}

// Lưu bản ghi vào hộp thư
async function insertVoicemail({
  accountId,
  kind,
  base,
  mime,
  data,
  duration,
  peerNumber,
  peerName,
  sourceId = null,
  createdAt = null,
}) {
  for (let attempt = 0; attempt < MAX_NAME_RETRIES; attempt += 1) {
    const name = await nextFreeName(accountId, base);
    try {
      const [result] = await pool.execute(
        `INSERT INTO voicemails
           (account_id, kind, name, mime_type, data, duration_sec, peer_number, peer_name, source_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ${createdAt === null ? 'NOW(3)' : 'FROM_UNIXTIME(?)'})`,
        [
          accountId,
          kind,
          name,
          mime,
          data,
          duration,
          peerNumber,
          peerName,
          sourceId,
          ...(createdAt === null ? [] : [createdAt]),
        ]
      );
      const [rows] = await pool.query(`SELECT ${LIST_COLUMNS} FROM voicemails WHERE id = ?`, [result.insertId]);
      return toVoicemail(rows[0]);
    } catch (e) {
      if (e?.code !== 'ER_DUP_ENTRY' || String(e.sqlMessage || '').includes('uq_voicemail_source')) throw e;
    }
  }
  return null;
}

// Tìm tài khoản theo số máy nhánh
async function findAccountByNumber(number) {
  const [rows] = await pool.query(
    `SELECT a.id, a.username, COALESCE(a.uid, a.username) AS uid
     FROM accounts a LEFT JOIN staff s ON s.id = a.staff_id
     WHERE a.status = 'active' AND (a.sip_extension = ? OR s.extension = ? OR a.username = ?)
     ORDER BY (a.sip_extension <=> ?) DESC, (s.extension <=> ?) DESC, a.id
     LIMIT 1`,
    [number, number, number, number, number]
  );
  return rows[0] || null;
}

// Tên file lời nhắn theo giờ để lại
export function voicemailNameAt(seconds) {
  const parts = Object.fromEntries(nameFormat.formatToParts(new Date(seconds * 1000)).map((p) => [p.type, p.value]));
  const hour = parts.hour === '00' ? '12' : parts.hour;
  return `${hour}-${parts.minute} ${String(parts.dayPeriod).toUpperCase()}, ${parts.day}-${parts.month}-${parts.year}`;
}

// Tách Caller ID của Asterisk
export function parseCallerId(raw) {
  const text = clip(raw, 200);
  const match = /^"?([^"<]*?)"?\s*<([^>]*)>$/.exec(text);
  let number = match ? match[2].trim() : text;
  let name = match ? match[1].trim() : '';
  if (!PEER_NUMBER_PATTERN.test(number)) number = '';
  if (/^(unknown|anonymous)$/i.test(name) || name === number) name = '';
  return { number: number.slice(0, 32), name: name.slice(0, 100) };
}

// Số nguyên trong khoảng
function intIn(value, min, max) {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

// Thông số hộp thư từ script FreePBX
export function cleanPbxSettings(body) {
  const ringTimes = {};
  const raw = body?.ringTimes;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    Object.entries(raw)
      .slice(0, MAX_RING_ENTRIES)
      .forEach(([extension, seconds]) => {
        const value = intIn(seconds, 1, 600);
        if (MAILBOX_PATTERN.test(extension) && value !== null) ringTimes[extension] = value;
      });
  }
  return {
    greetingMs: intIn(body?.greetingMs, 0, 10 * 60 * 1000),
    offlineGreetingMs: intIn(body?.offlineGreetingMs, 0, 10 * 60 * 1000),
    ringDefault: intIn(body?.ringDefault, 1, 600),
    maxSeconds: intIn(body?.maxSeconds, 1, MAX_DURATION),
    ringTimes,
  };
}

// Đúng chuỗi bí mật của máy FreePBX
function requirePbxToken(req, res, next) {
  if (PBX_TOKEN.length < PBX_TOKEN_MIN_LENGTH) return res.status(503).json({ error: 'pbx_voicemail_not_configured' });
  const header = req.get('Authorization') || '';
  const given = Buffer.from(header.startsWith('Bearer ') ? header.slice(7) : '');
  if (given.length !== PBX_TOKEN.length || !timingSafeEqual(given, PBX_TOKEN)) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  return next();
}

const rawAudio = (limit) => express.raw({ type: (req) => /^audio\//i.test(req.get('Content-Type') || ''), limit });

router.get('/', async (req, res, next) => {
  try {
    const kind = KINDS.includes(req.query.kind) ? req.query.kind : 'recording';
    const [rows] = await pool.query(
      `SELECT ${LIST_COLUMNS} FROM voicemails WHERE account_id = ? AND kind = ? ORDER BY created_at DESC, id DESC`,
      [req.account.id, kind]
    );
    res.json({ data: rows.map(toVoicemail) });
  } catch (e) {
    next(e);
  }
});

router.get('/settings', async (req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT value, updated_at FROM site_info WHERE name = ?', [PBX_SETTINGS_KEY]);
    const data = cleanPbxSettings(parseJson(rows[0]?.value, {}));
    res.json({ data: { ...data, updatedAt: rows[0] ? toIso(rows[0].updated_at) : null } });
  } catch (e) {
    next(e);
  }
});

router.get('/unread', async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      "SELECT COUNT(*) AS count FROM voicemails WHERE account_id = ? AND kind = 'message' AND heard_at IS NULL",
      [req.account.id]
    );
    res.json({ data: { count: Number(rows[0]?.count) || 0 } });
  } catch (e) {
    next(e);
  }
});

router.get('/:id/audio', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const [rows] = await pool.query(
      'SELECT kind, mime_type, data, heard_at FROM voicemails WHERE id = ? AND account_id = ?',
      [id, req.account.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'not_found' });
    if (rows[0].kind === 'message' && rows[0].heard_at === null) {
      await pool.query('UPDATE voicemails SET heard_at = NOW(3) WHERE id = ? AND heard_at IS NULL', [id]);
      notifyChanged(req.account.uid, 'message');
    }
    res.set({
      'Content-Type': rows[0].mime_type,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.send(rows[0].data);
  } catch (e) {
    return next(e);
  }
});

router.post(
  '/',
  limitPerAccount('voicemail-upload', { max: 60, windowMs: 60 * 60 * 1000 }),
  rawAudio(MAX_AUDIO_BYTES),
  async (req, res, next) => {
    try {
      const data = Buffer.isBuffer(req.body) ? req.body : null;
      if (!data?.length) return res.status(400).json({ error: 'invalid_audio' });
      const mime = detectAudioType(data);
      if (!mime) return res.status(400).json({ error: 'invalid_audio' });

      const base = clip(req.query.name, 40);
      if (!NAME_PATTERN.test(base)) return res.status(400).json({ error: 'invalid_name' });
      const duration = Number(req.query.duration);
      if (!Number.isInteger(duration) || duration < 0 || duration > MAX_DURATION) {
        return res.status(400).json({ error: 'invalid_duration' });
      }
      const peerNumber = clip(req.query.peer, 32);
      if (!PEER_NUMBER_PATTERN.test(peerNumber)) return res.status(400).json({ error: 'invalid_peer' });
      const peerName = clip(req.query.peerName, 100);

      const saved = await insertVoicemail({
        accountId: req.account.id,
        kind: 'recording',
        base,
        mime,
        data,
        duration,
        peerNumber,
        peerName,
      });
      if (!saved) return res.status(409).json({ error: 'name_conflict' });
      notifyChanged(req.account.uid, 'recording');
      return res.status(201).json({ data: saved });
    } catch (e) {
      return next(e);
    }
  }
);

router.delete('/:id', async (req, res, next) => {
  try {
    const [result] = await pool.query('DELETE FROM voicemails WHERE id = ? AND account_id = ?', [
      Number(req.params.id),
      req.account.id,
    ]);
    if (!result.affectedRows) return res.status(404).json({ error: 'not_found' });
    notifyChanged(req.account.uid);
    return res.json({ ok: true });
  } catch (e) {
    return next(e);
  }
});

pbxVoicemailRoutes.put('/settings', requirePbxToken, async (req, res, next) => {
  try {
    const settings = cleanPbxSettings(req.body);
    await pool.query(
      `INSERT INTO site_info (name, value, updated_by) VALUES (?, ?, NULL)
       ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = NULL`,
      [PBX_SETTINGS_KEY, JSON.stringify(settings)]
    );
    return res.json({ data: settings });
  } catch (e) {
    return next(e);
  }
});

pbxVoicemailRoutes.post('/', requirePbxToken, rawAudio(MAX_AUDIO_BYTES), async (req, res, next) => {
  try {
    const mailbox = clip(req.query.mailbox, 32);
    if (!MAILBOX_PATTERN.test(mailbox)) return res.status(400).json({ error: 'invalid_mailbox' });
    const msgId = clip(req.query.msgId, 64);
    if (!PBX_MSG_ID_PATTERN.test(msgId)) return res.status(400).json({ error: 'invalid_msg_id' });
    const data = Buffer.isBuffer(req.body) ? req.body : null;
    const mime = data?.length ? detectAudioType(data) : null;
    if (!mime) return res.status(400).json({ error: 'invalid_audio' });

    const now = Math.floor(Date.now() / 1000);
    const origtime = Number(req.query.origtime);
    const createdAt =
      Number.isInteger(origtime) && origtime > 0 && origtime <= now + 300 ? Math.min(origtime, now) : now;
    const duration = Math.min(MAX_DURATION, Math.max(0, Math.trunc(Number(req.query.duration)) || 0));
    const caller = parseCallerId(req.query.callerid);
    const sourceId = `pbx:${msgId}`;

    const [existing] = await pool.query('SELECT id FROM voicemails WHERE source_id = ?', [sourceId]);
    if (existing[0]) return res.json({ data: { id: existing[0].id, duplicate: true } });

    const account = await findAccountByNumber(mailbox);
    if (!account) return res.status(404).json({ error: 'no_account' });

    let saved;
    try {
      saved = await insertVoicemail({
        accountId: account.id,
        kind: 'message',
        base: voicemailNameAt(createdAt),
        mime,
        data,
        duration,
        peerNumber: caller.number,
        peerName: caller.name,
        sourceId,
        createdAt,
      });
    } catch (e) {
      if (e?.code === 'ER_DUP_ENTRY') return res.json({ data: { duplicate: true } });
      throw e;
    }
    if (!saved) return res.status(409).json({ error: 'name_conflict' });
    notifyChanged(account.uid, 'message');
    return res.status(201).json({ data: { id: saved.id, name: saved.name } });
  } catch (e) {
    return next(e);
  }
});

export default router;
