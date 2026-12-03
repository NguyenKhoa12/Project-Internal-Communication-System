import { useSyncExternalStore } from 'react';
import { DEPARTMENTS_CACHE_KEY, DEPARTMENTS_UPDATED_EVENT, loadDepartments } from '@/services/departmentService';

function subscribe(callback) {
  const onStorage = (e) => {
    if (e.key === DEPARTMENTS_CACHE_KEY) callback();
  };
  window.addEventListener(DEPARTMENTS_UPDATED_EVENT, callback);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(DEPARTMENTS_UPDATED_EVENT, callback);
    window.removeEventListener('storage', onStorage);
  };
}

// Danh sách khoa / phòng ban
export function useDepartments() {
  return useSyncExternalStore(subscribe, loadDepartments);
}
