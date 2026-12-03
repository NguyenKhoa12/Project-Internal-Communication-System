import { useSyncExternalStore } from 'react';
import { SESSION_CHANGED_EVENT } from '@/services/authService';
import { CHAT_FILE_MAX_MB, isBlockedFileName } from '@/services/chatService';
import { FILES_PER_SEND, getCatalog, getRequests, REQUESTS_UPDATED_EVENT } from '@/services/supportRequestService';

export const SUPPORT_HOME_PATH = '/support';
export const SUPPORT_NEW_PATH = '/support/new';
export const SUPPORT_SETTINGS_PATH = '/support/settings';
export const requestPath = (id) => `/support/requests/${id}`;

export function subscribeRequests(callback) {
  window.addEventListener(REQUESTS_UPDATED_EVENT, callback);
  window.addEventListener(SESSION_CHANGED_EVENT, callback);
  return () => {
    window.removeEventListener(REQUESTS_UPDATED_EVENT, callback);
    window.removeEventListener(SESSION_CHANGED_EVENT, callback);
  };
}

// Danh mục và các yêu cầu mình xem được
export function useRequestData() {
  const requests = useSyncExternalStore(subscribeRequests, getRequests);
  const catalog = useSyncExternalStore(subscribeRequests, getCatalog);
  return { requests, catalog };
}

// Tên bộ phận tiếp nhận / người phê duyệt theo vai trò
export const unitName = (t, role) => (role ? t(`req.unit.${role}`) : '');

export const groupName = (catalog, id) => catalog.groups.find((g) => g.id === id)?.name || '';

// Thêm tệp người dùng vừa chọn vào danh sách chờ gửi
export function addPendingFiles(current, picked) {
  const files = [...current];
  let error = '';
  [...picked].forEach((file) => {
    if (isBlockedFileName(file.name)) error = 'req.fileBlocked';
    else if (file.size > CHAT_FILE_MAX_MB * 1024 * 1024) error = 'req.fileTooLarge';
    else if (!file.size) error = 'req.fileEmpty';
    else if (files.length >= FILES_PER_SEND) error = 'req.fileTooMany';
    else files.push(file);
  });
  return { files, error };
}

// Khóa i18n cho lỗi của yêu cầu
export function requestErrorKey(err, fallback = 'req.errorSend') {
  const keys = {
    invalid_type: 'req.errorType',
    empty_content: 'req.errorContent',
    empty_comment: 'req.errorComment',
    note_required: 'req.errorNote',
    request_closed: 'req.errorClosed',
    invalid_status: 'req.errorStale',
    forbidden: 'req.errorForbidden',
    not_found: 'req.errorNotFound',
    invalid_assignee: 'req.errorAssignee',
    too_many_files: 'req.fileTooMany',
    blocked_type: 'req.fileBlocked',
    rate_limited: 'req.errorTooMany',
    network: 'req.errorNetwork',
  };
  if (err?.status === 429) return 'req.errorTooMany';
  return keys[err?.code] || fallback;
}
