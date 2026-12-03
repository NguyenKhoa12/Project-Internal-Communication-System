import { useMemo, useSyncExternalStore } from 'react';
import { loadOnline, PRESENCE_UPDATED_EVENT } from '@/services/presenceService';

function subscribe(callback) {
  window.addEventListener(PRESENCE_UPDATED_EVENT, callback);
  return () => window.removeEventListener(PRESENCE_UPDATED_EVENT, callback);
}

// Danh sách người đang đăng nhập
export function usePresence() {
  const list = useSyncExternalStore(subscribe, loadOnline);
  return useMemo(() => new Set(list), [list]);
}
