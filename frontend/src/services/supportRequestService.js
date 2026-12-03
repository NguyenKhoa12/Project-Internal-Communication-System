import { api, apiUrl, ApiError, AUTH_EXPIRED_EVENT, getToken } from '@/api/client';
import { onRealtime } from '@/api/realtime';
import { createStore, onResetStores } from '@/utils/storage';
import { getSessionUser } from './authService';

export const REQUESTS_UPDATED_EVENT = 'support-requests-updated';

export const PRIORITIES = ['normal', 'high', 'urgent'];
export const OPEN_STATUSES = ['pending', 'received', 'in_progress', 'waiting_approval', 'need_info'];
export const HANDLER_ROLES = ['support', 'it', 'academic', 'manager', 'board', 'operator', 'admin'];
export const APPROVER_ROLES = ['manager', 'board'];
export const DEPARTMENT_ROLE = 'manager';

export const TITLE_MAX = 200;
export const CONTENT_MAX = 5000;
export const COMMENT_MAX = 3000;
export const NOTE_MAX = 1000;
export const FILES_PER_SEND = 5;

export const isOpenStatus = (status) => OPEN_STATUSES.includes(status);

const catalogStore = createStore(REQUESTS_UPDATED_EVENT, { groups: [], types: [] });
const requestStore = createStore(REQUESTS_UPDATED_EVENT, []);
let context = null;
let loading = null;
onResetStores(() => {
  context = null;
  loading = null;
});

export function getCatalog() {
  return catalogStore.get();
}

export function getRequests() {
  return requestStore.get();
}

export function isRequestsLoaded() {
  return requestStore.isLoaded();
}

export function getRequestContext() {
  if (context) return context;
  const user = getSessionUser();
  return { role: user.role, admin: user.isAdmin, department: user.department || null };
}

const byUpdated = (a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '') || b.id - a.id;

// Tóm tắt yêu cầu
function toSummary(detail) {
  const { content, events, files, permissions, handlers, handlerCount, adminFallback, ...summary } = detail;
  return summary;
}

function upsertRequest(request) {
  if (!request?.id) return;
  const summary = toSummary(request);
  const list = requestStore.get();
  const index = list.findIndex((r) => r.id === summary.id);
  const next = index < 0 ? [summary, ...list] : list.map((r, i) => (i === index ? { ...r, ...summary } : r));
  requestStore.set([...next].sort(byUpdated));
}

async function refreshCatalog() {
  const { data } = await api('/support-requests/catalog');
  catalogStore.sync(data);
}

// Tải danh mục và các yêu cầu
export function refreshSupportRequests() {
  if (loading) return loading;
  loading = Promise.all([
    refreshCatalog(),
    api('/support-requests').then(({ data, context: ctx }) => {
      context = ctx || null;
      requestStore.sync([...data].sort(byUpdated));
    }),
  ]).finally(() => {
    loading = null;
  });
  return loading;
}

// Kiểm tra vai trò phụ trách
export function coversRole(ctx, role, department) {
  if (!role || ctx.role !== role) return false;
  return role !== DEPARTMENT_ROLE || (Boolean(ctx.department) && ctx.department === department);
}

// Vai trò xử lý theo người gửi
export function forRequester(role, requesterRole) {
  return role === DEPARTMENT_ROLE && requesterRole === DEPARTMENT_ROLE ? 'board' : role;
}

// Bộ phận tiếp nhận và người phê duyệt
export function routeForType(type, requesterRole) {
  const handlerRole = forRequester(type.handlerRole, requesterRole);
  const approverRole = type.approverRole ? forRequester(type.approverRole, requesterRole) : null;
  return { handlerRole, approverRole: approverRole && approverRole !== handlerRole ? approverRole : null };
}

// Mình thuộc bộ phận tiếp nhận của yêu cầu
export function inHandlerUnit(request, ctx = getRequestContext()) {
  return coversRole(ctx, request.handlerRole, request.requesterDepartment);
}

