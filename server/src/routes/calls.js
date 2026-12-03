import { Router } from 'express';
import { pool } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { clip, parseJson } from '../utils/helpers.js';
import { limitPerAccount } from '../middleware/rateLimit.js';
import { fetchCdrs, freepbxEnabled, sendFreepbxError } from '../services/freepbx.js';

const router = Router();
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^\d{2}:\d{2}:\d{2}$/;
const DEPARTMENT_PATTERN = /^[a-zA-Z0-9_-]{1,32}$/;
const MAX_FAILED = 200;
const CDR_SCAN = 5000;
const CDR_DEFAULT_LIMIT = 100;
const CDR_MAX_LIMIT = 1000;
const CDR_TYPES = { ANSWERED: 'Đã trả lời', 'NO ANSWER': 'Nhỡ' };
const CDR_TYPE_FILTERS = { answered: 'Đã trả lời', missed: 'Nhỡ', failed: 'Thất bại' };

router.use(requireAuth);

// Dòng INSERT vào failed_calls
export function failedCallRow(c, { clientId = null, time = new Date(), accountId = null } = {}) {
  const callee = clip(c.callee, 40);
  const validDate = typeof c.date === 'string' && DATE_PATTERN.test(c.date);
  const validTime = typeof c.time === 'string' && TIME_PATTERN.test(c.time);
  if (!callee || !validDate || !validTime) return null;
  return [clientId, accountId, clip(c.caller, 32), callee, clip(c.reason, 255), c.date, c.time, time];
}

export const INSERT_FAILED_CALLS =
  'INSERT IGNORE INTO failed_calls (client_id, account_id, caller, callee, reason, call_date, call_time, created_at) VALUES ?';

// Số máy nhánh người dùng tự nhập trong Cài đặt
async function trustedPrefExtension(account) {
  const [prefs] = await pool.query("SELECT value FROM user_prefs WHERE account_id = ? AND pref_key = 'sip'", [
    account.id,
  ]);
  const ext = parseJson(prefs[0]?.value, null)?.sipExtension;
  if (typeof ext !== 'string' || !ext) return null;
  const [owners] = await pool.query(
    `SELECT 1 FROM accounts WHERE sip_extension = ? AND id <> ?
     UNION ALL SELECT 1 FROM staff WHERE extension = ? AND id <> ? LIMIT 1`,
    [ext, account.id, ext, account.staff_id ?? 0]
  );
  return owners.length ? null : ext;
}

// Các số máy gọi đi được ghi cho tài khoản
async function callerIds(account) {
  const [staff] = await pool.query('SELECT extension FROM staff WHERE id = ?', [account.staff_id ?? 0]);
  const fixed = account.sip_extension || null;
  const fromPrefs = fixed ? null : await trustedPrefExtension(account);
  return [account.uid, staff[0]?.extension, fixed, fromPrefs].filter((id) => typeof id === 'string' && id);
}

// Bản ghi cuộc gọi thất bại
function toFailedCall(row) {
  return {
    id: `failed-${row.id}`,
    caller: row.caller,
    callee: row.callee,
    date: row.call_date,
    time: row.call_time,
    duration: '00:00:00',
    type: 'Thất bại',
    reason: row.reason,
    local: true,
  };
}

router.get('/failed', async (req, res, next) => {
  try {
    const all = req.permissions.includes('calls.view_all');
    if (!all && !req.permissions.includes('calls.view_own')) return res.json({ data: [] });
    const [rows] = await pool.query(
      `SELECT * FROM failed_calls ${all ? '' : 'WHERE account_id = ?'} ORDER BY created_at DESC, id DESC LIMIT ?`,
      all ? [MAX_FAILED] : [req.account.id, MAX_FAILED]
    );
    res.json({ data: rows.map(toFailedCall) });
  } catch (e) {
    next(e);
  }
});

// Số giây ra "hh:mm:ss"
function toHms(seconds) {
  const s = Math.max(0, Math.trunc(Number(seconds)) || 0);
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':');
}

// Máy nhánh nghe máy trong cuộc gọi qua hàng đợi
function queueAnswerer(row) {
  if (String(row.lastapp || '').toLowerCase() !== 'queue') return '';
  return /^PJSIP\/(\d+)-/.exec(String(row.dstchannel || ''))?.[1] || '';
}

