import { useSyncExternalStore } from 'react';
import { getSessionUser, SESSION_CHANGED_EVENT } from '@/services/authService';
import { CHAT_UPDATED_EVENT, getTotalUnread } from '@/services/chatService';

function subscribe(callback) {
  window.addEventListener(CHAT_UPDATED_EVENT, callback);
  window.addEventListener(SESSION_CHANGED_EVENT, callback);
  return () => {
    window.removeEventListener(CHAT_UPDATED_EVENT, callback);
    window.removeEventListener(SESSION_CHANGED_EVENT, callback);
  };
}

// Số tin nhắn chưa đọc
export function useChatUnread() {
  return useSyncExternalStore(subscribe, () => getTotalUnread(getSessionUser().extension));
}
