import { api } from '@/api/client';
import { createStore } from '@/utils/storage';
import { getPref, setPref } from './prefsService';

const MAX_RECENT = 100;
const OUTBOUND_PREFIX = '9';
const MAX_FAILED_LOG = 200;
export const FAILED_CALLS_EVENT = 'failed-calls-updated';

const failedStore = createStore(FAILED_CALLS_EVENT, []);

const SIP_FAILURE_HINT_KEYS = {
  403: 'sip.hint403',
  404: 'sip.hint404',
  408: 'sip.hint408',
  480: 'sip.hint480',
  484: 'sip.hint484',
  486: 'sip.hint486',
  488: 'sip.hint488',
  503: 'sip.hint503',
  603: 'sip.hint603',
};

// Lý do thất bại dạng mã
export function describeSipFailure(code, reason) {
  return `${code} ${reason || ''}`.trim();
}

// Lý do SIP kèm gợi ý theo ngôn ngữ đang dùng
export function sipFailureText(t, reason) {
  const text = String(reason || '');
  if (text.includes(' — ')) return text;
  const hintKey = SIP_FAILURE_HINT_KEYS[Number(text.match(/^(\d{3})\b/)?.[1])];
  return hintKey ? `${text} — ${t(hintKey)}` : text;
}

// Lỗi của softphone ra câu theo ngôn ngữ đang dùng
export function softphoneErrorText(t, error) {
  if (!error) return '';
  if (typeof error === 'string') return error;
  if (error.key === 'softphone.sip') return sipFailureText(t, error.params?.reason);
  if (error.key === 'softphone.raw') return String(error.params?.text || '');
  return t(error.key, error.params);
}

// Lý do lưu lên server cho cuộc gọi thất bại
export function failedCallReason(error) {
  if (!error || typeof error === 'string') return error || '';
  if (error.key === 'softphone.sip') return String(error.params?.reason || '');
  if (error.key === 'softphone.raw') return String(error.params?.text || '');
  return error.key;
}

// Lý do cuộc gọi thất bại
export function failedReasonText(t, reason) {
  const text = String(reason || '');
  if (/^softphone\.[A-Za-z]+$/.test(text)) return t(text);
  return sipFailureText(t, text);
}

export const CDR_LIMIT = 100;

// Lịch sử cuộc gọi đã lọc
export async function fetchCallHistory({ from, to, search, type, department, signal, limit = CDR_LIMIT }) {
  const params = new URLSearchParams();
  if (from) params.append('from', from);
  if (to) params.append('to', to);
  if (search) params.append('search', search);
  if (type) params.append('type', type);
  if (department) params.append('department', department);
  params.append('limit', String(limit));

  const { data, truncated } = await api(`/calls/cdr?${params.toString()}`);
  if (signal?.aborted) throw new DOMException('Đã hủy', 'AbortError');
  return { calls: Array.isArray(data) ? data : [], truncated: Boolean(truncated) };
}

// Kiểm tra số ngoài
export function isExternalNumber(number) {
  return /^0\d{7,}$/.test(number);
}

export const OUTSIDE_CALL_ROLES = ['operator'];

// Kiểm tra số bên ngoài
export function isOutsideNumber(number) {
  const n = String(number ?? '');
  return n.startsWith('+') || /^\d{8,}$/.test(n);
}

// Vai trò này có được gọi ra ngoài không
export function canCallOutside(role) {
  return OUTSIDE_CALL_ROLES.includes(role);
}

// Thêm số 9 khi gọi ra ngoài
export function withOutboundPrefix(number, usePrefix) {
  return usePrefix && isExternalNumber(number) ? `${OUTBOUND_PREFIX}${number}` : number;
}

// Bỏ đầu số gọi ra ngoài
function withoutOutboundPrefix(number) {
  const rest = number.slice(OUTBOUND_PREFIX.length);
  return number.startsWith(OUTBOUND_PREFIX) && isExternalNumber(rest) ? rest : number;
}

// Danh sách cuộc gọi gần đây
export function loadRecentCalls() {
  return getPref('recentCalls', []);
}

function saveRecentCalls(next) {
  setPref('recentCalls', next).catch(() => {});
  return next;
}

// Thêm một lần gọi
export function addRecentCall(recent, entry) {
  return saveRecentCalls([entry, ...recent.filter((r) => r.id !== entry.id)].slice(0, MAX_RECENT));
}

// Ghi cuộc gọi của softphone khi kết thúc
export function recordCall({ number, name = '', time, incoming, answered }) {
  const dialed = String(number || '').trim();
  if (!dialed) return;
  const clean = incoming ? dialed : withoutOutboundPrefix(dialed);
  const at = time || new Date().toISOString();
  let direction = answered ? 'out' : 'failed';
  if (incoming) direction = answered ? 'in' : 'missed';
  addRecentCall(loadRecentCalls(), { id: `${at}-${clean}`, number: clean, dialed, name, time: at, direction });
}

export function removeRecentCall(recent, id) {
  return saveRecentCalls(recent.filter((r) => r.id !== id));
}

// Xóa nhiều lần gọi một lúc
export function removeRecentCalls(recent, ids) {
  const idSet = new Set(ids);
  return saveRecentCalls(recent.filter((r) => !idSet.has(r.id)));
}

export function clearRecentCalls() {
  return saveRecentCalls([]);
}

// Danh sách cuộc gọi thất bại
export function loadFailedCalls() {
  return failedStore.get();
}

export async function refreshFailedCalls() {
  const { data } = await api('/calls/failed');
  failedStore.sync(data);
}

export async function logFailedCall({ caller, callee, reason }) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const { data } = await api('/calls/failed', {
    method: 'POST',
    body: {
      caller: String(caller || ''),
      callee: String(callee || ''),
      date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
      time: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
      reason: reason || '',
    },
  });
  failedStore.set([data, ...failedStore.get()].slice(0, MAX_FAILED_LOG));
  return data;
}
