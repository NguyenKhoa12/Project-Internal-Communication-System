import { api, ApiError, apiUrl, AUTH_EXPIRED_EVENT, getToken } from '@/api/client';
import { onRealtime } from '@/api/realtime';
import { createStore, onResetStores } from '@/utils/storage';
import { getSessionUser } from './authService';

export const CHAT_UPDATED_EVENT = 'chat-updated';
export const CHAT_INVITED_EVENT = 'chat-invited';

const messagesStore = createStore(CHAT_UPDATED_EVENT, {});
const readStore = createStore(CHAT_UPDATED_EVENT, { owner: '', reads: {} });
const groupsStore = createStore(CHAT_UPDATED_EVENT, []);
const mutesStore = createStore(CHAT_UPDATED_EVENT, []);
let lastId = 0;
let loadedGroups = null;
let changesSince = '';
onResetStores(() => {
  lastId = 0;
  loadedGroups = null;
  changesSince = '';
});

// Thay tin đã có bằng bản mới
function replaceMessages(list) {
  const all = { ...messagesStore.get() };
  let changed = false;
  list.forEach((m) => {
    const conv = all[m.convId];
    const index = conv ? conv.findIndex((x) => x.id === m.id) : -1;
    if (index < 0 || JSON.stringify(conv[index]) === JSON.stringify(m)) return;
    all[m.convId] = conv.map((x, i) => (i === index ? m : x));
    changed = true;
  });
  if (changed) messagesStore.set(all);
}

// Bỏ tin khỏi kho
function dropMessages(list) {
  const all = { ...messagesStore.get() };
  let changed = false;
  list.forEach(({ id, convId }) => {
    const conv = all[convId];
    if (!conv?.some((x) => x.id === id)) return;
    all[convId] = conv.filter((x) => x.id !== id);
    changed = true;
  });
  if (changed) messagesStore.set(all);
}

function addMessages(list) {
  const all = { ...messagesStore.get() };
  let changed = false;
  list.forEach((m) => {
    const conv = all[m.convId] || [];
    if (conv.some((x) => x.id === m.id)) return;
    all[m.convId] = [...conv, m].sort((a, b) => a.id - b.id);
    changed = true;
  });
  if (changed) messagesStore.set(all);
}

// Mã đoạn chat 1-1
export function getDirectConvId(extA, extB) {
  return `dm:${[extA, extB].sort().join('__')}`;
}

export function getGroupConvId(groupId) {
  return `group:${groupId}`;
}

export const SUPPORT_CHAT_ID = 'support';

// Đoạn chat giữa mình và dịch vụ hỗ trợ
export function getSupportConvId(me) {
  return getDirectConvId(me, SUPPORT_CHAT_ID);
}

// Khóa ảnh nhóm
export function getGroupPhotoKey(groupId) {
  return `group-${groupId}`;
}

export { getChatId } from './staffService';

// Đoạn chat mình là thành viên
function isMyConversation(convId, extension) {
  if (convId.startsWith('group:')) return groupsStore.get().some((g) => getGroupConvId(g.id) === convId);
  return convId.startsWith('dm:') && convId.slice(3).split('__').includes(extension);
}

// Bỏ tin của đoạn chat đã rời
function pruneMessages() {
  const { extension } = getSessionUser();
  const all = Object.entries(messagesStore.get());
  const mine = all.filter(([convId]) => isMyConversation(convId, extension));
  if (mine.length !== all.length) messagesStore.set(Object.fromEntries(mine));
}

// Toàn bộ tin của một đoạn chat
async function loadConversation(convId) {
  let after = 0;
  let more = true;
  while (more) {
    const res = await api(`/chat/messages?after=${after}&conv=${encodeURIComponent(convId)}`);
    res.data.forEach((m) => {
      after = Math.max(after, m.id);
    });
    addMessages(res.data);
    more = res.more && res.data.length > 0;
  }
}

