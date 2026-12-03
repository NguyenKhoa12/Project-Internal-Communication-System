import { api } from '@/api/client';
import { onRealtime } from '@/api/realtime';
import { createStore } from '@/utils/storage';
import { getSessionUser, hasPermission } from './authService';
import { getPref, setPref } from './prefsService';

export const ASSIGNMENTS_UPDATED_EVENT = 'assignments-updated';

const VIEW_ALL_ROLES = ['admin', 'board', 'manager'];

export function canViewAllAssignments() {
  const { role } = getSessionUser();
  return VIEW_ALL_ROLES.includes(role) || hasPermission('schedule.manage');
}

export const ASSIGNMENT_KINDS = ['teaching', 'meeting', 'other'];

const store = createStore(ASSIGNMENTS_UPDATED_EVENT, []);

export function loadAssignments() {
  return store.get();
}

// Đã tải bảng phân công từ server lần đầu chưa
export function isAssignmentsLoaded() {
  return store.isLoaded();
}

export async function refreshAssignments() {
  const { data } = await api('/assignments');
  store.sync(data);
}

onRealtime('assignments:changed', () => refreshAssignments().catch(() => {}));

export async function createAssignment(item) {
  const { data } = await api('/assignments', { method: 'POST', body: item });
  markOwnAssignmentSeen(data);
  store.set([...store.get(), data]);
}

export async function updateAssignment(id, patch) {
  const { data } = await api(`/assignments/${id}`, { method: 'PATCH', body: patch });
  markOwnAssignmentSeen(data);
  store.set(store.get().map((a) => (a.id === id ? data : a)));
}

export async function deleteAssignment(id) {
  await api(`/assignments/${id}`, { method: 'DELETE' });
  store.set(store.get().filter((a) => a.id !== id));
}

const SEEN_PREF = 'scheduleSeen';

function todayKey() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function getMyAssignments(staffId) {
  if (!staffId) return [];
  return store.get().filter((a) => a.staffIds.includes(staffId));
}

// Phân công chưa xem
export function getUnseenAssignments(staffId) {
  const seen = getPref(SEEN_PREF, '');
  const today = todayKey();
  return getMyAssignments(staffId)
    .filter((a) => a.updatedAt && a.updatedAt > seen && a.date >= today)
    .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
}

function markSeenUpTo(time) {
  if (time && time > getPref(SEEN_PREF, '')) setPref(SEEN_PREF, time).catch(() => {});
}

// Đã xem hết phân công của mình
export function markAssignmentsSeen(staffId) {
  markSeenUpTo(getMyAssignments(staffId).reduce((latest, a) => (a.updatedAt > latest ? a.updatedAt : latest), ''));
}

// Đánh dấu phân công của mình đã xem
function markOwnAssignmentSeen(assignment) {
  const { staffId } = getSessionUser();
  if (!staffId || !assignment.staffIds.includes(staffId)) return;
  if (!getUnseenAssignments(staffId).some((a) => a.id !== assignment.id)) markSeenUpTo(assignment.updatedAt);
}
