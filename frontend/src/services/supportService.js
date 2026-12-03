import { api } from '@/api/client';
import { onRealtime } from '@/api/realtime';
import { createStore, onResetStores } from '@/utils/storage';
import { getSessionUser } from './authService';
import { SUPPORT_CHAT_ID } from './chatService';

export const SUPPORT_UPDATED_EVENT = 'support-updated';
export const SUPPORT_PERMISSION = 'support.reply';

const store = createStore(SUPPORT_UPDATED_EVENT, {});
const statusStore = createStore(SUPPORT_UPDATED_EVENT, {});
let lastId = 0;
let loading = null;
onResetStores(() => {
  lastId = 0;
  loading = null;
});

export function canReplySupport() {
  return getSessionUser().permissions.includes(SUPPORT_PERMISSION);
}

// Kiểm tra nhân viên hỗ trợ
export function isSupportAgent(user = getSessionUser()) {
  return !user.isAdmin && user.permissions.includes(SUPPORT_PERMISSION);
}

// Dữ liệu hộp thư hỗ trợ đã tải lần đầu xong chưa
export function isSupportLoaded() {
  return store.isLoaded() && statusStore.isLoaded();
}

// Thêm / thay tin
function upsert(list) {
  if (!list.length) return;
  const all = { ...store.get() };
  list.forEach((m) => {
    if (!m?.id || !m.convId) return;
    lastId = Math.max(lastId, m.id);
    const conv = all[m.convId] || [];
    const index = conv.findIndex((x) => x.id === m.id);
    all[m.convId] = index < 0 ? [...conv, m].sort((a, b) => a.id - b.id) : conv.map((x, i) => (i === index ? m : x));
  });
  store.set(all);
}

// Tải tin mới
export function refreshSupport() {
  if (!canReplySupport()) return Promise.resolve();
  if (loading) return loading;
  loading = (async () => {
    let more = true;
    const first = !store.isLoaded();
    const fetched = [];
    while (more) {
      const res = await api(`/support/messages?after=${lastId}`);
      fetched.push(...res.data);
      res.data.forEach((m) => {
        lastId = Math.max(lastId, m.id);
      });
      more = res.more && res.data.length > 0;
    }
    if (first) {
      const all = {};
      fetched.forEach((m) => {
        (all[m.convId] ||= []).push(m);
      });
      store.sync(all);
    } else {
      upsert(fetched);
    }
    const threads = await api('/support/threads');
    statusStore.sync(Object.fromEntries(threads.data.map((thread) => [thread.convId, thread])));
  })().finally(() => {
    loading = null;
  });
  return loading;
}

function setThread(thread) {
  if (!thread?.convId) return;
  statusStore.set({ ...statusStore.get(), [thread.convId]: thread });
}

// Đổi trạng thái yêu cầu
export async function setSupportStatus(convId, status) {
  const { data } = await api('/support/threads/status', { method: 'PUT', body: { convId, status } });
  setThread(data);
}

// Khung "Hỗ trợ trực tuyến" của người dùng
export async function fetchSupportOnline() {
  const { online } = await api('/support/status');
  return Boolean(online);
}

// Trả lời một yêu cầu hỗ trợ
export async function sendSupportReply(convId, text) {
  const clean = text.trim();
  if (!clean) return;
  const { data } = await api('/support/messages', { method: 'POST', body: { convId, text: clean } });
  upsert([data]);
}

// Người gửi yêu cầu của đoạn chat hỗ trợ
export function supportRequester(convId) {
  return (
    String(convId)
      .slice(3)
      .split('__')
      .find((m) => m !== SUPPORT_CHAT_ID) || ''
  );
}

export const SUPPORT_DONE_EVENT = 'support_done';
export const SUPPORT_REOPENED_EVENT = 'support_reopened';

// Vị trí tin đầu của yêu cầu hỗ trợ
export function supportRequestStart(messages) {
  const ends = [];
  messages.forEach((m, i) => {
    if (m.event?.type === SUPPORT_DONE_EVENT) ends.push(i);
    else if (m.event?.type === SUPPORT_REOPENED_EVENT) ends.pop();
  });
  if (!ends.length) return 0;
  const last = ends[ends.length - 1];
  if (messages.slice(last + 1).some((m) => !m.event)) return last + 1;
  return ends.length > 1 ? ends[ends.length - 2] + 1 : 0;
}

// Tin do bộ phận hỗ trợ gửi
export const isSupportReply = (m) => m.senderExt === SUPPORT_CHAT_ID;

// Tin đầu tiên đang chờ trả lời
function waitingSinceId(list) {
  let since = null;
  for (let i = list.length - 1; i >= 0 && !isSupportReply(list[i]); i -= 1) since = list[i].id;
  return since;
}

// Các yêu cầu hỗ trợ, mới nhất lên đầu
export function getSupportThreads(all = store.get(), statuses = statusStore.get()) {
  return Object.entries(all)
    .filter(([, list]) => list.length)
    .map(([convId, list]) => {
      const last = list[list.length - 1];
      const fromUser = [...list].reverse().find((m) => !isSupportReply(m));
      const statusInfo = statuses[convId] || null;
      const status = statusInfo?.status || 'new';
      return {
        convId,
        requester: supportRequester(convId),
        requesterName: fromUser?.senderName || supportRequester(convId),
        last,
        needsReply: status !== 'done' && !isSupportReply(last) && !last.recalled,
        waitingSince: waitingSinceId(list),
        status,
        statusInfo,
      };
    })
    .sort((a, b) => b.last.id - a.last.id);
}

export function getSupportStore() {
  return store.get();
}

export function getSupportStatuses() {
  return statusStore.get();
}

// Yêu cầu đang chờ nhân viên hỗ trợ này trả lời
function requestsForAgent(user = getSessionUser()) {
  if (!isSupportAgent(user)) return [];
  return getSupportThreads().filter((thread) => thread.needsReply && thread.requester !== user.extension);
}

// Số yêu cầu đang chờ nhân viên hỗ trợ trả lời
export function countRequestsForAgent() {
  return requestsForAgent().length;
}

// Việc cần báo cho người đang đăng nhập
export function getSupportAlerts() {
  const user = getSessionUser();
  if (!user.permissions.includes(SUPPORT_PERMISSION) || user.isAdmin) return [];
  return requestsForAgent(user).map((thread) => ({
    key: `request:${thread.convId}:${thread.waitingSince}`,
    kind: 'request',
    thread,
  }));
}

onRealtime('ready', () => refreshSupport().catch(() => {}));
onRealtime('support:message', ({ data }) => upsert([data]));
onRealtime('support:recall', ({ data }) => upsert([data]));
onRealtime('support:thread', ({ data }) => setThread(data));
