import { useEffect, useState } from 'react';
import { Pencil, X } from 'lucide-react';
import { usePreferences } from '@/context/preferences';
import { getCurrentUser } from '@/utils/currentUser';
import { ageFrom, formatBirthDate } from '@/utils/format';
import { getDepartmentName, getPositionLabel } from '@/utils/labels';
import { isValidPhone } from '@/utils/phone';
import PositionSelect from '@/components/common/PositionSelect';
import { useDepartments } from '@/hooks/useDepartments';
import { isPositionAllowed, takenPositions } from '@/services/positionService';
import { loadStaff, STAFF_UPDATED_EVENT, updateStaffMember } from '@/services/staffService';
import './PersonalInfoCard.css';

const MIN_BIRTH_DATE = '1930-01-01';

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Hồ sơ nhân viên của người đang đăng nhập
function findMyRecord(staff, user) {
  return (
    (user.staffId && staff.find((p) => p.id === user.staffId)) ||
    staff.find((p) => p.extension === user.extension) ||
    null
  );
}

// Mục Thông tin cá nhân
function PersonalInfoCard({ Card, InfoRow, onSaved }) {
  const { t } = usePreferences();
  const [user] = useState(getCurrentUser);
  const [staff, setStaff] = useState(loadStaff);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: '', position: '', phone: '', birthDate: '' });
  const [errorKey, setErrorKey] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const refresh = () => setStaff(loadStaff());
    window.addEventListener(STAFF_UPDATED_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(STAFF_UPDATED_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  const departments = useDepartments();
  const person = findMyRecord(staff, user);
  const myDepartment = departments.find((d) => d.id === person?.department);
  const myTaken = person ? takenPositions(staff, person.department, person.id) : {};
  const canEditIdentity = user.isAdmin;
  const notSet = t('profile.notSet');

  const openEdit = () => {
    setForm({
      name: person.name || '',
      position: person.position || '',
      phone: person.phone || '',
      birthDate: person.birthDate || '',
    });
    setErrorKey('');
    setEditing(true);
  };

  const updateForm = (patch) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setErrorKey('');
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (saving) return;
    const next = {
      name: form.name.trim(),
      position: form.position.trim(),
      phone: form.phone.trim(),
      birthDate: form.birthDate,
    };
    if (!next.name) {
      setErrorKey('profile.errorName');
      return;
    }
    if (next.phone && !isValidPhone(next.phone)) {
      setErrorKey('profile.errorPhone');
      return;
    }
    if (next.position !== (person.position || '') && !isPositionAllowed(next.position, myDepartment)) {
      setErrorKey('staffPage.errorPosition');
      return;
    }
    if (next.position !== (person.position || '') && myTaken[next.position] !== undefined) {
      setErrorKey('staffPage.errorHeadTakenShort');
      return;
    }
    if (next.birthDate && (next.birthDate < MIN_BIRTH_DATE || next.birthDate > todayIso())) {
      setErrorKey('profile.errorBirthDate');
      return;
    }
    setSaving(true);
    try {
      await updateStaffMember(person.id, next);
    } catch {
      setErrorKey('profile.errorSave');
      setSaving(false);
      return;
    }
    setSaving(false);
    setEditing(false);
    onSaved?.();
  };

  const editButton = person && (
    <button type="button" className="settings-btn settings-btn-icon" onClick={openEdit}>
      <Pencil size={15} /> {t('profile.edit')}
    </button>
  );

  return (
    <>
      <Card title={t('profile.infoTitle')} action={editButton}>
        {!person ? (
          <p className="settings-card-body settings-muted">{t('profile.noRecord')}</p>
        ) : (
          <>
            <InfoRow label={t('profile.fullName')} value={person.name} />
            <InfoRow label={t('profile.position')} value={getPositionLabel(person.position) || notSet} />
            <InfoRow label={t('settings.department')} value={getDepartmentName(person.department) || notSet} />
            <InfoRow label={t('settings.directoryExt')} value={person.extension || notSet} />
            <InfoRow label={t('profile.phone')} value={person.phone || notSet} />
            <InfoRow
              label={t('profile.birthDate')}
              value={
                person.birthDate
                  ? `${formatBirthDate(person.birthDate)} (${t('profile.age', { count: ageFrom(person.birthDate) })})`
                  : notSet
              }
            />
          </>
        )}
      </Card>

      {editing && (
        <div className="modal-overlay" onClick={() => setEditing(false)}>
          <form className="modal-box pf-modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSave}>
            <div className="pf-modal-head">
              <h3>{t('profile.editTitle')}</h3>
              <button type="button" className="pf-icon-btn" onClick={() => setEditing(false)} title={t('common.close')}>
                <X size={18} />
              </button>
            </div>

            <label>{t('profile.fullName')}</label>
            {canEditIdentity ? (
              <input
                autoComplete="off"
                value={form.name}
                onChange={(e) => updateForm({ name: e.target.value })}
                autoFocus
              />
            ) : (
              <input autoComplete="off" value={form.name} readOnly aria-readonly="true" />
            )}

            <label>{t('profile.position')}</label>
            {canEditIdentity ? (
              <PositionSelect
                value={form.position}
                onChange={(position) => updateForm({ position })}
                department={myDepartment}
                taken={myTaken}
              />
            ) : (
              <input autoComplete="off" value={getPositionLabel(form.position) || '—'} readOnly aria-readonly="true" />
            )}
            {!canEditIdentity && <p className="pf-note">{t('profile.identityManaged')}</p>}

            <label>{t('profile.phone')}</label>
            <input
              autoComplete="off"
              type="tel"
              value={form.phone}
              onChange={(e) => updateForm({ phone: e.target.value })}
              autoFocus={!canEditIdentity}
            />

            <label>{t('profile.birthDate')}</label>
            <input
              type="date"
              value={form.birthDate}
              min={MIN_BIRTH_DATE}
              max={todayIso()}
              onChange={(e) => updateForm({ birthDate: e.target.value })}
            />

            {errorKey && <p className="pf-error">{t(errorKey)}</p>}

            <div className="modal-actions">
              <button type="button" className="secondary-btn" onClick={() => setEditing(false)}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="primary-btn" disabled={saving}>
                {t('common.save')}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

export default PersonalInfoCard;
