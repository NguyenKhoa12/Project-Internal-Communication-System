import { useEffect, useSyncExternalStore } from 'react';
import {
  getUnreadVoicemails,
  isUnreadVoicemailsLoaded,
  refreshUnreadVoicemails,
  VOICEMAIL_UNREAD_EVENT,
} from '@/services/voicemailService';

function subscribe(callback) {
  window.addEventListener(VOICEMAIL_UNREAD_EVENT, callback);
  return () => window.removeEventListener(VOICEMAIL_UNREAD_EVENT, callback);
}

// Số lời nhắn chưa nghe trong Hộp thư thoại đến
export function useVoicemailUnread() {
  useEffect(() => {
    if (!isUnreadVoicemailsLoaded()) refreshUnreadVoicemails().catch(() => {});
  }, []);
  return useSyncExternalStore(subscribe, getUnreadVoicemails);
}