// Báo mình vừa được người khác thêm vào nhóm
function notifyInvited(group) {
  const { extension } = getSessionUser();
  const convId = getGroupConvId(group.id);
  const invite = getMessages(convId)
    .filter((m) => m.senderExt !== extension && m.event?.type === 'added' && m.event.members?.includes(extension))
    .pop();
  if (!invite) return;
  window.dispatchEvent(
    new CustomEvent(CHAT_INVITED_EVENT, {
      detail: { convId, groupName: group.name, senderName: invite.senderName },
    })
  );
}

// Đồng bộ danh sách nhóm
async function syncGroups(groups, { loadHistory }) {
  const known = loadedGroups;
  const joined = groups.filter((g) => !known?.has(g.id));
  if (loadHistory) {
    for (const g of joined) await loadConversation(getGroupConvId(g.id));
  }
  loadedGroups = new Set(groups.map((g) => g.id));
  groupsStore.sync(groups);
  pruneMessages();
  if (known) joined.forEach(notifyInvited);
}

export async function refreshGroups() {
  const { data } = await api('/chat/groups');
  await syncGroups(data, { loadHistory: true });
}

// Tải tin nhắn mới
async function syncChat() {
  const firstLoad = lastId === 0;
  const { data: groups } = await api('/chat/groups');
  const { data: reads, muted } = await api('/chat/reads');
  readStore.sync({ owner: getSessionUser().extension, reads });
  mutesStore.sync(muted || []);
  try {
    const changes = await api(`/chat/changes${changesSince ? `?since=${encodeURIComponent(changesSince)}` : ''}`);
    replaceMessages(changes.changed || changes.recalled || []);
    dropMessages(changes.hidden || []);
    if (changes.now) changesSince = changes.now;
  } catch {}
  let more = true;
  while (more) {
    const res = await api(`/chat/messages?after=${lastId}`);
    res.data.forEach((m) => {
      lastId = Math.max(lastId, m.id);
    });
    addMessages(res.data);
    more = res.more;
  }
  await syncGroups(groups, { loadHistory: !firstLoad });
}

let syncing = null;
let syncAgain = false;
export function refreshChat() {
  if (syncing) {
    syncAgain = true;
    return syncing;
  }
  syncing = (async () => {
    do {
      syncAgain = false;
      await syncChat();
    } while (syncAgain);
  })().finally(() => {
    syncing = null;
  });
  return syncing;
}

export function loadAllMessages() {
  return messagesStore.get();
}

export function getMessages(convId) {
  return messagesStore.get()[convId] || [];
}

export function loadGroups() {
  return groupsStore.get();
}

// Đã tải xong dữ liệu chat lần đầu chưa
export function isChatLoaded() {
  return groupsStore.isLoaded();
}

// Gửi tin nhắn
export async function sendMessage(convId, { senderName, text = '', attachment = null, meeting = null }) {
  const clean = text.trim();
  if (!clean && !attachment && !meeting) return;
  const { data } = await api('/chat/messages', {
    method: 'POST',
    body: { convId, senderName, text: clean, attachment, meeting },
  });
  addMessages([data]);
}

export const CHAT_FILE_MAX_MB = 20;
export const CHAT_FILE_MAX_BYTES = CHAT_FILE_MAX_MB * 1024 * 1024;
const BLOCKED_EXTENSIONS = new Set([
  'exe',
  'msi',
  'msp',
  'msix',
  'appx',
  'bat',
  'cmd',
  'com',
  'scr',
  'pif',
  'cpl',
  'dll',
  'sys',
  'drv',
  'ps1',
  'psm1',
  'psd1',
  'vbs',
  'vbe',
  'js',
  'jse',
  'mjs',
  'wsf',
  'wsh',
  'hta',
  'lnk',
  'reg',
  'inf',
  'jar',
  'apk',
  'sh',
  'bash',
  'run',
  'app',
  'dmg',
  'pkg',
  'deb',
  'rpm',
  'html',
  'htm',
  'xhtml',
  'shtml',
  'svg',
  'svgz',
  'mht',
  'mhtml',
  'xml',
  'xsl',
  'url',
  'website',
  'iso',
  'img',
  'vhd',
  'vhdx',
  'chm',
  'library-ms',
  'settingcontent-ms',
]);

export function fileExtension(name) {
  const match = /\.([a-z0-9-]{1,20})$/i.exec(String(name || ''));
  return match ? match[1].toLowerCase() : '';
}

