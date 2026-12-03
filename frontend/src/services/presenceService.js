import { api } from '@/api/client';
import { createStore } from '@/utils/storage';

export const PRESENCE_UPDATED_EVENT = 'presence-updated';

const store = createStore(PRESENCE_UPDATED_EVENT, []);

// Cập nhật trạng thái đăng nhập
export async function refreshPresence() {
  const { data } = await api('/presence');
  store.sync(data);
}

export function loadOnline() {
  return store.get();
}
