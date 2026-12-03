import { api } from '@/api/client';
import { onRealtime } from '@/api/realtime';
import { createStore } from '@/utils/storage';

export const SCHEDULE_UPDATED_EVENT = 'schedule-updated';

const store = createStore(SCHEDULE_UPDATED_EVENT, {});

export function loadScheduleEvents() {
  return store.get();
}

export async function refreshSchedule() {
  const { data } = await api('/schedule');
  store.sync(data);
}

onRealtime('schedule:changed', () => refreshSchedule().catch(() => {}));

// Lưu sự kiện
export async function setScheduleEvent(slot, title) {
  const clean = title.trim();
  await api(`/schedule/${encodeURIComponent(slot)}`, { method: 'PUT', body: { title: clean } });
  const next = { ...store.get() };
  if (clean) next[slot] = { title: clean };
  else delete next[slot];
  store.set(next);
}
