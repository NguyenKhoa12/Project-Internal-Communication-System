import 'dotenv/config';
import jwt from 'jsonwebtoken';

const APP_ID = (process.env.JITSI_APP_ID || '').trim();
const APP_SECRET = process.env.JITSI_APP_SECRET || '';
const DOMAIN =
  (process.env.JITSI_DOMAIN || '')
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '') || '*';
const MIN_SECRET_LENGTH = 32;

export const jitsiAuthEnabled = Boolean(APP_ID && APP_SECRET.length >= MIN_SECRET_LENGTH);
if (APP_ID && !jitsiAuthEnabled) {
  console.error(`JITSI_APP_SECRET phải dài ít nhất ${MIN_SECRET_LENGTH} ký tự: chưa bật ký token Jitsi`);
}

// Ký token vào phòng họp
export function signJitsiToken({ room, user, moderator = false, expiresAt }) {
  if (!jitsiAuthEnabled) return null;
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign(
    {
      aud: 'jitsi',
      iss: APP_ID,
      sub: DOMAIN,
      room: String(room).toLowerCase(),
      nbf: now - 10,
      exp: Math.floor(new Date(expiresAt).getTime() / 1000),
      moderator: Boolean(moderator),
      context: {
        user: { id: String(user.id), name: String(user.name), moderator: moderator ? 'true' : 'false' },
      },
    },
    APP_SECRET,
    { algorithm: 'HS256', noTimestamp: false }
  );
}
