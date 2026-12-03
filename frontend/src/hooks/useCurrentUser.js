import { useEffect, useState } from 'react';
import { SESSION_CHANGED_EVENT } from '@/services/authService';
import { STAFF_UPDATED_EVENT } from '@/services/staffService';
import { getCurrentUser } from '@/utils/currentUser';

// Người đang đăng nhập
export function useCurrentUser() {
  const [user, setUser] = useState(getCurrentUser);

  useEffect(() => {
    const refresh = () => setUser(getCurrentUser());
    window.addEventListener(STAFF_UPDATED_EVENT, refresh);
    window.addEventListener(SESSION_CHANGED_EVENT, refresh);
    return () => {
      window.removeEventListener(STAFF_UPDATED_EVENT, refresh);
      window.removeEventListener(SESSION_CHANGED_EVENT, refresh);
    };
  }, []);

  return user;
}
