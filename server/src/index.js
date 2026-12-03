import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import express from 'express';
import cors from 'cors';
import { pool } from './config/db.js';
import { attachRealtime } from './services/realtime.js';
import authRoutes from './routes/auth.js';
import accountRoutes from './routes/accounts.js';
import roleRoutes from './routes/roles.js';
import staffRoutes from './routes/staff.js';
import departmentRoutes from './routes/departments.js';
import chatRoutes from './routes/chat.js';
import supportRoutes from './routes/support.js';
import supportRequestRoutes from './routes/supportRequests.js';
import { startGroupPurge } from './routes/chatGroups.js';
import notificationRoutes from './routes/notifications.js';
import conferenceRoutes, { startStaleRoomClose } from './routes/conferences.js';
import conferenceGuestRoutes from './routes/conferenceGuest.js';
import scheduleRoutes from './routes/schedule.js';
import assignmentRoutes from './routes/assignments.js';
import callRoutes from './routes/calls.js';
import prefRoutes from './routes/prefs.js';
import presenceRoutes from './routes/presence.js';
import legacyRoutes from './routes/legacy.js';
import { photoRoutes, siteRoutes } from './routes/media.js';
import siteInfoRoutes from './routes/site.js';
import voicemailRoutes, { pbxVoicemailRoutes } from './routes/voicemails.js';
import auditRoutes from './routes/audit.js';
import { startAuditPurge } from './services/audit.js';
import { encryptStoredSecrets, loadSecretKey } from './services/secrets.js';
import { ensureRoles } from './services/permissions.js';
import { ensureAccountUids } from './services/accountUid.js';
import { ensureSessionColumn } from './services/sessions.js';
import { ensureDepartmentNames } from './services/departments.js';
import { startChatFileSweep } from './services/chatFiles.js';

const PORT = Number(process.env.PORT) || 4444;

try {
  loadSecretKey();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const legacyImportEnabled = process.env.ENABLE_LEGACY_IMPORT === '1';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback');

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=15552000');
  next();
});
app.use(cors({ origin: allowedOrigins.length ? allowedOrigins : false }));
app.use('/api/notifications', express.json({ limit: '30mb' }));
app.use(['/api/photos', '/api/site'], express.json({ limit: '3mb' }));
if (legacyImportEnabled) app.use('/api/legacy', express.json({ limit: '10mb' }));
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/accounts', accountRoutes);
app.use('/api/roles', roleRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/departments', departmentRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/support-requests', supportRequestRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/conferences', conferenceRoutes);
app.use('/api/guest', conferenceGuestRoutes);
app.use('/api/schedule', scheduleRoutes);
app.use('/api/assignments', assignmentRoutes);
app.use('/api/calls', callRoutes);
app.use('/api/prefs', prefRoutes);
app.use('/api/presence', presenceRoutes);
if (legacyImportEnabled) app.use('/api/legacy', legacyRoutes);
app.use('/api/photos', photoRoutes);
app.use('/api/site', siteRoutes);
app.use('/api/site', siteInfoRoutes);
app.use('/api/voicemails', voicemailRoutes);
app.use('/api/pbx/voicemails', pbxVoicemailRoutes);
app.use('/api/audit', auditRoutes);

app.use((req, res) => res.status(404).json({ error: 'not_found' }));

app.use((err, req, res, next) => {
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: err.type || 'bad_request' });
  }
  console.error(err.stack || String(err));
  res.status(500).json({ error: 'server_error' });
});

const { SSL_CERT, SSL_KEY } = process.env;
const server =
  SSL_CERT && SSL_KEY
    ? https.createServer({ cert: fs.readFileSync(SSL_CERT), key: fs.readFileSync(SSL_KEY) }, app)
    : http.createServer(app);

attachRealtime(server, allowedOrigins);

server.listen(PORT, () => {
  console.log(`API phân quyền chạy tại ${SSL_CERT ? 'https' : 'http'}://0.0.0.0:${PORT}/api`);
  console.log(`Kênh WebSocket chạy tại ${SSL_CERT ? 'wss' : 'ws'}://0.0.0.0:${PORT}/api/ws`);
  startGroupPurge();
  startStaleRoomClose();
  startAuditPurge();
  startChatFileSweep();
  ensureRoles().then(
    (added) => added.length && console.log(`Đã thêm vai trò: ${added.join(', ')}`),
    (e) => console.error('Không thêm được vai trò mới:', e.message)
  );
  ensureSessionColumn().catch((e) =>
    console.error('Không thêm được cột phiên đăng nhập (accounts.session_id):', e.message)
  );
  ensureDepartmentNames().then(
    (count) => count && console.log(`Đã đổi tên ${count} phòng ban có sẵn theo tên mới`),
    (e) => console.error('Không đổi được tên phòng ban có sẵn:', e.message)
  );
  ensureAccountUids().then(
    (count) => count && console.log(`Đã gán mã định danh (tên đăng nhập hiện tại) cho ${count} tài khoản cũ`),
    (e) => console.error('Không thêm được mã định danh tài khoản (accounts.uid):', e.message)
  );
  encryptStoredSecrets().then(
    (count) => count && console.log(`Đã mã hóa ${count} SIP secret còn lưu dạng rõ`),
    (e) => {
      console.error('Không mã hóa được SIP secret:', e.message);
      if (/SIP_SECRET_KEY/.test(e.message)) process.exit(1);
    }
  );
});
