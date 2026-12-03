import { api } from '@/api/client';
import { onRealtime } from '@/api/realtime';
import { createStore, notifyChange, onResetStores } from '@/utils/storage';
import { getChatId } from './chatService';
import { applyPref, getPref } from './prefsService';
import { loadStaff } from './staffService';

export const CONF_UPDATED_EVENT = 'conference-updated';

const store = createStore(CONF_UPDATED_EVENT, []);
let joinedByCode = {};
onResetStores(() => {
  joinedByCode = {};
});

export function loadRooms() {
  return store.get();
}

// Đã tải danh sách phòng họp từ server lần đầu chưa
export function isRoomsLoaded() {
  return store.isLoaded();
}

export async function refreshRooms() {
  const { data } = await api('/conferences');
  store.sync(data);
}

onRealtime('conferences:changed', () => refreshRooms().catch(() => {}));

function replaceRoom(room) {
  if (joinedByCode[room.code]) joinedByCode = { ...joinedByCode, [room.code]: room };
  store.set(store.get().map((r) => (r.id === room.id ? room : r)));
}

// Tạo phòng họp
export async function createRoom({
  title,
  description = '',
  hostName,
  participants = [],
  startTime,
  durationMin = 60,
  instant = false,
  isPrivate = false,
  departments = [],
}) {
  const { data } = await api('/conferences', {
    method: 'POST',
    body: {
      title: title?.trim() || 'Cuộc họp mới',
      description,
      hostName,
      participants,
      startTime,
      durationMin,
      instant,
      private: isPrivate,
      departments: isPrivate ? departments : [],
    },
  });
  store.set([data, ...store.get()]);
  return data;
}

export async function deleteRoom(id) {
  await api(`/conferences/${id}`, { method: 'DELETE' });
  store.set(store.get().filter((r) => r.id !== id));
}

// Mời thêm người vào phòng
export async function addParticipants(room, extensions) {
  const { data } = await api(`/conferences/${room.id}/participants`, {
    method: 'POST',
    body: { extensions, code: room.code },
  });
  replaceRoom(data);
}

// Kết thúc phòng họp
export async function endRoom(room, { keepalive = false } = {}) {
  const { data } = await api(`/conferences/${room.id}/end`, { method: 'POST', body: { code: room.code }, keepalive });
  replaceRoom(data);
}

// Mở lại phòng họp
export async function reopenRoom(room) {
  const { data } = await api(`/conferences/${room.id}/reopen`, { method: 'POST', body: { code: room.code } });
  replaceRoom(data);
}

// Token vào phòng trên máy chủ Jitsi
export async function getJitsiToken(room) {
  const { jwt } = await api(`/conferences/${room.id}/jitsi-token`, { method: 'POST', body: { code: room.code } });
  return jwt || null;
}

export const GUEST_MIN_MINUTES = 5;
export const GUEST_MAX_MINUTES = 5 * 60;

export async function listGuestLinks(room) {
  const { data } = await api(`/conferences/${room.id}/guest-links`);
  return data;
}

// Tạo link khách
export async function createGuestLink(room, { minutes, label = '' }) {
  const { data, key } = await api(`/conferences/${room.id}/guest-links`, { method: 'POST', body: { minutes, label } });
  return { data, url: `${window.location.origin}/guest/${key}` };
}

export async function revokeGuestLink(room, linkId) {
  await api(`/conferences/${room.id}/guest-links/${linkId}`, { method: 'DELETE' });
}

// Thông tin link khách
export async function fetchGuestLink(key) {
  const { data } = await api(`/guest/${encodeURIComponent(key)}`);
  return data;
}

export async function joinAsGuest(key, name) {
  const { data } = await api('/guest/join', { method: 'POST', body: { key, name } });
  return data;
}

export function findRoomByCode(code) {
  const clean = String(code || '')
    .trim()
    .toLowerCase();
  return store.get().find((r) => r.code === clean) || joinedByCode[clean] || null;
}

