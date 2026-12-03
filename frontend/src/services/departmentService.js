import { DEPARTMENTS as DEFAULT_DEPARTMENTS } from '@/data/departments';
import { api } from '@/api/client';
import { onRealtime } from '@/api/realtime';
import { notifyChange } from '@/utils/storage';

export { DEPARTMENT_GROUPS } from '@/data/departments';
export const DEPARTMENTS_UPDATED_EVENT = 'departments-updated';
export const DEPARTMENTS_CACHE_KEY = 'departments_cache';
export const PROTECTED_DEPARTMENTS = ['reception'];

let cache = null;

// Danh sách khoa / phòng ban tải gần nhất
export function loadDepartments() {
  if (cache) return cache;
  try {
    const saved = JSON.parse(localStorage.getItem(DEPARTMENTS_CACHE_KEY));
    cache = Array.isArray(saved) ? saved : DEFAULT_DEPARTMENTS;
  } catch {
    cache = DEFAULT_DEPARTMENTS;
  }
  return cache;
}

function cacheDepartments(list) {
  cache = list;
  try {
    localStorage.setItem(DEPARTMENTS_CACHE_KEY, JSON.stringify(list));
  } catch {}
  notifyChange(DEPARTMENTS_UPDATED_EVENT);
}

window.addEventListener('storage', (e) => {
  if (e.key === DEPARTMENTS_CACHE_KEY) cache = null;
});

export async function refreshDepartments() {
  const { data } = await api('/departments');
  cacheDepartments(data);
}

onRealtime('departments:changed', () => refreshDepartments().catch(() => {}));

export function getDepartmentById(id) {
  return loadDepartments().find((d) => d.id === id) || null;
}

const LEGACY_DEFAULT_NAMES = { admin: ['Quản trị hệ thống'], reception: ['Tổng đài viên'] };

export function hasDefaultName(dept) {
  return (
    DEFAULT_DEPARTMENTS.some((d) => d.id === dept.id && d.name === dept.name) ||
    Boolean(LEGACY_DEFAULT_NAMES[dept.id]?.includes(dept.name))
  );
}

// Tạo khoa / phòng ban
export async function createDepartment({ name, code, group }) {
  const { data, applied } = await api('/departments', { method: 'POST', body: { name, code, group } });
  cacheDepartments([...loadDepartments(), data]);
  return { department: data, applied };
}

export async function updateDepartment(id, { name, code, group }) {
  const { data, applied } = await api(`/departments/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { name, code, group },
  });
  cacheDepartments(loadDepartments().map((d) => (d.id === id ? data : d)));
  return { department: data, applied };
}

export async function deleteDepartment(id) {
  const result = await api(`/departments/${encodeURIComponent(id)}`, { method: 'DELETE' });
  cacheDepartments(loadDepartments().filter((d) => d.id !== id));
  return result;
}
