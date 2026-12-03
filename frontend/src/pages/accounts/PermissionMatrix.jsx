import { Fragment, useState } from 'react';
import { Check, ChevronRight, Minus, RotateCcw, Search, Undo2 } from 'lucide-react';
import { usePreferences } from '@/context/preferences';
import {
  PERMISSIONS,
  PERMISSION_GROUPS,
  ROLES,
  isRoleBoundPermission,
  roleHasBoundPermission,
} from '@/services/accountService';
import { getPermissionGroupLabel, getPermissionLabel, getRoleName } from '@/utils/labels';

// Trạng thái một ô
function cellState(roleId, permId, perms) {
  if (roleId === 'admin') return { checked: true, locked: true, reason: 'admin' };
  if (isRoleBoundPermission(permId)) {
    return { checked: roleHasBoundPermission(roleId, permId), locked: true, reason: 'bound' };
  }
  return { checked: (perms[roleId] || []).includes(permId), locked: false, reason: null };
}

const has = (perms, roleId, permId) => (perms[roleId] || []).includes(permId);

export default function PermissionMatrix({ draftPerms, rolePerms, setDraftPerms, canEdit, saving, onSave, onRestore }) {
  const { t } = usePreferences();
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [search, setSearch] = useState('');

  const keyword = search.trim().toLowerCase();
  const groups = PERMISSION_GROUPS.map((group) => ({
    id: group,
    perms: PERMISSIONS.filter(
      (p) => p.group === group && (!keyword || `${getPermissionLabel(p.id)} ${p.id}`.toLowerCase().includes(keyword))
    ),
  })).filter((g) => g.perms.length > 0);

  // Ô đã đổi so với bản đã lưu
  const isChanged = (roleId, permId) =>
    roleId !== 'admin' &&
    !isRoleBoundPermission(permId) &&
    has(draftPerms, roleId, permId) !== has(rolePerms, roleId, permId);
  const changes = ROLES.reduce((sum, r) => sum + PERMISSIONS.filter((p) => isChanged(r.id, p.id)).length, 0);

  const toggle = (roleId, permId) => {
    setDraftPerms((prev) => {
      const current = prev[roleId] || [];
      return {
        ...prev,
        [roleId]: current.includes(permId) ? current.filter((p) => p !== permId) : [...current, permId],
      };
    });
  };

  // Bật / tắt cả nhóm cho một vai trò
  const toggleGroup = (roleId, groupId) => {
    const editable = PERMISSIONS.filter((p) => p.group === groupId && !isRoleBoundPermission(p.id)).map((p) => p.id);
    setDraftPerms((prev) => {
      const current = prev[roleId] || [];
      const allOn = editable.every((id) => current.includes(id));
      const next = allOn ? current.filter((id) => !editable.includes(id)) : [...new Set([...current, ...editable])];
      return { ...prev, [roleId]: next };
    });
  };

  const groupState = (roleId, groupId) => {
    const perms = PERMISSIONS.filter((p) => p.group === groupId);
    const on = perms.filter((p) => cellState(roleId, p.id, draftPerms).checked).length;
    const editable = roleId !== 'admin' && perms.some((p) => !isRoleBoundPermission(p.id));
    return { all: on === perms.length, some: on > 0 && on < perms.length, editable };
  };

  const toggleCollapsed = (groupId) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  return (
    <div className="pm-card">
      <div className="pm-toolbar">
        <div className="pm-heading">
          <h3>{t('acc.matrixTitle')}</h3>
          <p>{t('acc.matrixHint')}</p>
        </div>
        <div className="pm-tools">
          <label className="pm-search">
            <Search size={15} />
            <input
              autoComplete="off"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('acc.matrixSearch')}
            />
          </label>
          {canEdit && (
            <button type="button" className="secondary-btn acc-btn-icon" onClick={onRestore} disabled={saving}>
              <RotateCcw size={15} /> {t('acc.restoreDefaults')}
            </button>
          )}
        </div>
        <div className="pm-legend">
          <span>
            <span className="pm-box on" aria-hidden="true">
              <Check size={12} strokeWidth={3} />
            </span>
            {t('acc.legendOn')}
          </span>
          <span>
            <span className="pm-box on locked" aria-hidden="true">
              <Check size={12} strokeWidth={3} />
            </span>
            {t('acc.legendLocked')}
          </span>
          {canEdit && (
            <span>
              <span className="pm-changed-mark" aria-hidden="true" />
              {t('acc.legendChanged')}
            </span>
          )}
        </div>
      </div>

      <div className="pm-scroll">
        <table className="pm-table">
          <thead>
            <tr>
              <th className="pm-corner">{t('acc.feature')}</th>
              {ROLES.map((r) => (
                <th key={r.id} className="pm-role">
                  <span className="pm-role-name">{getRoleName(r.id)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.length === 0 && (
              <tr>
                <td className="pm-empty" colSpan={ROLES.length + 1}>
                  {t('acc.noPermMatch')}
                </td>
              </tr>
            )}
            {groups.map((group) => {
              const open = keyword || !collapsed.has(group.id);
              return (
                <Fragment key={group.id}>
                  <tr className={`pm-group ${open ? 'open' : ''}`}>
                    <th scope="rowgroup" className="pm-group-label">
                      <button
                        type="button"
                        className="pm-group-toggle"
                        onClick={() => toggleCollapsed(group.id)}
                        aria-expanded={Boolean(open)}
                      >
                        <ChevronRight size={16} className="pm-chevron" />
                        <span className="pm-group-name">{getPermissionGroupLabel(group.id)}</span>
                        <span className="pm-group-count">{t('acc.groupPermCount', { count: group.perms.length })}</span>
                      </button>
                    </th>
                    {ROLES.map((r) => {
                      const state = groupState(r.id, group.id);
                      const editable = canEdit && state.editable;
                      return (
                        <td key={r.id}>
                          <button
                            type="button"
                            className={`pm-box pm-box-group ${state.all ? 'on' : ''} ${state.some ? 'some' : ''} ${editable ? '' : 'locked'}`}
                            onClick={() => editable && toggleGroup(r.id, group.id)}
                            disabled={!editable}
                            title={editable ? t('acc.toggleGroup', { role: getRoleName(r.id) }) : undefined}
                            aria-label={t('acc.toggleGroup', { role: getRoleName(r.id) })}
                          >
                            {state.all && <Check size={12} strokeWidth={3} />}
                            {state.some && <Minus size={12} strokeWidth={3} />}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                  {open &&
                    group.perms.map((perm) => (
                      <tr key={perm.id} className="pm-row">
                        <th scope="row" className="pm-perm">
                          <span className="pm-perm-label">{getPermissionLabel(perm.id)}</span>
                        </th>
                        {ROLES.map((r) => {
                          const { checked, locked, reason } = cellState(r.id, perm.id, draftPerms);
                          const changed = isChanged(r.id, perm.id);
                          const disabled = locked || !canEdit;
                          let title;
                          if (reason === 'admin') title = t('acc.adminAllPerms');
                          else if (reason === 'bound') title = t('acc.roleBoundPerm');
                          else if (changed) title = t('acc.legendChanged');
                          return (
                            <td key={r.id} className={changed ? 'changed' : undefined}>
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={checked}
                                className={`pm-box ${checked ? 'on' : ''} ${locked ? 'locked' : ''}`}
                                onClick={() => !disabled && toggle(r.id, perm.id)}
                                disabled={disabled}
                                title={title}
                                aria-label={`${getRoleName(r.id)}: ${getPermissionLabel(perm.id)}`}
                              >
                                {checked && <Check size={12} strokeWidth={3} />}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {canEdit && changes > 0 && (
        <div className="pm-savebar" role="status">
          <span className="pm-savebar-text">{t('acc.changesCount', { count: changes })}</span>
          <div className="pm-savebar-actions">
            <button
              type="button"
              className="secondary-btn acc-btn-icon"
              onClick={() => setDraftPerms(rolePerms)}
              disabled={saving}
            >
              <Undo2 size={15} /> {t('acc.undoChanges')}
            </button>
            <button type="button" className="primary-btn" onClick={onSave} disabled={saving}>
              {t('acc.saveChanges')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
