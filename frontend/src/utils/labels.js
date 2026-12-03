import { t, tOr } from '@/i18n';
import { DEPARTMENT_GROUPS, getDepartmentById, hasDefaultName } from '@/services/departmentService';
import { STAFF_STATUSES } from '@/services/staffService';
import { ROLES } from '@/data/accounts';
import { isTitlePosition } from '@/services/positionService';

const STAFF_STATUS_KEYS = {
  [STAFF_STATUSES[0]]: 'staffStatus.active',
  [STAFF_STATUSES[1]]: 'staffStatus.leave',
};

export function getStaffStatusLabel(status) {
  return STAFF_STATUS_KEYS[status] ? tOr(STAFF_STATUS_KEYS[status], status) : status;
}

// Trạng thái hiển thị của nhân viên
export function getPresenceLabel(person, online) {
  if (online) return t('presence.online');
  return person?.status === STAFF_STATUSES[1] ? getStaffStatusLabel(person.status) : t('presence.offline');
}

export function getDepartmentName(id) {
  const dept = getDepartmentById(id);
  if (!dept) return t('dept.unassigned');
  return hasDefaultName(dept) ? tOr(`dept.${dept.id}`, dept.name) : dept.name;
}

export function getDepartmentGroupLabel(groupId) {
  const group = DEPARTMENT_GROUPS.find((g) => g.id === groupId);
  return group ? tOr(`deptGroup.${group.id}`, group.label) : '';
}

export function getCategoryLabel(categoryId) {
  return tOr(`newsCat.${categoryId}`, t('newsCat.general'));
}

export function getTargetLabel(noti) {
  switch (noti.targetType) {
    case 'all':
      return t('target.all');
    case 'department':
      return getDepartmentName(noti.targetValue);
    case 'staff':
      return t('target.staff');
    case 'group':
      return t('target.group');
    default:
      return '';
  }
}

export function getRoleName(roleId) {
  return t(`role.${roleId}`);
}

const ROLE_IDS = new Set(ROLES.map((r) => r.id));
const LEGACY_ROLE_IDS = new Set(['staff']);

export function isRolePosition(position) {
  return ROLE_IDS.has(position);
}

export function getPositionLabel(position) {
  if (isRolePosition(position) || LEGACY_ROLE_IDS.has(position)) return getRoleName(position);
  if (isTitlePosition(position)) return t(`position.${position}`);
  return position || '';
}

export function getRoleDescription(roleId) {
  return t(`role.${roleId}.desc`);
}

export function getPermissionLabel(permissionId) {
  return t(`perm.${permissionId}`);
}

export function getPermissionGroupLabel(groupId) {
  return t(`permGroup.${groupId}`);
}
