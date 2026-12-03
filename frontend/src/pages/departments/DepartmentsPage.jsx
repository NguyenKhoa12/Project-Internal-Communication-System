import { useEffect, useMemo, useState } from 'react';
import { Lock, Pencil, Plus, Search, Trash2, Users } from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import Toast from '@/components/common/Toast';
import { useToast } from '@/hooks/useToast';
import { useDepartments } from '@/hooks/useDepartments';
import { usePreferences } from '@/context/preferences';
import { getManagedDepartment, hasPermission } from '@/services/authService';
import {
  DEPARTMENT_GROUPS,
  createDepartment,
  deleteDepartment,
  PROTECTED_DEPARTMENTS,
  updateDepartment,
} from '@/services/departmentService';
import { loadStaff, STAFF_CACHE_KEY, STAFF_UPDATED_EVENT } from '@/services/staffService';
import { getDepartmentGroupLabel, getDepartmentName } from '@/utils/labels';
import { matchesSearch } from '@/utils/search';

const DEPARTMENT_ERRORS = {
  forbidden: 'deptPage.errorForbidden',
  name_taken: 'deptPage.errorNameTaken',
  department_in_use: 'deptPage.errorInUse',
  invalid_department: 'deptPage.errorCode',
  code_taken: 'deptPage.errorCodeTaken',
  code_required: 'deptPage.errorCodeRequired',
  code_locked: 'deptPage.errorCodeLocked',
  code_exists_on_pbx: 'deptPage.errorCodeOnPbx',
  pbx_admin_only: 'deptPage.errorPbxAdminOnly',
  department_scope: 'deptPage.errorScope',
  department_sip_in_use: 'deptPage.errorSipInUse',
  department_protected: 'deptPage.errorProtected',
};

const CODE_PATTERN = /^\d{3}$/;
const NAME_ORDER = new Intl.Collator('vi', { sensitivity: 'base', numeric: true });

const emptyForm = { name: '', code: '', group: DEPARTMENT_GROUPS[0].id };

// Thông báo sau khi lưu
function savedText(t, saved) {
  return t('deptPage.saved', { name: saved.name });
}

// Thông báo lỗi khi lưu
function errorText(t, e) {
  if (e?.code === 'freepbx_error') return t('deptPage.errorPbx', { message: e.data?.message || '' });
  return t(DEPARTMENT_ERRORS[e?.code] || 'deptPage.errorSave');
}