// Tìm phòng theo mã
export async function fetchRoomByCode(code) {
  const clean = String(code || '')
    .trim()
    .toLowerCase();
  if (!clean) return null;
  try {
    const { data } = await api(`/conferences/code/${encodeURIComponent(clean)}`);
    if (!store.get().some((r) => r.id === data.id)) {
      joinedByCode = { ...joinedByCode, [data.code]: data };
      notifyChange(CONF_UPDATED_EVENT);
    }
    return data;
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

const STALE_LIVE_MS = 4 * 60 * 60 * 1000;

// Giờ kết thúc theo lịch
function scheduledEnd(room) {
  return new Date(room.startTime).getTime() + room.durationMin * 60000;
}

// Trạng thái phòng
export function getRoomStatus(room, now = Date.now()) {
  if (room.endedAt) return 'ended';
  const start = new Date(room.startTime).getTime();
  if (room.startedAt !== null) {
    if (room.startedAt === undefined && now < start) return 'upcoming';
    const startedAt = room.startedAt ? new Date(room.startedAt).getTime() : start;
    const base = room.instant ? startedAt : Math.max(startedAt, scheduledEnd(room));
    return now < base + STALE_LIVE_MS ? 'live' : 'ended';
  }
  if (room.instant) return 'ended';
  return now < scheduledEnd(room) ? 'upcoming' : 'ended';
}

// Phòng họp chưa từng bắt đầu
export function isNeverStarted(room) {
  return room.instant && room.startedAt === null;
}

// Giờ kết thúc để hiển thị
export function getRoomEndTime(room) {
  if (room.endedAt) return new Date(room.endedAt);
  if (room.instant) return null;
  return new Date(new Date(room.startTime).getTime() + room.durationMin * 60000);
}

// Mã của mình có thể có trong danh sách mời
function myInviteIds(user) {
  const staffExt = user.staffId ? loadStaff().find((p) => p.id === user.staffId)?.extension : '';
  return [user.extension, staffExt].filter(Boolean);
}

export function isInvited(room, user) {
  const ids = myInviteIds(user);
  return room.participants.some((id) => ids.includes(id));
}

// Nhân viên này có phải mình không
export function isMe(person, user) {
  return person.id === user.staffId || getChatId(person) === user.extension;
}

// Tra nhân viên theo mã lưu trong phòng
export function indexRoomPeople(staff) {
  const index = {};
  staff.forEach((p) => {
    if (p.extension) index[p.extension] = p;
  });
  staff.forEach((p) => {
    const id = getChatId(p);
    if (id) index[id] = p;
  });
  return index;
}

// Nhân viên đã là chủ phòng hoặc đã được mời
export function isInRoom(room, person) {
  const ids = [room.hostExt, ...room.participants];
  return ids.includes(getChatId(person)) || Boolean(person.extension && ids.includes(person.extension));
}

// Phòng kín mở cho khoa / phòng ban của mình
export function isDepartmentRoom(room, user) {
  return Boolean(room.private && user.department && room.departments?.includes(user.department));
}

// Phòng họp của người dùng
export function getRoomsForUser(user) {
  const rooms = loadRooms();
  if (user.isAdmin) return rooms;
  return rooms.filter((r) => r.hostExt === user.extension || isInvited(r, user) || isDepartmentRoom(r, user));
}

const SEEN_PREF = 'conferenceSeen';

const markedSeen = new Set();
onResetStores(() => markedSeen.clear());

function seenRoomIds() {
  const ids = getPref(SEEN_PREF, []);
  return [...(Array.isArray(ids) ? ids : []), ...markedSeen];
}

export function getUnseenInvites(user, now = Date.now()) {
  if (!user?.extension) return [];
  const seen = new Set(seenRoomIds());
  return loadRooms()
    .filter(
      (r) => r.hostExt !== user.extension && isInvited(r, user) && !seen.has(r.id) && getRoomStatus(r, now) !== 'ended'
    )
    .sort((a, b) => new Date(a.startTime) - new Date(b.startTime));
}

// Đã xem lời mời của các phòng này
export function markInvitesSeen(ids) {
  const seen = new Set(seenRoomIds());
  const added = ids.filter((id) => !seen.has(id));
  if (!added.length) return;
  added.forEach((id) => markedSeen.add(id));
  applyPref(SEEN_PREF, [...seen, ...added]);
  api('/prefs/conferenceSeen/add', { method: 'POST', body: { ids: added } })
    .then(({ data }) => applyPref(SEEN_PREF, data))
    .catch(() => {});
}
