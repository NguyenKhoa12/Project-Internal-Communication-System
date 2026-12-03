import { pool } from '../config/db.js';

// Cắt chuỗi về độ dài tối đa
export function clip(value, max) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).trim().slice(0, max);
}

// Mã bản ghi trên đường dẫn
export function parseId(value) {
  const text = String(value ?? '');
  return /^[1-9]\d{0,14}$/.test(text) ? Number(text) : null;
}

// Kiểm tra tham số id
export function idParam(req, res, next, value) {
  if (parseId(value) === null) return res.status(404).json({ error: 'not_found' });
  return next();
}

export function parseJson(text, fallback) {
  if (text == null) return fallback;
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

// Chuỗi thời gian -> Date
export function toDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function toIso(value) {
  return value instanceof Date ? value.toISOString() : value;
}

// Mã bản ghi cũ -> client_id
export function toClientId(value) {
  if (value === undefined || value === null || value === '') return null;
  return String(value).slice(0, 64);
}

// Phòng ban của nhân viên gắn với tài khoản
export async function getAccountDepartment(account) {
  if (!account.staff_id) return null;
  const [rows] = await pool.query('SELECT department FROM staff WHERE id = ?', [account.staff_id]);
  return rows[0]?.department || null;
}

// Họ tên của nhân viên gắn với tài khoản
export async function getAccountName(account) {
  if (!account.staff_id) return account.username;
  const [rows] = await pool.query('SELECT name FROM staff WHERE id = ?', [account.staff_id]);
  return rows[0]?.name || account.username;
}
