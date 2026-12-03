import { useEffect, useState } from 'react';
import { getSessionUser, SESSION_CHANGED_EVENT } from '@/services/authService';
import { CONF_UPDATED_EVENT, getUnseenInvites } from '@/services/conferenceService';
import { PREFS_UPDATED_EVENT } from '@/services/prefsService';

const EVENTS = [CONF_UPDATED_EVENT, PREFS_UPDATED_EVENT, SESSION_CHANGED_EVENT];
const TICK_MS = 30 * 1000;

function readInvites() {
  return getUnseenInvites(getSessionUser());
}

// Lời mời họp mà người đang đăng nhập chưa xem
export function useConferenceInvites() {
  const [invites, setInvites] = useState(readInvites);

  useEffect(() => {
    const refresh = () => setInvites(readInvites());
    EVENTS.forEach((name) => window.addEventListener(name, refresh));
    const timer = setInterval(refresh, TICK_MS);
    return () => {
      EVENTS.forEach((name) => window.removeEventListener(name, refresh));
      clearInterval(timer);
    };
  }, []);

  return invites;
}
