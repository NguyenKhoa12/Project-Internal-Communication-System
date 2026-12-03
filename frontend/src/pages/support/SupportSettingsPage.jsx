import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, FolderPlus, Pencil, Plus } from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import Toast from '@/components/common/Toast';
import { usePreferences } from '@/context/preferences';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useToast } from '@/hooks/useToast';
import {
  APPROVER_ROLES,
  HANDLER_ROLES,
  PRIORITIES,
  refreshSupportRequests,
  saveRequestGroup,
  saveRequestType,
} from '@/services/supportRequestService';
import { GroupIcon, RequestPriority } from './requestShared';
import { SUPPORT_HOME_PATH, unitName, useRequestData } from './requestUtils';
import './SupportDesk.css';

const ERROR_KEYS = {
  name_required: 'reqSettings.errorName',
  invalid_group: 'reqSettings.errorGroup',
  invalid_handler: 'reqSettings.errorHandler',
  invalid_approver: 'reqSettings.errorApprover',
};

// Thêm / sửa loại yêu cầu
function TypeModal({ initial, groups, onClose, onSaved }) {
  const { t } = usePreferences();
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const update = (fields) => setForm((prev) => ({ ...prev, ...fields }));

  const submit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setError(t('reqSettings.errorName'));
      return;
    }
    setSaving(true);
    setError('');
    try {
      await saveRequestType(form);
      onSaved(form.id ? t('reqSettings.typeSaved') : t('reqSettings.typeAdded'));
    } catch (err) {
      setError(t(ERROR_KEYS[err?.code] || 'reqSettings.errorSave'));
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <form className="modal-box rq-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h3>{form.id ? t('reqSettings.editType') : t('reqSettings.addType')}</h3>

        <label htmlFor="rq-type-name">{t('reqSettings.field.name')}</label>
        <input
          autoComplete="off"
          id="rq-type-name"
          value={form.name}
          maxLength={120}
          onChange={(e) => update({ name: e.target.value })}
          autoFocus
        />

        <label htmlFor="rq-type-desc">{t('reqSettings.field.description')}</label>
        <input
          autoComplete="off"
          id="rq-type-desc"
          value={form.description}
          maxLength={300}
          onChange={(e) => update({ description: e.target.value })}
        />

        <div className="rq-modal-row">
          <div>
            <label htmlFor="rq-type-group">{t('reqSettings.field.group')}</label>
            <select id="rq-type-group" value={form.groupId} onChange={(e) => update({ groupId: e.target.value })}>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="rq-type-priority">{t('reqSettings.field.priority')}</label>
            <select
              id="rq-type-priority"
              value={form.defaultPriority}
              onChange={(e) => update({ defaultPriority: e.target.value })}
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {t(`req.priority.${p}`)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="rq-modal-row">
          <div>
            <label htmlFor="rq-type-handler">{t('reqSettings.field.handler')}</label>
            <select
              id="rq-type-handler"
              value={form.handlerRole}
              onChange={(e) =>
                update({
                  handlerRole: e.target.value,
                  approverRole: form.approverRole === e.target.value ? '' : form.approverRole,
                })
              }
            >
              {HANDLER_ROLES.map((role) => (
                <option key={role} value={role}>
                  {unitName(t, role)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="rq-type-approver">{t('reqSettings.field.approver')}</label>
            <select
              id="rq-type-approver"
              value={form.approverRole || ''}
              onChange={(e) => update({ approverRole: e.target.value })}
            >
              <option value="">{t('reqSettings.noApproval')}</option>
              {APPROVER_ROLES.filter((role) => role !== form.handlerRole).map((role) => (
                <option key={role} value={role}>
                  {unitName(t, role)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <p className="modal-hint">{t('reqSettings.routeHint')}</p>

        <label htmlFor="rq-type-template">{t('reqSettings.field.template')}</label>
        <textarea
          id="rq-type-template"
          rows={5}
          value={form.template}
          maxLength={2000}
          onChange={(e) => update({ template: e.target.value })}
          placeholder={t('reqSettings.templatePlaceholder')}
        />
        <p className="modal-hint">{t('reqSettings.templateHint')}</p>

        <label className="rq-check">
          <input type="checkbox" checked={form.common} onChange={(e) => update({ common: e.target.checked })} />
          <span>{t('reqSettings.field.common')}</span>
        </label>
        <label className="rq-check">
          <input type="checkbox" checked={form.active} onChange={(e) => update({ active: e.target.checked })} />
          <span>{t('reqSettings.field.active')}</span>
        </label>

        {error && <div className="rq-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="secondary-btn" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="primary-btn" disabled={saving}>
            {t('common.save')}
          </button>
        </div>
      </form>
    </div>
  );
}

// Thêm / đổi tên nhóm
function GroupModal({ initial, onClose, onSaved }) {
  const { t } = usePreferences();
  const [name, setName] = useState(initial.name);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError(t('reqSettings.errorName'));
      return;
    }
    setSaving(true);
    try {
      await saveRequestGroup({ ...initial, name });
      onSaved(initial.id ? t('reqSettings.groupSaved') : t('reqSettings.groupAdded'));
    } catch (err) {
      setError(t(ERROR_KEYS[err?.code] || 'reqSettings.errorSave'));
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <form className="modal-box" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h3>{initial.id ? t('reqSettings.renameGroup') : t('reqSettings.addGroup')}</h3>
        <label htmlFor="rq-group-name">{t('reqSettings.field.groupName')}</label>
        <input
          autoComplete="off"
          id="rq-group-name"
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />
        {error && <div className="rq-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="secondary-btn" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="primary-btn" disabled={saving}>
            {t('common.save')}
          </button>
        </div>
      </form>
    </div>
  );
}

// Trang cấu hình danh mục yêu cầu hỗ trợ
function SupportSettingsPage() {
  const { t } = usePreferences();
  const user = useCurrentUser();
  const navigate = useNavigate();
  const { catalog } = useRequestData();
  const [editingType, setEditingType] = useState(null);
  const [editingGroup, setEditingGroup] = useState(null);
  const [toast, showToast] = useToast();

  useEffect(() => {
    refreshSupportRequests().catch(() => {});
  }, []);

  const newType = (groupId) => ({
    groupId: groupId || catalog.groups[0]?.id || '',
    name: '',
    description: '',
    template: '',
    handlerRole: 'support',
    approverRole: '',
    defaultPriority: 'normal',
    common: false,
    active: true,
  });

  const saved = (message) => {
    setEditingType(null);
    setEditingGroup(null);
    showToast(message);
  };

  return (
    <MainLayout>
      <div className="rq-page rq-settings">
        <h1 className="visually-hidden">{t('reqSettings.title')}</h1>
        <button type="button" className="rq-back" onClick={() => navigate(SUPPORT_HOME_PATH)}>
          <ArrowLeft size={16} aria-hidden="true" />
          {t('req.backToList')}
        </button>

        {!user.isAdmin ? (
          <div className="rq-card rq-placeholder">{t('reqSettings.adminOnly')}</div>
        ) : (
          <>
            <header className="rq-settings-head">
              <div>
                <h2 className="rq-serif-title">{t('reqSettings.title')}</h2>
                <p className="rq-muted">{t('reqSettings.intro')}</p>
              </div>
              <div className="rq-settings-buttons">
                <button type="button" className="secondary-btn" onClick={() => setEditingGroup({ name: '' })}>
                  <FolderPlus size={16} aria-hidden="true" />
                  {t('reqSettings.addGroup')}
                </button>
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => setEditingType(newType())}
                  disabled={!catalog.groups.length}
                >
                  <Plus size={16} aria-hidden="true" />
                  {t('reqSettings.addType')}
                </button>
              </div>
            </header>

            {catalog.groups.map((group) => {
              const types = catalog.types.filter((type) => type.groupId === group.id);
              return (
                <section key={group.id} className="rq-card rq-settings-group">
                  <header className="rq-settings-group-head">
                    <span className="rq-group-tile">
                      <GroupIcon groupId={group.id} size={18} />
                    </span>
                    <h3>{group.name}</h3>
                    <span className="rq-muted">{t('reqSettings.typeCount', { count: types.length })}</span>
                    <button
                      type="button"
                      className="row-icon-btn"
                      onClick={() => setEditingGroup(group)}
                      title={t('reqSettings.renameGroup')}
                      aria-label={`${t('reqSettings.renameGroup')}: ${group.name}`}
                    >
                      <Pencil size={16} />
                    </button>
                    <button type="button" className="link-btn" onClick={() => setEditingType(newType(group.id))}>
                      {t('reqSettings.addTypeHere')}
                    </button>
                  </header>
                  <div className="table-wrapper rq-settings-table">
                    <table className="data-table">
                      <colgroup>
                        <col />
                        <col className="rq-col-unit" />
                        <col className="rq-col-unit" />
                        <col className="rq-col-priority" />
                        <col className="rq-col-common" />
                        <col className="rq-col-state" />
                        <col className="rq-col-edit" />
                      </colgroup>
                      <thead>
                        <tr>
                          <th>{t('reqSettings.col.type')}</th>
                          <th>{t('reqSettings.col.handler')}</th>
                          <th>{t('reqSettings.col.approver')}</th>
                          <th>{t('reqSettings.col.priority')}</th>
                          <th>{t('reqSettings.col.common')}</th>
                          <th>{t('reqSettings.col.state')}</th>
                          <th className="col-actions">
                            <span className="visually-hidden">{t('reqSettings.col.edit')}</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {types.length === 0 && (
                          <tr>
                            <td colSpan={7} className="empty-row">
                              {t('reqSettings.emptyGroup')}
                            </td>
                          </tr>
                        )}
                        {types.map((type) => (
                          <tr key={type.id} className={type.active ? '' : 'rq-row-hidden'}>
                            <td>
                              <span className="rq-row-title">{type.name}</span>
                              {type.description && <span className="rq-cell-sub">{type.description}</span>}
                            </td>
                            <td className="rq-cell-wrap">{unitName(t, type.handlerRole)}</td>
                            <td className="rq-cell-wrap">
                              {type.approverRole ? (
                                unitName(t, type.approverRole)
                              ) : (
                                <span className="rq-muted">{t('reqSettings.noApproval')}</span>
                              )}
                            </td>
                            <td>
                              <RequestPriority priority={type.defaultPriority} />
                            </td>
                            <td>
                              {type.common ? (
                                t('reqSettings.yes')
                              ) : (
                                <span className="rq-muted">{t('reqSettings.no')}</span>
                              )}
                            </td>
                            <td>
                              <span className={`status-badge ${type.active ? 'active' : 'inactive'}`}>
                                {type.active ? t('reqSettings.active') : t('reqSettings.hidden')}
                              </span>
                            </td>
                            <td className="col-actions">
                              <button
                                type="button"
                                className="row-icon-btn"
                                onClick={() => setEditingType({ ...type, approverRole: type.approverRole || '' })}
                                title={t('reqSettings.editType')}
                                aria-label={`${t('reqSettings.editType')}: ${type.name}`}
                              >
                                <Pencil size={16} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              );
            })}
          </>
        )}
      </div>

      {editingType && (
        <TypeModal initial={editingType} groups={catalog.groups} onClose={() => setEditingType(null)} onSaved={saved} />
      )}
      {editingGroup && <GroupModal initial={editingGroup} onClose={() => setEditingGroup(null)} onSaved={saved} />}
      <Toast message={toast} />
    </MainLayout>
  );
}

export default SupportSettingsPage;
