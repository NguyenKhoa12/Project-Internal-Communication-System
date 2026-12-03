import { api, getSocketUrl, getToken, isPasswordChangeRequired } from './client';
import { notifyChange } from '@/utils/storage';

export const REALTIME_STATUS_EVENT = 'realtime-status';

const RECONNECT_MIN_MS = 1000;
const RECONNECT_MAX_MS = 30 * 1000;
const PING_INTERVAL_MS = 25 * 1000;
const PONG_TIMEOUT_MS = 10 * 1000;
const CLOSE_UNAUTHORIZED = 4401;

const handlers = new Map();
let socket = null;
let socketToken = '';
let live = false;
let attempts = 0;
let reconnectTimer = null;
let pingTimer = null;
let pongTimer = null;

// Đã kết nối và xác thực xong
export function isRealtimeLive() {
  return live;
}

// Đăng ký nhận một loại sự kiện
export function onRealtime(type, handler) {
  handlers.set(type, [...(handlers.get(type) || []), handler]);
}

function emit(event) {
  (handlers.get(event.type) || []).forEach((handler) => {
    try {
      handler(event);
    } catch {}
  });
}

function setLive(next) {
  if (live === next) return;
  live = next;
  notifyChange(REALTIME_STATUS_EVENT);
}

function stopTimers() {
  clearTimeout(reconnectTimer);
  clearInterval(pingTimer);
  clearTimeout(pongTimer);
  reconnectTimer = null;
  pingTimer = null;
  pongTimer = null;
}

// Hẹn giờ nối lại
function scheduleReconnect() {
  const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_MIN_MS * 2 ** attempts) * (0.5 + Math.random() / 2);
  attempts += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    open();
  }, delay);
}

function onClosed(ws, code) {
  if (ws !== socket) return;
  socket = null;
  stopTimers();
  setLive(false);
  if (code === CLOSE_UNAUTHORIZED) api('/auth/me').catch(() => {});
  scheduleReconnect();
}

// Phát hiện kết nối treo
function ping(ws) {
  ws.send(JSON.stringify({ type: 'ping' }));
  clearTimeout(pongTimer);
  pongTimer = setTimeout(() => {
    ws.close();
    onClosed(ws);
  }, PONG_TIMEOUT_MS);
}

// Token còn dùng được để kết nối
function usableToken() {
  return isPasswordChangeRequired() ? '' : getToken();
}

function open() {
  const token = usableToken();
  if (!token) return;
  let ws;
  try {
    ws = new WebSocket(getSocketUrl());
  } catch {
    return;
  }
  socket = ws;
  socketToken = token;
  ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token }));
  ws.onmessage = (e) => {
    if (ws !== socket) return;
    let event;
    try {
      event = JSON.parse(e.data);
    } catch {
      return;
    }
    if (event?.type === 'pong') {
      clearTimeout(pongTimer);
      return;
    }
    if (event?.type === 'ready') {
      attempts = 0;
      setLive(true);
      pingTimer = setInterval(() => ping(ws), PING_INTERVAL_MS);
    }
    if (event?.type) emit(event);
  };
  ws.onclose = (e) => onClosed(ws, e.code);
}

function close() {
  const ws = socket;
  socket = null;
  socketToken = '';
  attempts = 0;
  stopTimers();
  setLive(false);
  if (ws) ws.close();
}

// Mở / đóng kết nối theo phiên đăng nhập hiện tại
export function syncRealtime() {
  const token = usableToken();
  if (token === socketToken && (socket || reconnectTimer)) return;
  close();
  if (token) open();
}

// Kiểm tra lại kết nối
export function wakeRealtime() {
  if (socket) {
    if (live) ping(socket);
    return;
  }
  if (!reconnectTimer) return;
  stopTimers();
  attempts = 0;
  open();
}
