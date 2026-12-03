import { pool } from '../config/db.js';

const RETENTION_DAYS = 180;
const PURGE_MS = 24 * 60 * 60 * 1000;
const MAX_DETAIL = 2000;

// Ghi nhật ký
export function audit(req, action, { account = req.account, target = null, detail = null } = {}) {
  const row = [
    new Date(),
    account?.id ?? null,
    String(account?.username ?? '').slice(0, 32) || null,
    String(req.ip || '').slice(0, 64),
    String(action).slice(0, 40),
    target === null || target === undefined ? null : String(target).slice(0, 100),
    detail === null ? null : JSON.stringify(detail).slice(0, MAX_DETAIL),
  ];
  pool
    .query(
      'INSERT INTO audit_log (created_at, account_id, username, ip, action, target, detail) VALUES (?, ?, ?, ?, ?, ?, ?)',
      row
    )
    .catch((e) => console.error('Không ghi được nhật ký kiểm tra:', e.message));
}

export function startAuditPurge() {
  const run = () =>
    pool
      .query('DELETE FROM audit_log WHERE created_at < NOW() - INTERVAL ? DAY', [RETENTION_DAYS])
      .catch((e) => console.error('Không dọn được nhật ký kiểm tra:', e.message));
  run();
  setInterval(run, PURGE_MS).unref();
}
