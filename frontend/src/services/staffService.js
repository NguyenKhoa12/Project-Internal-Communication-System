import { api } from '@/api/client';
import { onRealtime } from '@/api/realtime';
import { notifyChange } from '@/utils/storage';

export { STAFF_STATUSES } from '@/data/staff';
export const STAFF_UPDATED_EVENT = 'staff-updated';

export const STAFF_CACHE_KEY = 'staff_cache';

let staffCache = null;

function normalize(list) {
  return Array.isArray(list) ? list : [];
}

function cacheStaff(list) {
  staffCache = normalize(list);
  try {
    localStorage.setItem(STAFF_CACHE_KEY, JSON.stringify(staffCache));
  } catch {}
  notifyChange(STAFF_UPDATED_EVENT);
}

window.addEventListener('storage', (e) => {
  if (e.key === STAFF_CACHE_KEY) staffCache = null;
});

// Danh sách nhân viên
export function loadStaff() {
  if (staffCache) return staffCache;
  try {
    staffCache = normalize(JSON.parse(localStorage.getItem(STAFF_CACHE_KEY)));
  } catch {
    staffCache = [];
  }
  return staffCache;
}

// Tải danh bạ
export async function refreshStaff() {
  const { data } = await api('/staff');
  cacheStaff(data);
}

onRealtime('staff:changed', () => refreshStaff().catch(() => {}));

export async function createStaffMember(person) {
  const { data } = await api('/staff', { method: 'POST', body: person });
  cacheStaff([...loadStaff(), data]);
  return data;
}

export async function updateStaffMember(id, patch) {
  const { data } = await api(`/staff/${id}`, { method: 'PATCH', body: patch });
  cacheStaff(loadStaff().map((p) => (p.id === id ? data : p)));
}

export async function deleteStaffMember(id) {
  await api(`/staff/${id}`, { method: 'DELETE' });
  cacheStaff(loadStaff().filter((p) => p.id !== id));
}

// Mã định danh của một người
export function getChatId(person) {
  return person.uid || person.username || person.extension;
}

export function findStaffByExtension(extension) {
  if (!extension) return null;
  return loadStaff().find((p) => p.extension === extension) || null;
}