function DepartmentsPage() {
  const { t } = usePreferences();
  const departments = useDepartments();
  const [staff, setStaff] = useState(loadStaff);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [lockedCode, setLockedCode] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [toast, showToast] = useToast();
  const canManage = hasPermission('staff.manage');
  const managedDept = getManagedDepartment();
  const canAddRemove = canManage && managedDept === null;
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState('all');
  const [pbxFilter, setPbxFilter] = useState('all');

  useEffect(() => {
    const refresh = () => setStaff(loadStaff());
    const onStorage = (e) => {
      if (e.key === STAFF_CACHE_KEY) refresh();
    };
    window.addEventListener(STAFF_UPDATED_EVENT, refresh);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(STAFF_UPDATED_EVENT, refresh);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const staffCount = useMemo(() => {
    const count = {};
    staff.forEach((p) => {
      count[p.department] = (count[p.department] || 0) + 1;
    });
    return count;
  }, [staff]);

  const shownDepartments = useMemo(
    () =>
      departments
        .filter((d) => {
          if (groupFilter !== 'all' && d.group !== groupFilter) return false;
          if (pbxFilter !== 'all' && Boolean(d.code) !== (pbxFilter === 'created')) return false;
          return matchesSearch(search, [getDepartmentName(d.id), d.name, d.code, getDepartmentGroupLabel(d.group)]);
        })
        .sort((a, b) => NAME_ORDER.compare(getDepartmentName(a.id), getDepartmentName(b.id))),
    [departments, search, groupFilter, pbxFilter]
  );

  const clearFilters = () => {
    setSearch('');
    setGroupFilter('all');
    setPbxFilter('all');
  };

  const openAddModal = () => {
    setEditingId(null);
    setLockedCode('');
    setForm(emptyForm);
    setShowModal(true);
  };

  const openEditModal = (dept) => {
    setEditingId(dept.id);
    setLockedCode(dept.code || '');
    setForm({ name: getDepartmentName(dept.id), code: dept.code || '', group: dept.group });
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setEditingId(null);
    setForm(emptyForm);
  };

  const handleSave = async () => {
    if (saving) return;
    const dept = { name: form.name.trim(), code: form.code.trim(), group: form.group };
    if (!dept.name) {
      showToast(t('deptPage.errorName'));
      return;
    }
    if (!dept.code) {
      showToast(t('deptPage.errorCodeRequired'));
      return;
    }
    if (!CODE_PATTERN.test(dept.code)) {
      showToast(t('deptPage.errorCode'));
      return;
    }
    setSaving(true);
    try {
      const { department } = editingId ? await updateDepartment(editingId, dept) : await createDepartment(dept);
      closeModal();
      showToast(savedText(t, department));
    } catch (e) {
      showToast(errorText(t, e));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    setConfirmDeleteId(null);
    const name = getDepartmentName(id);
    try {
      const { pbx } = (await deleteDepartment(id)) || {};
      const params = { name, code: pbx?.extension };
      if (pbx?.state === 'deleted')
        showToast(t(pbx.applied ? 'deptPage.deletedPbx' : 'deptPage.deletedPbxNoApply', params));
      else if (pbx?.state === 'kept') showToast(t('deptPage.deletedKept', params));
      else if (pbx?.state === 'not_found') showToast(t('deptPage.deletedNotFound', params));
      else showToast(t('deptPage.deleted', params));
    } catch (e) {
      showToast(errorText(t, e));
    }
  };

  return (
    <MainLayout>
      <h1 className="visually-hidden">{t('deptPage.title')}</h1>

      <div className="list-toolbar">
        <label className="list-search">
          <Search size={16} aria-hidden="true" />
          <input
            autoComplete="off"
            type="search"
            placeholder={t('common.search')}
            aria-label={t('common.search')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <select
          className="list-select"
          value={groupFilter}
          onChange={(e) => setGroupFilter(e.target.value)}
          aria-label={t('deptPage.group')}
        >
          <option value="all">{t('deptPage.allGroups')}</option>
          {DEPARTMENT_GROUPS.map((group) => (
            <option key={group.id} value={group.id}>
              {getDepartmentGroupLabel(group.id)}
            </option>
          ))}
        </select>
        <select
          className="list-select"
          value={pbxFilter}
          onChange={(e) => setPbxFilter(e.target.value)}
          aria-label={t('deptPage.pbxFilter')}
        >
          <option value="all">{t('deptPage.pbxAll')}</option>
          <option value="created">{t('deptPage.pbxCreated')}</option>
          <option value="missing">{t('deptPage.pbxMissing')}</option>
        </select>
      </div>

      <div className="table-wrapper">
        <table className="data-table">
          <colgroup>
            <col style={{ width: '6%' }} />
            <col style={{ width: '33%' }} />
            <col style={{ width: '9%' }} />
            <col style={{ width: '17%' }} />
            <col style={{ width: '14%' }} />
            <col style={{ width: '21%' }} />
          </colgroup>
          <thead>
            <tr>
              <th className="col-stt">{t('list.no')}</th>
              <th>{t('deptPage.name')}</th>
              <th>{t('deptPage.codeColumn')}</th>
              <th>{t('deptPage.group')}</th>
              <th className="col-num">{t('deptPage.staffCount')}</th>
              <th className="col-actions">
                {canAddRemove && (
                  <button
                    className="table-add-btn"
                    onClick={openAddModal}
                    title={t('deptPage.add')}
                    aria-label={t('deptPage.add')}
                  >
                    <Plus size={18} />
                  </button>
                )}
              </th>
            </tr>
          </thead>
          <tbody>
            {departments.length === 0 && (
              <tr>
                <td colSpan={6} className="empty-row">
                  {t('deptPage.empty')}
                </td>
              </tr>
            )}
            {departments.length > 0 && shownDepartments.length === 0 && (
              <tr>
                <td colSpan={6} className="empty-row">
                  {t('filter.noMatch')}{' '}
                  <button type="button" className="link-btn" onClick={clearFilters}>
                    {t('calls.clearFilters')}
                  </button>
                </td>
              </tr>
            )}
            {shownDepartments.map((d, i) => (
              <tr key={d.id}>
                <td className="col-stt">{i + 1}</td>
                <td title={getDepartmentName(d.id)}>
                  <span className="cell-person-name">{getDepartmentName(d.id)}</span>
                </td>
                <td>{d.code && <span className="cell-code">{d.code}</span>}</td>
                <td>
                  <span className={`cell-tag ${d.group === 'faculty' ? 'purple' : 'blue'}`}>
                    {getDepartmentGroupLabel(d.group)}
                  </span>
                </td>
                <td className="col-num">
                  <span className="cell-count">
                    <Users size={14} aria-hidden="true" />
                    {staffCount[d.id] || 0}
                  </span>
                </td>
                <td className="col-actions">
                  {canAddRemove && (
                    <div className={`row-actions ${confirmDeleteId === d.id ? 'confirming' : ''}`}>
                      {confirmDeleteId === d.id ? (
                        <>
                          <button className="row-confirm-btn danger" onClick={() => handleDelete(d.id)}>
                            {t('common.confirmDelete')}
                          </button>
                          <button className="row-confirm-btn" onClick={() => setConfirmDeleteId(null)}>
                            {t('common.cancel')}
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            className="row-icon-btn"
                            onClick={() => openEditModal(d)}
                            title={t('common.edit')}
                            aria-label={`${t('common.edit')}: ${getDepartmentName(d.id)}`}
                          >
                            <Pencil size={16} />
                          </button>
                          {canAddRemove && PROTECTED_DEPARTMENTS.includes(d.id) && (
                            <span
                              className="row-icon-btn locked"
                              title={t('deptPage.protected')}
                              aria-label={t('deptPage.protected')}
                            >
                              <Lock size={16} />
                            </span>
                          )}
                          {canAddRemove && !PROTECTED_DEPARTMENTS.includes(d.id) && (
                            <button
                              className="row-icon-btn danger"
                              onClick={() => setConfirmDeleteId(d.id)}
                              title={t('common.delete')}
                              aria-label={`${t('common.delete')}: ${getDepartmentName(d.id)}`}
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showModal && (
        <div className="modal-overlay" onClick={closeModal}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <h3>{editingId ? t('deptPage.editTitle') : t('deptPage.addTitle')}</h3>

            <label>{t('deptPage.name')}</label>
            <input
              autoComplete="off"
              type="text"
              maxLength={100}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              autoFocus
            />

            <label>{t('deptPage.code')}</label>
            <input
              autoComplete="off"
              type="text"
              inputMode="numeric"
              maxLength={3}
              value={form.code}
              readOnly={Boolean(lockedCode)}
              onChange={(e) => setForm({ ...form, code: e.target.value.replace(/\D/g, '') })}
            />
            {lockedCode && <p className="modal-hint">{t('deptPage.codeLockedHint')}</p>}

            <label>{t('deptPage.group')}</label>
            <select value={form.group} onChange={(e) => setForm({ ...form, group: e.target.value })}>
              {DEPARTMENT_GROUPS.map((group) => (
                <option key={group.id} value={group.id}>
                  {getDepartmentGroupLabel(group.id)}
                </option>
              ))}
            </select>

            <div className="modal-actions">
              <button className="secondary-btn" onClick={closeModal}>
                {t('common.cancel')}
              </button>
              <button className="primary-btn" onClick={handleSave} disabled={saving}>
                {t('common.save')}
              </button>
            </div>
          </div>
        </div>
      )}

      <Toast message={toast} />
    </MainLayout>
  );
}

export default DepartmentsPage;
