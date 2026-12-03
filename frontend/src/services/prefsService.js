import { api } from '@/api/client';
import { createStore } from '@/utils/storage';

export const PREFS_UPDATED_EVENT = 'prefs-updated';

const store = createStore(PREFS_UPDATED_EVENT, {});

export function getPref(key, fallback) {
  return store.get()[key] ?? fallback;
}

// Lưu cài đặt
export function setPref(key, value) {
  store.set({ ...store.get(), [key]: value });
  return api(`/prefs/${key}`, { method: 'PUT', body: { value } });
}

// Áp dụng cài đặt từ server
export function applyPref(key, value) {
  store.set({ ...store.get(), [key]: value });
}

export async function refreshPrefs() {
  const { data } = await api('/prefs');
  store.sync(data);
  return data;
}