// Yêu cầu đang chờ mình phê duyệt
export function awaitsMyApproval(request, ctx = getRequestContext(), me = getSessionUser().extension) {
  return (
    request.status === 'waiting_approval' &&
    request.requester !== me &&
    coversRole(ctx, request.approverRole, request.requesterDepartment)
  );
}

// Mình gửi / tạo hộ yêu cầu này
export function isMine(request, me = getSessionUser().extension) {
  return request.requester === me || request.createdBy === me;
}

// Yêu cầu trong mục "Cần xử lý"
export function isInMyQueue(request, ctx = getRequestContext(), me = getSessionUser().extension) {
  if (!isOpenStatus(request.status)) return false;
  if (awaitsMyApproval(request, ctx, me)) return true;
  if (request.requester === me) return false;
  if (request.assignee === me && request.status !== 'waiting_approval') return true;
  return request.status !== 'waiting_approval' && inHandlerUnit(request, ctx);
}

// Mình có nhận xử lý / phê duyệt yêu cầu nào không
export function handlesRequests(ctx = getRequestContext()) {
  return ctx.admin || HANDLER_ROLES.includes(ctx.role) || APPROVER_ROLES.includes(ctx.role);
}

// Việc cần mình làm ngay
export function countRequestsNeedingMe(
  list = requestStore.get(),
  ctx = getRequestContext(),
  me = getSessionUser().extension
) {
  return list.filter((r) => {
    if (awaitsMyApproval(r, ctx, me)) return true;
    if (r.status === 'need_info' && isMine(r, me)) return true;
    return r.status === 'pending' && r.requester !== me && inHandlerUnit(r, ctx);
  }).length;
}

// Việc cần báo trên chuông
export function getRequestAlerts(
  list = requestStore.get(),
  ctx = getRequestContext(),
  me = getSessionUser().extension
) {
  const alerts = [];
  list.forEach((r) => {
    const last = r.lastEvent;
    const mine = isMine(r, me);
    if (r.requester !== me && r.status === 'pending' && inHandlerUnit(r, ctx)) {
      alerts.push({ key: `req-new:${r.id}:${r.handlerRole}`, kind: 'new', request: r });
    }
    if (awaitsMyApproval(r, ctx, me)) {
      alerts.push({
        key: `req-approval:${r.id}:${r.approverRole}:${r.approvalBefore ? 1 : 0}`,
        kind: 'approval',
        request: r,
      });
    }
    if (!last?.actor || last.actor === me) return;
    if (r.assignee === me && last.kind === 'assign') {
      alerts.push({ key: `req-assigned:${r.id}:${last.id}`, kind: 'assigned', request: r });
    } else if (
      mine &&
      ['created', 'status', 'comment', 'approval', 'transfer', 'approval_request', 'file'].includes(last.kind)
    ) {
      alerts.push({ key: `req-update:${r.id}:${last.id}`, kind: 'update', request: r });
    } else if (
      !mine &&
      last.actor === r.requester &&
      ['comment', 'file'].includes(last.kind) &&
      ['received', 'in_progress', 'need_info'].includes(r.status) &&
      (r.assignee === me || (!r.assignee && inHandlerUnit(r, ctx)))
    ) {
      alerts.push({ key: `req-reply:${r.id}:${last.id}`, kind: 'reply', request: r });
    }
  });
  return alerts;
}

// Gửi yêu cầu
export async function createRequest({ typeId, title, content, priority, onBehalfOf = null, convId = null }) {
  const { data } = await api('/support-requests', {
    method: 'POST',
    body: { typeId, title: title.trim(), content: content.trim(), priority, ...(onBehalfOf && { onBehalfOf, convId }) },
  });
  upsertRequest(data);
  return data;
}

// Chi tiết một yêu cầu
export async function fetchRequest(id) {
  const { data } = await api(`/support-requests/${id}`);
  upsertRequest(data);
  return data;
}

export async function commentOnRequest(id, text) {
  const { data } = await api(`/support-requests/${id}/comments`, { method: 'POST', body: { text: text.trim() } });
  upsertRequest(data);
  return data;
}

