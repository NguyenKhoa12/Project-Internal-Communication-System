import { getSessionUser } from '@/services/authService';
import { loadSipConfig } from '@/services/settingsService';
import { loadStaff } from '@/services/staffService';
import { t } from '@/i18n';

// Người đang đăng nhập
export function getCurrentUser() {
  const user = getSessionUser();
  return { ...user, name: user.name || t('common.user') };
}

// Các số máy của chính người đang đăng nhập
export function getOwnNumbers(user = getSessionUser(), staffList = loadStaff()) {
  const staff = user.staffId != null ? staffList.find((p) => String(p.id) === String(user.staffId)) : null;
  let softphone = '';
  try {
    softphone = loadSipConfig(user.extension, user.sipExtension)?.sipExtension || '';
  } catch {
    softphone = '';
  }
  return new Set(
    [user.sipExtension, user.extension, staff?.extension, softphone]
      .map((value) => String(value ?? '').trim())
      .filter((value) => /^[0-9*#+]+$/.test(value))
  );
}

// Số này là số của chính mình
export function isOwnNumber(number) {
  return getOwnNumbers().has(String(number ?? '').trim());
}
