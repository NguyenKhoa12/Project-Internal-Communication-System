import { Fragment, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import Avatar from '@/components/common/Avatar';
import Toast from '@/components/common/Toast';
import { useToast } from '@/hooks/useToast';
import { getManagedDepartment, hasPermission } from '@/services/authService';
import { loadStaff, STAFF_UPDATED_EVENT } from '@/services/staffService';
import {
  ASSIGNMENT_KINDS,
  ASSIGNMENTS_UPDATED_EVENT,
  canViewAllAssignments,
  createAssignment,
  deleteAssignment,
  loadAssignments,
  updateAssignment,
} from '@/services/assignmentService';
import { usePreferences } from '@/context/preferences';
import { formatDate, weekdayName, weekdayShort } from '@/utils/format';
import { getDepartmentName } from '@/utils/labels';
import './AssignmentsPage.css';

const emptyForm = {
  kind: ASSIGNMENT_KINDS[0],
  task: '',
  date: '',
  startTime: '07:00',
  endTime: '09:00',
  location: '',
  staffIds: [],
};

const MAX_AVATARS = 3;

function pad(n) {
  return String(n).padStart(2, '0');
}

// Ngày dạng YYYY-MM-DD theo giờ máy
function toDateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Thứ Hai của tuần chứa ngày đó
function startOfWeek(date) {
  const d = new Date(date);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  d.setHours(0, 0, 0, 0);
  return d;
}

// Hai khoảng giờ trong cùng một ngày có chồng lên nhau không
function overlaps(a, b) {
  return a.startTime < b.endTime && b.startTime < a.endTime;
}

// Trang Bảng phân công
function AssignmentsPage() {
  const { t } = usePreferences();
  const location = useLocation();
  const [staff, setStaff] = useState(loadStaff);
  const [assignments, setAssignments] = useState(loadAssignments);
  const [selectedDate, setSelectedDate] = useState(() => location.state?.date || toDateKey(new Date()));
  const [now, setNow] = useState(() => new Date());
  const [kindFilter, setKindFilter] = useState('all');
  const [staffFilter, setStaffFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [hideEmpty, setHideEmpty] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [peopleSearch, setPeopleSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [toast, showToast] = useToast();
  const canManage = hasPermission('schedule.manage');
  const managedDept = getManagedDepartment();
  const canAdd = canManage && managedDept !== '';
  const [canViewAll] = useState(canViewAllAssignments);

  useEffect(() => {
    const refreshStaff = () => setStaff(loadStaff());
    const refreshAssignments = () => setAssignments(loadAssignments());
    const timer = setInterval(() => setNow(new Date()), 60000);
    window.addEventListener(STAFF_UPDATED_EVENT, refreshStaff);
    window.addEventListener(ASSIGNMENTS_UPDATED_EVENT, refreshAssignments);
    return () => {
      clearInterval(timer);
      window.removeEventListener(STAFF_UPDATED_EVENT, refreshStaff);
      window.removeEventListener(ASSIGNMENTS_UPDATED_EVENT, refreshAssignments);
    };
  }, []);

  const staffById = useMemo(() => new Map(staff.map((p) => [p.id, p])), [staff]);
  const assignable = useMemo(
    () => (managedDept === null ? staff : staff.filter((p) => managedDept && p.department === managedDept)),
    [staff, managedDept]
  );

  // Người được giao
  const peopleList = (a) => a.staffIds.map((id) => staffById.get(id)).filter(Boolean);
  // Được sửa / xóa phân công này không
  const canEditItem = (a) => {
    if (!canManage) return false;
    if (managedDept === null) return true;
    const people = peopleList(a);
    return Boolean(managedDept) && people.length > 0 && people.every((p) => p.department === managedDept);
  };
  // Tên những người được giao
  const peopleOf = (a) => {
    const names = peopleList(a).map((p) => p.name);
    return names.length ? names.join(', ') : a.staffName;
  };

  const days = useMemo(() => {
    const weekStart = startOfWeek(new Date(`${selectedDate}T00:00:00`));
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(weekStart);
      d.setDate(d.getDate() + i);
      return d;
    });
  }, [selectedDate]);
  const weekKeys = days.map(toDateKey);

  const keyword = search.trim().toLowerCase();
  const person = staffFilter === 'all' ? null : Number(staffFilter);
  const weekItems = assignments.filter(
    (a) =>
      weekKeys.includes(a.date) &&
      (person === null || a.staffIds.includes(person)) &&
      (!keyword || `${a.task} ${a.location} ${peopleOf(a)}`.toLowerCase().includes(keyword))
  );
  const kindCounts = Object.fromEntries(ASSIGNMENT_KINDS.map((k) => [k, weekItems.filter((a) => a.kind === k).length]));

  const itemsByDate = {};
  weekItems
    .filter((a) => kindFilter === 'all' || a.kind === kindFilter)
    .forEach((a) => {
      (itemsByDate[a.date] ||= []).push(a);
    });
  Object.values(itemsByDate).forEach((list) =>
    list.sort((a, b) => a.startTime.localeCompare(b.startTime) || a.id - b.id)
  );
  const shownCount = Object.values(itemsByDate).reduce((sum, list) => sum + list.length, 0);

  const candidates = useMemo(() => {
    const word = peopleSearch.trim().toLowerCase();
    return assignable.filter(
      (p) => !word || `${p.name} ${getDepartmentName(p.department)}`.toLowerCase().includes(word)
    );
  }, [assignable, peopleSearch]);

  const conflicts = useMemo(() => {
    if (!showModal || !form.date || !(form.startTime < form.endTime)) return [];
    return assignments
      .filter((a) => a.id !== editingId && a.date === form.date && a.startTime && overlaps(a, form))
      .flatMap((a) =>
        a.staffIds
          .filter((id) => form.staffIds.includes(id) && staffById.has(id))
          .map((id) => ({
            key: `${a.id}-${id}`,
            name: staffById.get(id).name,
            task: a.task,
            time: `${a.startTime} – ${a.endTime}`,
          }))
      );
  }, [showModal, form, assignments, editingId, staffById]);

  const todayKey = toDateKey(now);
  const nowTime = `${pad(now.getHours())}:${pad(now.getMinutes())}`;

  // Trạng thái theo giờ hiện tại
  const stateOf = (a) => {
    if (a.date < todayKey) return 'past';
    if (a.date > todayKey || !a.startTime) return 'upcoming';
    if (a.endTime <= nowTime) return 'past';
    return a.startTime <= nowTime ? 'live' : 'upcoming';
  };

  const shiftWeek = (weeks) => {
    setSelectedDate((current) => {
      const d = new Date(`${current}T00:00:00`);
      d.setDate(d.getDate() + weeks * 7);
      return toDateKey(d);
    });
  };

  // Chọn ngày
  const pickDate = (value) => {
    if (!value) return;
    setSelectedDate(value);
    setTimeout(() => {
      document.getElementById(`assign-day-${value}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 0);
  };

  const openAddModal = () => {
    setEditingId(null);
    setForm({ ...emptyForm, date: selectedDate });
    setPeopleSearch('');
    setShowModal(true);
  };

  const openEditModal = (a) => {
    setEditingId(a.id);
    setForm({
      kind: a.kind,
      task: a.task,
      date: a.date,
      startTime: a.startTime || emptyForm.startTime,
      endTime: a.endTime || emptyForm.endTime,
      location: a.location,
      staffIds: a.staffIds.filter((id) => staffById.has(id)),
    });
    setPeopleSearch('');
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setEditingId(null);
    setForm(emptyForm);
  };

  const togglePerson = (id) => {
    setForm((f) => ({
      ...f,
      staffIds: f.staffIds.includes(id) ? f.staffIds.filter((x) => x !== id) : [...f.staffIds, id],
    }));
  };

  const validationError = () => {
    if (!form.task.trim()) return 'assign.errorTask';
    if (!form.date) return 'assign.errorDate';
    if (!form.startTime || !form.endTime || !(form.startTime < form.endTime)) return 'assign.errorTime';
    if (form.staffIds.length === 0) return 'assign.errorStaff';
    return '';
  };

  const handleSave = async () => {
    if (saving) return;
    const errorKey = validationError();
    if (errorKey) {
      showToast(t(errorKey));
      return;
    }
    const item = { ...form, task: form.task.trim(), location: form.location.trim() };
    setSaving(true);
    try {
      if (editingId) await updateAssignment(editingId, item);
      else await createAssignment(item);
      setSelectedDate(item.date);
      closeModal();
    } catch (e) {
      showToast(t(e?.code === 'department_scope' ? 'assign.errorScope' : 'common.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    setConfirmDeleteId(null);
    try {
      await deleteAssignment(id);
    } catch (e) {
      showToast(t(e?.code === 'department_scope' ? 'assign.errorScope' : 'common.saveFailed'));
    }
  };

  const visibleDays = days.filter((d) => !hideEmpty || (itemsByDate[toDateKey(d)] || []).length > 0);
  const weekHasToday = weekKeys.includes(todayKey);

  return (
    <MainLayout>
      <div className="as-page">
        <header className="as-header">
          <div className="as-heading">
            <h1>{t('assign.title')}</h1>
            <p>
              {formatDate(days[0])} – {formatDate(days[6])}
              <span aria-hidden="true"> · </span>
              {t('assign.weekCount', { count: shownCount })}
            </p>
          </div>
          <div className="as-header-actions">
            <button
              type="button"
              className="secondary-btn"
              onClick={() => pickDate(todayKey)}
              disabled={weekHasToday && selectedDate === todayKey}
            >
              {t('assign.today')}
            </button>
            <div className="as-nav" role="group" aria-label={t('assign.pickDate')}>
              <button
                type="button"
                onClick={() => shiftWeek(-1)}
                title={t('assign.prevWeek')}
                aria-label={t('assign.prevWeek')}
              >
                <ChevronLeft size={18} />
              </button>
              <button
                type="button"
                onClick={() => shiftWeek(1)}
                title={t('assign.nextWeek')}
                aria-label={t('assign.nextWeek')}
              >
                <ChevronRight size={18} />
              </button>
            </div>
            <label className="as-date" title={t('assign.pickDate')}>
              <CalendarDays size={16} />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => pickDate(e.target.value)}
                aria-label={t('assign.pickDate')}
              />
            </label>
            {canAdd && (
              <button type="button" className="primary-btn" onClick={openAddModal}>
                <Plus size={16} /> {t('assign.add')}
              </button>
            )}
          </div>
        </header>

        <nav className="as-week" aria-label={t('assign.title')}>
          {days.map((d) => {
            const key = toDateKey(d);
            const count = (itemsByDate[key] || []).length;
            return (
              <button
                type="button"
                key={key}
                className={`as-week-day ${key === todayKey ? 'today' : ''} ${key === selectedDate ? 'selected' : ''}`}
                onClick={() => pickDate(key)}
              >
                <span className="as-week-name">{weekdayShort(d)}</span>
                <span className="as-week-date">{d.getDate()}</span>
                <span className={`as-week-count ${count ? '' : 'none'}`}>
                  {count ? t('assign.itemCount', { count }) : '—'}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="as-filters">
          <div className="as-segmented" role="tablist" aria-label={t('assign.kind')}>
            <button
              type="button"
              role="tab"
              aria-selected={kindFilter === 'all'}
              className={kindFilter === 'all' ? 'active' : ''}
              onClick={() => setKindFilter('all')}
            >
              {t('common.all')}
              <span className="as-seg-count">{weekItems.length}</span>
            </button>
            {ASSIGNMENT_KINDS.map((k) => (
              <button
                type="button"
                key={k}
                role="tab"
                aria-selected={kindFilter === k}
                className={kindFilter === k ? 'active' : ''}
                onClick={() => setKindFilter(k)}
              >
                <span className={`as-kind-dot kind-${k}`} />
                {t(`assign.kind.${k}`)}
                <span className="as-seg-count">{kindCounts[k]}</span>
              </button>
            ))}
          </div>
          <div className="as-filter-tools">
            {canViewAll && (
              <select className="as-select" value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)}>
                <option value="all">{t('assign.allStaff')}</option>
                {staff.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            <label className="as-search">
              <Search size={15} />
              <input
                autoComplete="off"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('assign.searchPlaceholder')}
              />
            </label>
            <label className="as-switch">
              <input type="checkbox" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} />
              <span className="as-switch-track" />
              {t('assign.hideEmpty')}
            </label>
          </div>
        </div>

        <div className="as-agenda">
          {visibleDays.length === 0 && (
            <div className="as-empty">
              <CalendarDays size={32} />
              <p>{t('assign.weekEmpty')}</p>
              {canAdd && (
                <button type="button" className="primary-btn" onClick={openAddModal}>
                  <Plus size={16} /> {t('assign.add')}
                </button>
              )}
            </div>
          )}
          {visibleDays.map((d) => {
            const key = toDateKey(d);
            const items = itemsByDate[key] || [];
            return (
              <Fragment key={key}>
                <div id={`assign-day-${key}`} className={`as-day-head ${key === todayKey ? 'today' : ''}`}>
                  <span className="as-day-title">
                    {weekdayName(d)}, {formatDate(d)}
                  </span>
                  {key === todayKey && <span className="as-today-tag">{t('assign.today')}</span>}
                  <span className="as-day-count">
                    {items.length ? t('assign.itemCount', { count: items.length }) : ''}
                  </span>
                </div>
                {items.length === 0 && <div className="as-day-empty">{t('assign.dayEmpty')}</div>}
                {items.map((a) => {
                  const state = stateOf(a);
                  const people = peopleList(a);
                  return (
                    <article key={a.id} className={`as-row kind-${a.kind} ${state}`}>
                      <div className="as-time">
                        {a.startTime ? (
                          <>
                            <strong>{a.startTime}</strong>
                            <span>{a.endTime}</span>
                          </>
                        ) : (
                          <strong>{t('assign.allDay')}</strong>
                        )}
                      </div>
                      <span className="as-bar" aria-hidden="true" />
                      <div className="as-main">
                        <span className="as-task">{a.task}</span>
                        <span className="as-meta">
                          <span>{t(`assign.kind.${a.kind}`)}</span>
                          {a.location && (
                            <span className="as-location">
                              <MapPin size={13} /> {a.location}
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="as-people" title={peopleOf(a)}>
                        {people.length > 0 ? (
                          <>
                            <span className="as-avatars">
                              {people.slice(0, MAX_AVATARS).map((p) => (
                                <Avatar key={p.id} name={p.name} extension={p.extension} size={26} />
                              ))}
                              {people.length > MAX_AVATARS && (
                                <span className="as-avatar-more">+{people.length - MAX_AVATARS}</span>
                              )}
                            </span>
                            <span className="as-people-names">{peopleOf(a)}</span>
                          </>
                        ) : (
                          <span className="as-people-names">{a.staffName}</span>
                        )}
                      </div>
                      <div className="as-status">
                        {state === 'live' && <span className="as-badge live">{t('assign.live')}</span>}
                        {state === 'past' && <span className="as-badge past">{t('assign.done')}</span>}
                      </div>
                      {canEditItem(a) && (
                        <div className="as-actions">
                          {confirmDeleteId === a.id ? (
                            <>
                              <span className="as-confirm-text">{t('assign.deleteConfirm')}</span>
                              <button type="button" className="as-text-btn danger" onClick={() => handleDelete(a.id)}>
                                {t('common.delete')}
                              </button>
                              <button type="button" className="as-text-btn" onClick={() => setConfirmDeleteId(null)}>
                                {t('common.cancel')}
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="as-icon-btn"
                                onClick={() => openEditModal(a)}
                                title={t('common.edit')}
                                aria-label={t('common.edit')}
                              >
                                <Pencil size={15} />
                              </button>
                              <button
                                type="button"
                                className="as-icon-btn danger"
                                onClick={() => setConfirmDeleteId(a.id)}
                                title={t('common.delete')}
                                aria-label={t('common.delete')}
                              >
                                <Trash2 size={15} />
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </Fragment>
            );
          })}
        </div>
      </div>

      {showModal && (
        <div className="modal-overlay" onClick={closeModal}>
          <div className="modal-box assign-modal" onClick={(e) => e.stopPropagation()}>
            <h3>{editingId ? t('assign.editTitle') : t('assign.addTitle')}</h3>

            <label>{t('assign.kind')}</label>
            <div className="as-segmented as-segmented-form" role="radiogroup" aria-label={t('assign.kind')}>
              {ASSIGNMENT_KINDS.map((k) => (
                <button
                  type="button"
                  key={k}
                  role="radio"
                  aria-checked={form.kind === k}
                  className={form.kind === k ? 'active' : ''}
                  onClick={() => setForm({ ...form, kind: k })}
                >
                  <span className={`as-kind-dot kind-${k}`} />
                  {t(`assign.kind.${k}`)}
                </button>
              ))}
            </div>

            <label>{t('assign.task')}</label>
            <input
              autoComplete="off"
              type="text"
              maxLength={500}
              value={form.task}
              onChange={(e) => setForm({ ...form, task: e.target.value })}
              autoFocus
            />

            <div className="assign-when">
              <div>
                <label>{t('assign.date')}</label>
                <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
              </div>
              <div>
                <label>{t('assign.startTime')}</label>
                <input
                  type="time"
                  value={form.startTime}
                  onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                />
              </div>
              <div>
                <label>{t('assign.endTime')}</label>
                <input
                  type="time"
                  value={form.endTime}
                  onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                />
              </div>
            </div>

            <label>{t('assign.location')}</label>
            <input
              autoComplete="off"
              type="text"
              maxLength={100}
              value={form.location}
              onChange={(e) => setForm({ ...form, location: e.target.value })}
            />

            <label>
              {t('assign.staff')}
              <span className="assign-selected">{t('assign.selected', { count: form.staffIds.length })}</span>
            </label>
            <div className="assign-search">
              <Search size={15} />
              <input
                autoComplete="off"
                value={peopleSearch}
                onChange={(e) => setPeopleSearch(e.target.value)}
                placeholder={t('common.search')}
              />
            </div>
            <div className="assign-people">
              {candidates.length === 0 && <p className="assign-people-empty">{t('assign.noStaffFound')}</p>}
              {candidates.map((p) => {
                const checked = form.staffIds.includes(p.id);
                return (
                  <label key={p.id} className={`assign-person ${checked ? 'checked' : ''}`}>
                    <input type="checkbox" checked={checked} onChange={() => togglePerson(p.id)} />
                    <Avatar name={p.name} extension={p.extension} size={28} />
                    <span className="assign-person-text">
                      <span className="assign-person-name">{p.name}</span>
                      <span className="assign-person-sub">{getDepartmentName(p.department)}</span>
                    </span>
                  </label>
                );
              })}
            </div>

            {conflicts.length > 0 && (
              <div className="assign-conflict">
                <span className="assign-conflict-title">
                  <TriangleAlert size={15} /> {t('assign.conflictTitle')}
                </span>
                {conflicts.slice(0, 4).map((c) => (
                  <span key={c.key}>{t('assign.conflict', { name: c.name, task: c.task, time: c.time })}</span>
                ))}
              </div>
            )}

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

export default AssignmentsPage;
