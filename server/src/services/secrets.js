import crypto from 'node:crypto';
import { pool } from '../config/db.js';
import { parseJson } from '../utils/helpers.js';

const PREFIX = 'enc:v1:';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MIN_KEY_LENGTH = 32;

let key = null;

// Đọc khóa mã hóa
export function loadSecretKey() {
  const raw = process.env.SIP_SECRET_KEY || '';
  if (raw.length < MIN_KEY_LENGTH) {
    throw new Error(
      `Thiếu SIP_SECRET_KEY trong file .env (tối thiểu ${MIN_KEY_LENGTH} ký tự, tạo bằng: openssl rand -hex 32). ` +
        'Khóa này mã hóa SIP secret trong database; mất khóa thì chạy lại npm run sync-freepbx-secrets.'
    );
  }
  key = crypto.createHash('sha256').update(raw).digest();
  return key;
}

const getKey = () => key || loadSecretKey();

export function isEncrypted(value) {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

export function encryptSecret(plain) {
  if (typeof plain !== 'string' || !plain || isEncrypted(plain)) return plain;
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

// Giải mã
export function decryptSecret(value) {
  if (!isEncrypted(value)) return value;
  const buf = Buffer.from(value.slice(PREFIX.length), 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), buf.subarray(0, IV_BYTES));
  decipher.setAuthTag(buf.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
  return Buffer.concat([decipher.update(buf.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString('utf8');
}

// Mã hóa cài đặt SIP
export function encryptSipPref(value) {
  if (!value || typeof value !== 'object' || typeof value.secret !== 'string') return value;
  return { ...value, secret: encryptSecret(value.secret) };
}

// Giải mã cài đặt SIP
export function decryptSipPref(value) {
  if (!value || typeof value !== 'object' || typeof value.secret !== 'string') return value;
  try {
    return { ...value, secret: decryptSecret(value.secret) };
  } catch {
    console.error('Không giải mã được SIP secret (SIP_SECRET_KEY đã đổi?): chạy npm run sync-freepbx-secrets');
    return { ...value, secret: '' };
  }
}

// Mã hóa các secret đang lưu
export async function encryptStoredSecrets(db = pool) {
  const [departments] = await db.query('SELECT id, sip_secret FROM departments WHERE sip_secret IS NOT NULL');
  const [prefs] = await db.query("SELECT account_id, value FROM user_prefs WHERE pref_key = 'sip'");
  const sample = [...departments.map((d) => d.sip_secret), ...prefs.map((p) => parseJson(p.value, null)?.secret)].find(
    isEncrypted
  );
  if (sample) {
    try {
      decryptSecret(sample);
    } catch {
      throw new Error('SIP_SECRET_KEY không khớp với SIP secret đã mã hóa trong database (khóa đã bị đổi?)');
    }
  }

  let count = 0;
  for (const d of departments) {
    if (isEncrypted(d.sip_secret) || !d.sip_secret) continue;
    await db.query('UPDATE departments SET sip_secret = ? WHERE id = ?', [encryptSecret(d.sip_secret), d.id]);
    count += 1;
  }
  for (const p of prefs) {
    const value = parseJson(p.value, null);
    if (!value || typeof value.secret !== 'string' || !value.secret || isEncrypted(value.secret)) continue;
    await db.query("UPDATE user_prefs SET value = ? WHERE account_id = ? AND pref_key = 'sip'", [
      JSON.stringify(encryptSipPref(value)),
      p.account_id,
    ]);
    count += 1;
  }
  return count;
}