// Thao tác xử lý
export async function actOnRequest(id, action, payload = {}) {
  const { data } = await api(`/support-requests/${id}/actions`, {
    method: 'POST',
    body: { action, ...payload, ...(payload.note !== undefined && { note: payload.note.trim() }) },
  });
  if (data) upsertRequest(data);
  else requestStore.set(requestStore.get().filter((r) => r.id !== id));
  return data;
}

// Đính kèm tệp vào yêu cầu
export function uploadRequestFile(id, file, { onProgress } = {}) {
  const kind = file.type?.startsWith('image/') ? 'image' : 'file';
  const params = new URLSearchParams({ name: file.name || 'tep', kind });
  const token = getToken();
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', apiUrl(`/support-requests/${id}/files?${params}`));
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
        resolve(data.data);
        return;
      }
      if (xhr.status === 401 && token) window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
      reject(new ApiError(xhr.status, data.error || `http_${xhr.status}`, data));
    };
    xhr.onerror = () => reject(new ApiError(0, 'network'));
    xhr.send(file);
  });
}

// Tải nội dung tệp
async function fetchFileBlob(fileId) {
  const token = getToken();
  let res;
  try {
    res = await fetch(apiUrl(`/support-requests/files/${fileId}`), {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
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

const imageUrls = new Map();
onResetStores(() => {
  imageUrls.forEach((promise) => promise.then((url) => URL.revokeObjectURL(url)).catch(() => {}));
  imageUrls.clear();
});

export function getRequestImageUrl(fileId) {
  if (!imageUrls.has(fileId)) {
    const promise = fetchFileBlob(fileId).then((blob) => URL.createObjectURL(blob));
    promise.catch(() => imageUrls.delete(fileId));
    imageUrls.set(fileId, promise);
  }
  return imageUrls.get(fileId);
}

// Lưu tệp về máy
export async function downloadRequestFile(file) {
  const cached = file.kind === 'image';
  const url = cached ? await getRequestImageUrl(file.id) : URL.createObjectURL(await fetchFileBlob(file.id));
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name || 'tep';
  document.body.appendChild(link);
  link.click();
  link.remove();
  if (!cached) setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Thêm / sửa loại yêu cầu
export async function saveRequestType(type) {
  const body = {
    groupId: type.groupId,
    name: type.name.trim(),
    description: type.description.trim(),
    template: type.template,
    handlerRole: type.handlerRole,
    approverRole: type.approverRole || null,
    defaultPriority: type.defaultPriority,
    common: Boolean(type.common),
    active: Boolean(type.active),
  };
  const { data } = type.id
    ? await api(`/support-requests/catalog/types/${type.id}`, { method: 'PUT', body })
    : await api('/support-requests/catalog/types', { method: 'POST', body });
  catalogStore.set(data);
  return data;
}

// Thêm / đổi tên nhóm
export async function saveRequestGroup(group) {
  const body = { name: group.name.trim() };
  const { data } = group.id
    ? await api(`/support-requests/catalog/groups/${group.id}`, { method: 'PUT', body })
    : await api('/support-requests/catalog/groups', { method: 'POST', body });
  catalogStore.set(data);
  return data;
}

// Kiểm tra còn xem được yêu cầu
function knownVisible(request, ctx, me) {
  return (
    ctx.admin ||
    isMine(request, me) ||
    request.assignee === me ||
    inHandlerUnit(request, ctx) ||
    (request.status === 'waiting_approval' && coversRole(ctx, request.approverRole, request.requesterDepartment))
  );
}

let refreshTimer = null;
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => refreshSupportRequests().catch(() => {}), 500);
}

onRealtime('ready', () => refreshSupportRequests().catch(() => {}));
onRealtime('support-request', ({ data }) => {
  if (!data?.id) return;
  const ctx = getRequestContext();
  const me = getSessionUser().extension;
  const had = requestStore.get().some((r) => r.id === data.id);
  const visible = knownVisible(data, ctx, me);
  if (visible || had) upsertRequest(data);
  if (had && !visible) scheduleRefresh();
});
onRealtime('support-catalog', () => refreshCatalog().catch(() => {}));
