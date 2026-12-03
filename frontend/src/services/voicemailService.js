import {
  api,
  ApiError,
  apiUrl,
  AUTH_EXPIRED_EVENT,
  getToken,
  isPasswordChangeRequired,
  PASSWORD_CHANGE_REQUIRED_EVENT,
  setPasswordChangeRequired,
} from '@/api/client';
import { onRealtime } from '@/api/realtime';
import { createStore } from '@/utils/storage';

export const VOICEMAIL_KINDS = { INBOX: 'message', RECORDINGS: 'recording' };

export const MAX_VOICEMAIL_BYTES = 12 * 1024 * 1024;
export const MAX_VOICEMAIL_SECONDS = 60 * 60;
export const VOICEMAIL_UPDATED_EVENT = 'voicemail-updated';
export const VOICEMAIL_UNREAD_EVENT = 'voicemail-unread-updated';
const PEER_NUMBER = /^[0-9*#+]{1,32}$/;
const FILE_EXTENSIONS = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/wav': 'wav' };

const pad2 = (n) => String(n).padStart(2, '0');

const notifyUpdated = () => window.dispatchEvent(new CustomEvent(VOICEMAIL_UPDATED_EVENT));

const unreadStore = createStore(VOICEMAIL_UNREAD_EVENT, 0);
let unreadRequest = 0;

export function getUnreadVoicemails() {
  return unreadStore.get();
}

// Đã tải số chưa nghe từ server lần nào chưa
export function isUnreadVoicemailsLoaded() {
  return unreadStore.isLoaded();
}

export async function refreshUnreadVoicemails() {
  const request = ++unreadRequest;
  const { data } = await api('/voicemails/unread');
  if (request === unreadRequest) unreadStore.sync(Math.max(0, Number(data?.count) || 0));
}

onRealtime('voicemail:changed', () => {
  notifyUpdated();
  refreshUnreadVoicemails().catch(() => {});
});
onRealtime('ready', () => refreshUnreadVoicemails().catch(() => {}));

// Tên file theo giờ máy người dùng lúc tạo file
export function formatVoicemailName(date = new Date()) {
  const hours = date.getHours();
  const hour12 = hours % 12 || 12;
  const period = hours < 12 ? 'AM' : 'PM';
  return `${pad2(hour12)}-${pad2(date.getMinutes())} ${period}, ${pad2(date.getDate())}-${pad2(date.getMonth() + 1)}-${date.getFullYear()}`;
}

// Tên file khi tải về
export function voicemailFileName(voicemail) {
  return `${voicemail.name}.${FILE_EXTENSIONS[voicemail.mimeType] || 'webm'}`;
}

// Gửi request không phải JSON
async function rawRequest(path, { method = 'GET', body, contentType } = {}) {
  const token = getToken();
  let res;
  try {
    res = await fetch(apiUrl(path), {
      method,
      headers: {
        ...(contentType && { 'Content-Type': contentType }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      ...(body !== undefined && { body }),
    });
  } catch {
    throw new ApiError(0, 'network');
  }
  if (res.ok) return res;

  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
  if (res.status === 403 && data.error === 'must_change_password' && !isPasswordChangeRequired()) {
    setPasswordChangeRequired(true);
    window.dispatchEvent(new CustomEvent(PASSWORD_CHANGE_REQUIRED_EVENT));
  }
  throw new ApiError(res.status, data.error || `http_${res.status}`, data);
}

// Gửi một bản ghi lên server
export async function uploadVoicemail(blob, { name, duration, peerNumber = '', peerName = '' }) {
  const params = new URLSearchParams({
    name,
    duration: String(Math.min(MAX_VOICEMAIL_SECONDS, Math.max(0, Math.round(Number(duration) || 0)))),
    peer: PEER_NUMBER.test(String(peerNumber)) ? String(peerNumber) : '',
    peerName: String(peerName || '').slice(0, 100),
  });
  const contentType = String(blob?.type || '').split(';')[0] || 'audio/webm';
  const res = await rawRequest(`/voicemails?${params.toString()}`, { method: 'POST', body: blob, contentType });
  const data = await res.json().catch(() => ({}));
  notifyUpdated();
  return data.data;
}

const SETTINGS_TTL_MS = 5 * 60 * 1000;
let settingsCache = null;

export function fetchVoicemailSettings() {
  if (settingsCache && Date.now() - settingsCache.at < SETTINGS_TTL_MS) return settingsCache.promise;
  const promise = api('/voicemails/settings').then(({ data }) => data || null);
  settingsCache = { at: Date.now(), promise };
  promise.catch(() => {
    if (settingsCache?.promise === promise) settingsCache = null;
  });
  return promise;
}

// Danh sách bản ghi của mình theo mục, mới nhất trước
export async function fetchVoicemails(kind = VOICEMAIL_KINDS.RECORDINGS) {
  const { data } = await api(`/voicemails?kind=${encodeURIComponent(kind)}`);
  return Array.isArray(data) ? data : [];
}

// Tệp âm thanh của một bản ghi
export async function fetchVoicemailAudio(id, { unheard = false } = {}) {
  const res = await rawRequest(`/voicemails/${encodeURIComponent(id)}/audio`);
  if (unheard) refreshUnreadVoicemails().catch(() => {});
  return res.blob();
}

export async function deleteVoicemail(id, { unheard = false } = {}) {
  await api(`/voicemails/${encodeURIComponent(id)}`, { method: 'DELETE' });
  notifyUpdated();
  if (unheard) refreshUnreadVoicemails().catch(() => {});
}
