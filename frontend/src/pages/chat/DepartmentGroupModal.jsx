import { useState } from 'react';
import Avatar from '@/components/common/Avatar';
import { t } from '@/i18n';
import { getCurrentUser } from '@/utils/currentUser';
import { getDepartmentName, getPositionLabel } from '@/utils/labels';
import { loadDepartments } from '@/services/departmentService';

// Hộp thoại tạo nhóm theo phòng ban
function DepartmentGroupModal({ staff, onClose, onSubmit }) {
  const [user] = useState(getCurrentUser);
  const options = loadDepartments().filter((d) => user.isAdmin || d.id === user.department);
  const [department, setDepartment] = useState(
    () => (options.find((d) => d.id === user.department) || options[0])?.id ?? ''
  );
  const [name, setName] = useState(() => (department ? getDepartmentName(department) : ''));
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState('');

  const members = staff.filter((p) => p.department === department && (p.username || p.extension));
  const others = members.filter((p) => p.id !== user.staffId);

  const changeDepartment = (id) => {
    setDepartment(id);
    setName(getDepartmentName(id));
    setErrorKey('');
  };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!name.trim()) {
      setErrorKey('chat.group.errorName');
      return;
    }
    if (others.length === 0) {
      setErrorKey('chat.dept.errorEmpty');
      return;
    }
    setBusy(true);
    const failed = await onSubmit({ name: name.trim(), department });
    if (failed) {
      setErrorKey(failed);
      setBusy(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <form className="modal-box ms-group-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h3>{t('chat.dept.createTitle')}</h3>

        {options.length === 0 ? (
          <p className="ms-pick-error" role="alert">
            {t('chat.dept.noDepartment')}
          </p>
        ) : (
          <>
            <label htmlFor="dept-group-department">{t('staffPage.department')}</label>
            <select
              id="dept-group-department"
              value={department}
              onChange={(e) => changeDepartment(e.target.value)}
              disabled={options.length === 1}
            >
              {options.map((d) => (
                <option key={d.id} value={d.id}>
                  {getDepartmentName(d.id)}
                </option>
              ))}
            </select>

            <label htmlFor="dept-group-name">{t('chat.group.name')}</label>
            <input
              autoComplete="off"
              id="dept-group-name"
              type="text"
              maxLength={100}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setErrorKey('');
              }}
            />

            <label>{t('chat.membersCount', { count: members.length })}</label>
            <div className="ms-pick-list">
              {members.length === 0 && <p className="ms-pick-empty">{t('chat.dept.errorEmpty')}</p>}
              {members.map((p) => (
                <div key={p.id} className="ms-pick-item static">
                  <Avatar name={p.name} extension={p.extension} size={32} />
                  <span className="ms-pick-info">
                    <span className="ms-pick-name">
                      {p.name}
                      {p.id === user.staffId ? ` (${t('chat.you')})` : ''}
                    </span>
                    <span className="ms-pick-sub">
                      {[getPositionLabel(p.position), p.extension].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </div>
              ))}
            </div>
            <p className="ms-pick-hint">{t('chat.dept.hint')}</p>
          </>
        )}

        {errorKey && (
          <p className="ms-pick-error" role="alert">
            {t(errorKey)}
          </p>
        )}

        <div className="modal-actions">
          <button type="button" className="secondary-btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          {options.length > 0 && (
            <button type="submit" className="primary-btn" disabled={busy}>
              {t('chat.group.submitCreate')}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

export default DepartmentGroupModal;