// Chuyển dòng CDR thành cuộc gọi
export function toCdrCall(row) {
  const [date = '', time = ''] = String(row.calldate || '').split(' ');
  const answerer = queueAnswerer(row);
  return {
    id: `cdr-${row.uniqueid}-${row.sequence}`,
    caller: String(row.src || row.cnum || ''),
    callee: answerer || String(row.dst || ''),
    ...(answerer && { via: String(row.dst || '') }),
    date,
    time,
    duration: toHms(row.billsec),
    type: CDR_TYPES[row.disposition] || 'Thất bại',
  };
}

// Bỏ dấu, chữ thường để tìm kiếm
function foldText(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd');
}

// Họ tên, khoa ứng với từng số máy
async function numberDirectory() {
  const [people] = await pool.query(
    `SELECT s.name, s.extension, s.department, d.name AS department_name, COALESCE(a.uid, a.username) AS uid, a.sip_extension
     FROM staff s LEFT JOIN accounts a ON a.staff_id = s.id LEFT JOIN departments d ON d.id = s.department`
  );
  const [departments] = await pool.query('SELECT id, name, code FROM departments WHERE code IS NOT NULL');
  const directory = new Map();
  const add = (number, entry) => {
    if (number && !directory.has(String(number))) directory.set(String(number), entry);
  };
  people.forEach((p) => {
    const entry = { name: p.name || '', department: p.department, departmentName: p.department_name || '' };
    [p.sip_extension, p.extension, p.uid].forEach((number) => add(number, entry));
  });
  departments.forEach((d) => add(d.code, { name: '', department: d.id, departmentName: d.name }));
  return directory;
}

router.get('/cdr', async (req, res, next) => {
  const all = req.permissions.includes('calls.view_all');
  if (!all && !req.permissions.includes('calls.view_own')) return res.json({ data: [] });
  if (!freepbxEnabled) return res.status(503).json({ error: 'freepbx_not_configured' });

  const from = DATE_PATTERN.test(String(req.query.from)) ? req.query.from : '';
  const to = DATE_PATTERN.test(String(req.query.to)) ? req.query.to : '';
  const words = foldText(clip(req.query.search, 40)).split(/\s+/).filter(Boolean);
  const type = CDR_TYPE_FILTERS[req.query.type] || null;
  const department = DEPARTMENT_PATTERN.test(String(req.query.department ?? '')) ? String(req.query.department) : '';
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || CDR_DEFAULT_LIMIT, 1), CDR_MAX_LIMIT);

  try {
    const mine = all ? null : new Set(await callerIds(req.account));
    const directory = words.length || department ? await numberDirectory() : null;
    const filterAfter = Boolean(mine || type || department || words.length || from || to);
    const first = filterAfter ? CDR_SCAN : limit;
    const rows = await fetchCdrs(first, { from, to });

    // Chữ để tìm của một số máy
    const searchText = (number) => {
      const info = directory?.get(number);
      return info ? `${number} ${info.name} ${info.departmentName}` : number;
    };
    const inDepartment = (number) => directory?.get(number)?.department === department;
    const matches = rows.map(toCdrCall).filter((c) => {
      if ((from && c.date < from) || (to && c.date > to)) return false;
      if (mine && !mine.has(c.caller) && !mine.has(c.callee)) return false;
      if (type && c.type !== type) return false;
      if (department && !inDepartment(c.caller) && !inDepartment(c.callee)) return false;
      if (!words.length) return true;
      const haystack = foldText(`${searchText(c.caller)} ${searchText(c.callee)}`);
      return words.every((word) => haystack.includes(word));
    });
    const data = matches.slice(0, limit);
    const truncated = rows.length >= first && data.length < limit;
    return res.json({ data, truncated });
  } catch (e) {
    if (e.type === 'freepbx_error') return sendFreepbxError(res, e);
    return next(e);
  }
});

router.post(
  '/failed',
  limitPerAccount('failed-call', { max: 300, windowMs: 60 * 60 * 1000 }),
  async (req, res, next) => {
    try {
      const body = req.body || {};
      const caller = (await callerIds(req.account)).includes(body.caller) ? body.caller : req.account.uid;
      const row = failedCallRow({ ...body, caller }, { accountId: req.account.id });
      if (!row) return res.status(400).json({ error: 'invalid_call' });
      const [result] = await pool.query(INSERT_FAILED_CALLS, [[row]]);
      const [rows] = await pool.query('SELECT * FROM failed_calls WHERE id = ?', [result.insertId]);
      return res.status(201).json({ data: toFailedCall(rows[0]) });
    } catch (e) {
      return next(e);
    }
  }
);

export default router;