export function isBlockedFileName(name) {
  return BLOCKED_EXTENSIONS.has(fileExtension(name));
}

// Gửi một tệp vào đoạn chat
export function uploadChatFile(
  convId,
  blob,
  { name, kind = 'file', voice = false, width, height, duration, onProgress } = {}
) {
  const params = new URLSearchParams({ convId, name: name || blob.name || 'tep', kind });
  if (voice) params.set('voice', '1');
  if (width && height) {
    params.set('width', String(Math.round(width)));
    params.set('height', String(Math.round(height)));
  }
  if (duration) params.set('duration', String(Math.round(duration * 10) / 10));
  const token = getToken();
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', apiUrl(`/chat/files?${params}`));
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        data = {};
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.data) {
        addMessages([data.data]);
        resolve(data.data);
        return;
      }
      if (xhr.status === 401 && token) window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
      reject(new ApiError(xhr.status, data.error || `http_${xhr.status}`, data));
    };
    xhr.onerror = () => reject(new ApiError(0, 'network'));
    xhr.send(blob);
  });
}

// Tải nội dung tệp
async function fetchChatFileBlob(fileId) {
  const token = getToken();
  let res;
  try {
    res = await fetch(apiUrl(`/chat/files/${fileId}`), { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  } catch {
    throw new ApiError(0, 'network');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && token) window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
    throw new ApiError(res.status, data.error || `http_${res.status}`, data);
  }
  return res.blob();
}

const fileUrls = new Map();
onResetStores(() => {
  fileUrls.forEach((promise) => promise.then((url) => URL.revokeObjectURL(url)).catch(() => {}));
  fileUrls.clear();
});

export function getChatFileUrl(fileId) {
  if (!fileUrls.has(fileId)) {
    const promise = fetchChatFileBlob(fileId).then((blob) => URL.createObjectURL(blob));
    promise.catch(() => fileUrls.delete(fileId));
    fileUrls.set(fileId, promise);
  }
  return fileUrls.get(fileId);
}

// Lưu tệp về máy
export async function downloadChatFile(attachment) {
  const cached = attachment.kind === 'image' || attachment.kind === 'audio';
  const url = cached
    ? await getChatFileUrl(attachment.fileId)
    : URL.createObjectURL(await fetchChatFileBlob(attachment.fileId));
  const link = document.createElement('a');
  link.href = url;
  link.download = attachment.name || 'tep';
  document.body.appendChild(link);
  link.click();
  link.remove();
  if (!cached) setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Thu hồi tin của mình
export async function recallMessage(id) {
  const { data } = await api(`/chat/messages/${id}/recall`, { method: 'POST' });
  replaceMessages([data]);
}

// Ghim / bỏ ghim tin
export async function pinMessage(id, pinned) {
  const { data } = await api(`/chat/messages/${id}/pin`, { method: 'POST', body: { pinned } });
  replaceMessages([data]);
}

export const MESSAGE_REACTIONS = ['👍', '❤️', '😆', '😮', '😢', '😡'];

// Thả / gỡ cảm xúc trên tin
export async function reactMessage(id, emoji, action = 'add') {
  const { data } = await api(`/chat/messages/${id}/react`, { method: 'POST', body: { emoji, action } });
  replaceMessages([data]);
  return data;
}

// Xóa tin ở phía mình
export async function hideMessage(message) {
  await api(`/chat/messages/${message.id}/hide`, { method: 'POST' });
  dropMessages([message]);
}

// Xóa cả đoạn chat ở phía mình
export async function hideConversation(convId) {
  const { ids } = await api('/chat/conversations/hide', { method: 'POST', body: { convId } });
  dropMessages((ids || []).map((id) => ({ id, convId })));
}

// Chuyển tiếp tin tới các đoạn chat
export async function forwardMessage(id, convIds) {
  const { data } = await api(`/chat/messages/${id}/forward`, { method: 'POST', body: { convIds } });
  addMessages(data);
}

// Gọi API nhóm
async function groupRequest(path, options) {
  const res = await api(`/chat/groups${path}`, options);
  await refreshGroups();
  return res;
}

// Tạo nhóm
export async function createGroup({ name, members, leader, department }) {
  const { id } = await groupRequest('', { method: 'POST', body: { name, members, leader, department } });
  return id;
}

// Sửa nhóm
export function updateGroup(groupId, patch) {
  return groupRequest(`/${groupId}`, { method: 'PATCH', body: patch });
}

export function deleteGroup(groupId) {
  return groupRequest(`/${groupId}`, { method: 'DELETE' });
}

export function addGroupMembers(groupId, members) {
  return groupRequest(`/${groupId}/members`, { method: 'POST', body: { members } });
}

// Sửa quyền thành viên
export function updateGroupMember(groupId, username, patch) {
  return groupRequest(`/${groupId}/members/${encodeURIComponent(username)}`, { method: 'PATCH', body: patch });
}

// Xóa thành viên / rời nhóm
export function removeGroupMember(groupId, username) {
  return groupRequest(`/${groupId}/members/${encodeURIComponent(username)}`, { method: 'DELETE' });
}

export function loadMutedConversations() {
  return mutesStore.get();
}

// Bật / tắt thông báo
export async function setConversationMuted(convId, muted) {
  const previous = mutesStore.get();
  mutesStore.set(muted ? [...new Set([...previous, convId])] : previous.filter((id) => id !== convId));
  try {
    await api('/chat/mutes', { method: 'PUT', body: { convId, muted } });
  } catch (e) {
    mutesStore.set(previous);
    throw e;
  }
}

export function getLastMessage(convId) {
  const msgs = getMessages(convId);
  return msgs.length ? msgs[msgs.length - 1] : null;
}

// Thời điểm đọc cuối
export function loadReadState() {
  const { owner, reads } = readStore.get();
  return owner ? { [owner]: reads } : {};
}

export function markConversationRead(extension, convId) {
  if (!extension || !convId) return;
  const last = getLastMessage(convId);
  if (!last) return;
  const { reads } = readStore.get();
  if (reads[convId] === last.time) return;
  readStore.set({ owner: extension, reads: { ...reads, [convId]: last.time } });
  api('/chat/reads', { method: 'PUT', body: { convId, time: last.time } }).catch(() => {});
}

// Số tin chưa đọc
export function countUnread(messages, extension, lastReadTime) {
  const since = lastReadTime ? new Date(lastReadTime).getTime() : 0;
  return messages.filter((m) => m.senderExt !== extension && new Date(m.time).getTime() > since).length;
}

onRealtime('ready', () => refreshChat().catch(() => {}));
onRealtime('chat:message', ({ data }) => {
  if (data?.id && data.convId) addMessages([data]);
});
onRealtime('chat:recall', ({ data }) => {
  if (data?.id && data.convId) replaceMessages([data]);
});
onRealtime('chat:pin', ({ data }) => {
  if (data?.id && data.convId) replaceMessages([data]);
});
onRealtime('chat:react', ({ data }) => {
  if (data?.id && data.convId) replaceMessages([data]);
});
onRealtime('chat:hide', ({ ids, convId }) => {
  if (Array.isArray(ids) && convId) dropMessages(ids.map((id) => ({ id, convId })));
});
onRealtime('chat:groups', () => refreshGroups().catch(() => {}));
onRealtime('chat:read', ({ convId, time }) => {
  const { owner, reads } = readStore.get();
  if (owner && convId && time) readStore.sync({ owner, reads: { ...reads, [convId]: time } });
});
onRealtime('chat:mute', ({ convId, muted }) => {
  const rest = mutesStore.get().filter((id) => id !== convId);
  if (convId) mutesStore.sync(muted ? [...rest, convId] : rest);
});

// Tổng tin chưa đọc ở trang Nhắn tin
export function getTotalUnread(extension) {
  if (!extension) return 0;
  const reads = loadReadState()[extension] || {};
  const muted = new Set(mutesStore.get());
  const support = getSupportConvId(extension);
  return Object.entries(loadAllMessages()).reduce((sum, [convId, messages]) => {
    if (muted.has(convId) || convId === support || !isMyConversation(convId, extension)) return sum;
    return sum + countUnread(messages, extension, reads[convId]);
  }, 0);
}
