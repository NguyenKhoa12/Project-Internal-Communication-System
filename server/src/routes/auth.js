import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { pool } from '../config/db.js';
import {
  clearPresence,
  reissueToken,
  requireAuthAllowMustChange,
  signToken,
  toSessionUser,
  touchPresence,
} from '../middleware/auth.js';
import { getEffectivePermissions } from '../services/permissions.js';
import { BCRYPT_ROUNDS, hashPassword, needsRehash, passwordError } from '../services/passwords.js';
import {
  changePasswordWait,
  loginWait,
  recordChangePasswordFailure,
  recordLoginFailure,
  recordLoginSuccess,
} from '../services/loginThrottle.js';
import { audit } from '../services/audit.js';
import { newSessionId, SESSION_ALIVE_SECONDS, sessionInUse } from '../services/sessions.js';
import { accountUid } from '../services/accountUid.js';
import { hasOpenSocket, push } from '../services/realtime.js';

const router = Router();
const DUMMY_HASH = bcrypt.hashSync('dummy-password', BCRYPT_ROUNDS);

const tooManyAttempts = (res, seconds) => {
  res.set('Retry-After', String(seconds));
  return res.status(429).json({ error: 'too_many_attempts', retryAfter: seconds });
};

router.post('/login', async (req, res, next) => {
  try {
    const rawUsername = req.body?.username;
    const password = req.body?.password;
    const remember = req.body?.remember === true;
    if (typeof rawUsername !== 'string' || typeof password !== 'string')
      return res.status(400).json({ error: 'empty' });
    const username = rawUsername.trim();
    if (!username || !password) return res.status(400).json({ error: 'empty' });

    const ip = req.ip;
    const wait = loginWait(ip, username);
    if (wait) return tooManyAttempts(res, wait);

    const [rows] = await pool.query('SELECT * FROM accounts WHERE username = ?', [username]);
    const account = rows[0];
    const ok = await bcrypt.compare(password, account?.password_hash || DUMMY_HASH);
    if (!account || !ok || account.status !== 'active') {
      recordLoginFailure(ip, username);
      audit(req, 'login_failed', { target: username, account: account || null });
      return res.status(401).json({ error: 'invalid' });
    }
    if (await sessionInUse(account, hasOpenSocket(accountUid(account)))) {
      audit(req, 'login_in_use', { account });
      return res.status(409).json({ error: 'already_signed_in', retryAfter: SESSION_ALIVE_SECONDS });
    }
    recordLoginSuccess(ip, username);

    if (needsRehash(account.password_hash)) {
      await pool.query('UPDATE accounts SET password_hash = ? WHERE id = ?', [
        await hashPassword(password),
        account.id,
      ]);
    }
    const sid = newSessionId();
    await pool.query(
      'UPDATE accounts SET last_login = NOW(), failed_logins = 0, login_locked_until = NULL, session_id = ? WHERE id = ?',
      [sid, account.id]
    );
    push({ type: 'session:replaced' }, { to: [accountUid(account)] });
    await touchPresence(account.id, true).catch(() => {});
    audit(req, 'login', { account });
    const permissions = await getEffectivePermissions(account);
    return res.json({ token: signToken(account, remember, sid), user: toSessionUser(account, permissions) });
  } catch (e) {
    return next(e);
  }
});

router.get('/me', requireAuthAllowMustChange, (req, res) => {
  res.json({ user: toSessionUser(req.account, req.permissions) });
});

router.post('/logout', requireAuthAllowMustChange, async (req, res, next) => {
  try {
    await pool.query('UPDATE accounts SET token_version = token_version + 1, session_id = NULL WHERE id = ?', [
      req.account.id,
    ]);
    await clearPresence(req.account.id);
    audit(req, 'logout');
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

router.post('/change-password', requireAuthAllowMustChange, async (req, res, next) => {
  try {
    const current = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = req.body?.newPassword;
    const weak = passwordError(newPassword, req.account.username);
    if (weak) return res.status(400).json({ error: weak });
    const wait = changePasswordWait(req.account.username);
    if (wait) return tooManyAttempts(res, wait);
    if (!(await bcrypt.compare(current, req.account.password_hash))) {
      recordChangePasswordFailure(req.account.username);
      return res.status(400).json({ error: 'wrong_password' });
    }
    if (newPassword === current) return res.status(400).json({ error: 'same_password' });
    const hash = await hashPassword(newPassword);
    await pool.query(
      'UPDATE accounts SET password_hash = ?, must_change_password = 0, token_version = token_version + 1 WHERE id = ?',
      [hash, req.account.id]
    );
    const [rows] = await pool.query('SELECT id, token_version FROM accounts WHERE id = ?', [req.account.id]);
    audit(req, 'password_changed');
    return res.json({ ok: true, token: reissueToken(rows[0], req.tokenExpiresAt, req.sessionId) });
  } catch (e) {
    return next(e);
  }
});

export default router;
