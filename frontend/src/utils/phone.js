import { findStaffByExtension } from '@/services/staffService';
import { getDepartmentName } from './labels';

const PHONE_PATTERN = /^\+?[\d\s.-]{8,20}$/;

// Kiểm tra số điện thoại
export function isValidPhone(phone) {
  const digits = phone.replace(/\D/g, '');
  return PHONE_PATTERN.test(phone) && digits.length >= 8 && digits.length <= 15;
}

// Người ở đầu dây bên kia
export function getCallPeer(peer) {
  const number = peer?.number || '';
  const staff = findStaffByExtension(number);
  return {
    number,
    extension: staff?.extension || '',
    name: staff?.name || peer?.name || number,
  };
}

// Tên hiển thị của máy nhánh
export function getExtensionLabel(number) {
  if (!number) return '';
  const staff = findStaffByExtension(String(number));
  if (staff) {
    const deptName = getDepartmentName(staff.department);
    return `${deptName} (${number})`;
  }
  return String(number);
}
