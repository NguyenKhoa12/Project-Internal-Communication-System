import { useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import Toast from '@/components/common/Toast';
import { useToast } from '@/hooks/useToast';
import { DEPARTMENT_GROUPS } from '@/services/departmentService';
import { ALL_POSITIONS, defaultPositionFor, isPositionAllowed, takenPositions } from '@/services/positionService';
import { getManagedDepartment, hasPermission, inManagedScope } from '@/services/authService';
import {
  createStaffMember,
  deleteStaffMember,
  loadStaff,
  STAFF_CACHE_KEY,
  STAFF_UPDATED_EVENT,
  updateStaffMember,
} from '@/services/staffService';
import { getDepartmentGroupLabel, getDepartmentName, getPositionLabel, getPresenceLabel } from '@/utils/labels';
import { matchesSearch } from '@/utils/search';
import { isValidPhone } from '@/utils/phone';
import CallButton from '@/components/common/CallButton';
import PositionSelect from '@/components/common/PositionSelect';
import { usePreferences } from '@/context/preferences';
import { usePresence } from '@/hooks/usePresence';
import { useDepartments } from '@/hooks/useDepartments';

const STAFF_ERRORS = {
  forbidden: 'staffPage.errorForbidden',
  staff_is_admin: 'staffPage.errorAdmin',
  cannot_change_self: 'staffPage.errorSelf',
  extension_required: 'staffPage.errorExtension',
  extension_taken: 'staffPage.errorExtensionTaken',
  staff_has_account: 'staffPage.errorHasAccount',
  department_scope: 'staffPage.errorScope',
  position_not_in_department: 'staffPage.errorPosition',
  department_head_taken: 'staffPage.errorHeadTaken',
};

const NAME_ORDER = new Intl.Collator('vi', { sensitivity: 'base', numeric: true });

const emptyForm = {
  name: '',
  position: '',
  department: '',
  phone: '',
};

// Trạng thái để lọc
function presenceKey(person, isOnline) {
  if (isOnline) return 'online';
  return person.status === 'leave' ? 'leave' : 'offline';
}

function StaffPage() {
  const { t } = usePreferences();
  const online = usePresence();
  const departments = useDepartments();
  const [staff, setStaff] = useState(loadStaff);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [toast, showToast] = useToast();
  const canManage = hasPermission('staff.manage');
  const managedDept = getManagedDepartment();
  const canAdd = canManage && managedDept !== '';
  const canManagePerson = (p) => canManage && inManagedScope(managedDept, p.department);
  const formDepartments = managedDept === null ? departments : departments.filter((d) => d.id === managedDept);
  const [search, setSearch] = useState('');
  const [positionFilter, setPositionFilter] = useState('all');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const shownStaff = useMemo(
    () =>
      staff
        .filter((p) => {
          if (positionFilter !== 'all' && p.position !== positionFilter) return false;
          if (departmentFilter !== 'all' && p.department !== departmentFilter) return false;
          if (statusFilter !== 'all' && presenceKey(p, online.has(p.extension)) !== statusFilter) return false;
          return matchesSearch(search, [
            p.name,
            p.extension,
            p.username,
            p.phone,
            getPositionLabel(p.position),
            getDepartmentName(p.department),
          ]);
        })
        .sort((a, b) => NAME_ORDER.compare(a.name || '', b.name || '')),
    [staff, search, positionFilter, departmentFilter, statusFilter, online]
  );

  const clearFilters = () => {
    setSearch('');
    setPositionFilter('all');
    setDepartmentFilter('all');
    setStatusFilter('all');
  };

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

  const openAddModal = () => {
    setEditingId(null);
    const dept = formDepartments[0];
    setForm({
      ...emptyForm,
      department: dept?.id || '',
      position: defaultPositionFor(dept, takenPositions(staff, dept?.id)),
    });
    setShowModal(true);
  };

  const openEditModal = (person) => {
    setEditingId(person.id);
    setForm({
      name: person.name,
      position: person.position,
      department: person.department,
      phone: person.phone || '',
    });
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setEditingId(null);
    setForm(emptyForm);
  };

  // Đổi phòng ban
  const changeDepartment = (departmentId) => {
    const dept = departments.find((d) => d.id === departmentId);
    const taken = takenPositions(staff, departmentId, editingId);
    setForm((f) => ({
      ...f,
      department: departmentId,
      position:
        isPositionAllowed(f.position, dept) && taken[f.position] === undefined
          ? f.position
          : defaultPositionFor(dept, taken),
    }));
  };

  const handleSave = async () => {
    if (!form.name.trim() || saving) return;
    const original = editingId ? staff.find((p) => p.id === editingId) : null;
    const moved = !original || original.position !== form.position || original.department !== form.department;
    if (
      moved &&
      !isPositionAllowed(
        form.position,
        departments.find((d) => d.id === form.department)
      )
    ) {
      showToast(t('staffPage.errorPosition'));
      return;
    }
    const holder = takenPositions(staff, form.department, editingId)[form.position];
    if (moved && holder !== undefined) {
      showToast(t('staffPage.errorHeadTaken', { name: holder }));
      return;
    }
    const phone = form.phone.trim();
    if (phone && !isValidPhone(phone)) {
      showToast(t('profile.errorPhone'));
      return;
    }
    const person = { ...form, name: form.name.trim(), phone };
    setSaving(true);
    try {
      if (editingId) await updateStaffMember(editingId, person);
      else await createStaffMember(person);
      closeModal();
    } catch (e) {
      showToast(t(STAFF_ERRORS[e.code] || 'staffPage.errorSave', { name: e.data?.holder || '' }));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    setConfirmDeleteId(null);
    try {
      await deleteStaffMember(id);
    } catch (e) {
      showToast(t(STAFF_ERRORS[e.code] || 'staffPage.errorSave'));
    }
  };

  return (
    <MainLayout>
      <h1 className="visually-hidden">{t('staffPage.title')}</h1>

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
          value={positionFilter}
          onChange={(e) => setPositionFilter(e.target.value)}
          aria-label={t('staffPage.position')}
        >
          <option value="all">{t('staffPage.allPositions')}</option>
          {ALL_POSITIONS.map((p) => (
            <option key={p} value={p}>
              {getPositionLabel(p)}
            </option>
          ))}
        </select>
        <select
          className="list-select"
          value={departmentFilter}
          onChange={(e) => setDepartmentFilter(e.target.value)}
          aria-label={t('staffPage.department')}
        >
          <option value="all">{t('calls.allDepartments')}</option>
          {DEPARTMENT_GROUPS.map((group) => (
            <optgroup key={group.id} label={getDepartmentGroupLabel(group.id)}>
              {departments
                .filter((d) => d.group === group.id)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {getDepartmentName(d.id)}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        <select
          className="list-select"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label={t('staffPage.status')}
        >
          <option value="all">{t('staffPage.allStatuses')}</option>
          <option value="online">{t('presence.online')}</option>
          <option value="offline">{t('presence.offline')}</option>
          <option value="leave">{t('staffStatus.leave')}</option>
        </select>
      </div>

      <div className="table-wrapper">
        <table className="data-table">
          <colgroup>
            <col style={{ width: '6%' }} />
            <col style={{ width: '19%' }} />
            <col style={{ width: '15.5%' }} />
            <col style={{ width: '19.3%' }} />
            <col style={{ width: '9.9%' }} />
            <col style={{ width: '14.4%' }} />
            <col style={{ width: '15.9%' }} />
          </colgroup>
          <thead>
            <tr>
              <th className="col-stt">{t('list.no')}</th>
              <th>{t('staffPage.name')}</th>
              <th>{t('staffPage.position')}</th>
              <th>{t('staffPage.department')}</th>
              <th>{t('staffPage.extension')}</th>
              <th>{t('staffPage.status')}</th>
              <th className="col-actions">
                {canAdd && (
                  <button
                    className="table-add-btn"
                    onClick={openAddModal}
                    title={t('staffPage.add')}
                    aria-label={t('staffPage.add')}
                  >
                    <Plus size={18} />
                  </button>
                )}
              </th>
            </tr>
          </thead>
          <tbody>
            {staff.length === 0 && (
              <tr>
                <td colSpan={7} className="empty-row">
                  {t('staffPage.empty')}
                </td>
              </tr>
            )}
            {staff.length > 0 && shownStaff.length === 0 && (
              <tr>
                <td colSpan={7} className="empty-row">
                  {t('filter.noMatch')}{' '}
                  <button type="button" className="link-btn" onClick={clearFilters}>
                    {t('calls.clearFilters')}
                  </button>
                </td>
              </tr>
            )}
            {shownStaff.map((p, i) => (
              <tr key={p.id}>
                <td className="col-stt">{i + 1}</td>
                <td title={p.name}>
                  <span className="cell-person-name">{p.name}</span>
                </td>
                <td title={getPositionLabel(p.position)}>{getPositionLabel(p.position)}</td>
                <td title={getDepartmentName(p.department)}>{getDepartmentName(p.department)}</td>
                <td>
                  <CallButton extension={p.extension} label={p.extension} keycap />
                </td>
                <td>
                  <span className={`status-badge ${online.has(p.extension) ? 'active' : 'inactive'}`}>
                    {getPresenceLabel(p, online.has(p.extension))}
                  </span>
                </td>
                <td className="col-actions">
                  {canManagePerson(p) && (
                    <div className={`row-actions ${confirmDeleteId === p.id ? 'confirming' : ''}`}>
                      {confirmDeleteId === p.id ? (
                        <>
                          <button className="row-confirm-btn danger" onClick={() => handleDelete(p.id)}>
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
                            onClick={() => openEditModal(p)}
                            title={t('common.edit')}
                            aria-label={`${t('common.edit')}: ${p.name}`}
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            className="row-icon-btn danger"
                            onClick={() => setConfirmDeleteId(p.id)}
                            title={t('common.delete')}
                            aria-label={`${t('common.delete')}: ${p.name}`}
                          >
                            <Trash2 size={16} />
                          </button>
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
            <h3>{editingId ? t('staffPage.editTitle') : t('staffPage.addTitle')}</h3>

            <label>{t('staffPage.name')}</label>
            <input
              autoComplete="off"
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              autoFocus
            />

            <label>{t('staffPage.department')}</label>
            <select value={form.department} onChange={(e) => changeDepartment(e.target.value)}>
              {DEPARTMENT_GROUPS.map((group) => (
                <optgroup key={group.id} label={getDepartmentGroupLabel(group.id)}>
                  {formDepartments
                    .filter((d) => d.group === group.id)
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {getDepartmentName(d.id)}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>

            <label>{t('staffPage.position')}</label>
            <PositionSelect
              value={form.position}
              onChange={(position) => setForm({ ...form, position })}
              department={departments.find((d) => d.id === form.department)}
              taken={takenPositions(staff, form.department, editingId)}
            />

            <label>{t('staffPage.phone')}</label>
            <input
              autoComplete="off"
              type="tel"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />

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

export default StaffPage;
