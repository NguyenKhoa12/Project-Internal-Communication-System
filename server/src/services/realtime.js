import { WebSocketServer } from 'ws';
import { authenticate } from '../middleware/auth.js';

const PATH = '/api/ws';
const AUTH_TIMEOUT_MS = 10 * 1000;
const HEARTBEAT_MS = 30 * 1000;
const MAX_PAYLOAD = 8 * 1024;
const CLOSE_UNAUTHORIZED = 4401;
const CLOSE_SERVER_ERROR = 1011;

const sockets = new Map();

function unregister(ws) {
  const set = sockets.get(ws.uid);
  if (!set) return;
  set.delete(ws);
  if (!set.size) sockets.delete(ws.uid);
}

function register(ws, uid) {
  if (ws.uid === uid) return;
  unregister(ws);
  ws.uid = uid;
  sockets.set(uid, (sockets.get(uid) || new Set()).add(ws));
}

// Xác thực kết nối bằng token đã gửi
async function authorize(ws) {
  const session = await authenticate(ws.token);
  if (!session || session.account.must_change_password) return false;
  if (ws.readyState !== ws.OPEN) return true;
  ws.permissions = session.permissions;
  ws.role = session.account.role_id;
  register(ws, session.account.uid);
  return true;
}

function send(ws, payload) {
  if (ws.readyState === ws.OPEN) ws.send(payload);
}

// Kiểm tra kết nối khớp bộ lọc
function matchesFilter(ws, permission, role) {
  return (!permission || Boolean(ws.permissions?.includes(permission))) && (!role || ws.role === role);
}

// Có tài khoản nào đang mở web với quyền / vai trò này không
export function hasOnlineWith({ permission = null, role = null } = {}, exclude = null) {
  for (const [uid, set] of sockets) {
    if (uid === exclude) continue;
    for (const ws of set) {
      if (ws.readyState === ws.OPEN && matchesFilter(ws, permission, role)) return true;
    }
  }
  return false;
}

// Tài khoản còn kết nối realtime đang mở
export function hasOpenSocket(uid) {
  return [...(sockets.get(uid) || [])].some((ws) => ws.readyState === ws.OPEN);
}

// Đẩy sự kiện tới người dùng
export function push(event, { to = null, permission = null, role = null } = {}) {
  const payload = JSON.stringify(event);
  const groups = to ? [...new Set(to)].map((u) => sockets.get(u)) : [...sockets.values()];
  groups.forEach((set) => {
    set?.forEach((ws) => {
      if (matchesFilter(ws, permission, role)) send(ws, payload);
    });
  });
}

async function onMessage(ws, raw) {
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch {
    return;
  }
  if (msg?.type === 'ping') {
    send(ws, JSON.stringify({ type: 'pong' }));
    return;
  }
  if (msg?.type !== 'auth' || ws.token !== undefined) return;
  ws.token = String(msg.token || '');
  try {
    if (!(await authorize(ws))) {
      ws.close(CLOSE_UNAUTHORIZED);
      return;
    }
  } catch {
    ws.close(CLOSE_SERVER_ERROR);
    return;
  }
  send(ws, JSON.stringify({ type: 'ready' }));
}

// Loại kết nối đã chết, kiểm tra lại token và quyền
async function checkSocket(ws) {
  try {
    if (!ws.isAlive) {
      ws.terminate();
      return;
    }
    ws.isAlive = false;
    ws.ping();
    if (ws.uid && !(await authorize(ws))) ws.close(CLOSE_UNAUTHORIZED);
  } catch {}
}

export function attachRealtime(server, allowedOrigins) {
  const wss = new WebSocketServer({
    server,
    path: PATH,
    maxPayload: MAX_PAYLOAD,
    // Kiểm tra nguồn kết nối
    verifyClient: ({ origin }) => !origin || allowedOrigins.includes(origin),
  });

  wss.on('connection', (ws) => {
    ws.isAlive = true;
    const authTimer = setTimeout(() => ws.uid || ws.close(CLOSE_UNAUTHORIZED), AUTH_TIMEOUT_MS);
    ws.on('pong', () => {
      ws.isAlive = true;
    });
    ws.on('error', () => {});
    ws.on('message', (raw) => onMessage(ws, raw).catch(() => {}));
    ws.on('close', () => {
      clearTimeout(authTimer);
      unregister(ws);
    });
  });

  const heartbeat = setInterval(() => wss.clients.forEach(checkSocket), HEARTBEAT_MS);
  wss.on('close', () => clearInterval(heartbeat));
  return wss;
}
