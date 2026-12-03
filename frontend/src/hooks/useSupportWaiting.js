import { useSyncExternalStore } from 'react';
import { SESSION_CHANGED_EVENT } from '@/services/authService';
import { countRequestsForAgent, SUPPORT_UPDATED_EVENT } from '@/services/supportService';
import { countRequestsNeedingMe, REQUESTS_UPDATED_EVENT } from '@/services/supportRequestService';

function subscribe(callback) {
  window.addEventListener(SUPPORT_UPDATED_EVENT, callback);
  window.addEventListener(REQUESTS_UPDATED_EVENT, callback);
  window.addEventListener(SESSION_CHANGED_EVENT, callback);
  return () => {
    window.removeEventListener(SUPPORT_UPDATED_EVENT, callback);
    window.removeEventListener(REQUESTS_UPDATED_EVENT, callback);
    window.removeEventListener(SESSION_CHANGED_EVENT, callback);
  };
}

// Số tin hỗ trợ đang chờ nhân viên hỗ trợ trả lời
export function useSupportRequestsWaiting() {
  return useSyncExternalStore(subscribe, () => countRequestsForAgent());
}

// Số yêu cầu hỗ trợ cần mình làm ngay
export function useRequestsNeedingMe() {
  return useSyncExternalStore(subscribe, () => countRequestsNeedingMe());
}

// Chấm đỏ trên menu Hỗ trợ
export function useSupportWaiting() {
  return useSupportRequestsWaiting() + useRequestsNeedingMe();
}
