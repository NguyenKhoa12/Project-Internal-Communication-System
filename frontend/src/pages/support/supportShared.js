import { SUPPORT_UPDATED_EVENT } from '@/services/supportService';

export const SUPPORT_INBOX_PATH = '/support/inbox';

// Theo dõi kho dữ liệu hỗ trợ
export function subscribeSupport(callback) {
  window.addEventListener(SUPPORT_UPDATED_EVENT, callback);
  return () => window.removeEventListener(SUPPORT_UPDATED_EVENT, callback);
}
