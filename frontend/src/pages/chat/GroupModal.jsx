import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import Avatar from '@/components/common/Avatar';
import { t } from '@/i18n';
import { getDepartmentName } from '@/utils/labels';

// Hộp thoại tạo nhóm / thêm thành viên
function GroupModal({ mode, user, candidates, onClose, onSubmit }) {
  const creating = mode === 'create';
  const [name, setName] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState([]);
  const [leader, setLeader] = useState(user.extension);
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState('');

  const shown = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return candidates.filter(
      (p) => !keyword || `${p.name} ${p.extension} ${getDepartmentName(p.department)}`.toLowerCase().includes(keyword)
    );
  }, [candidates, search]);

  // Chọn / bỏ chọn thành viên
  const toggle = (chatId) => {
    setErrorKey('');
    const next = selected.includes(chatId) ? selected.filter((x) => x !== chatId) : [...selected, chatId];
    setSelected(next);
    if (!next.includes(leader)) setLeader(user.extension);
  };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (creating && !name.trim()) {
      setErrorKey('chat.group.errorName');
      return;
    }
    if (selected.length === 0) {
      setErrorKey('chat.group.errorNoMembers');
      return;
    }
    setBusy(true);
    const failed = await onSubmit({ name: name.trim(), members: selected, leader });
    if (failed) {
      setErrorKey(failed);
      setBusy(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <form className="modal-box ms-group-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h3>{creating ? t('chat.group.createTitle') : t('chat.group.addMembers')}</h3>

        {creating && (
          <>
            <label htmlFor="group-name">{t('chat.group.name')}</label>
            <input
              autoComplete="off"
              id="group-name"
              type="text"
              maxLength={100}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setErrorKey('');
              }}
              autoFocus
            />
          </>
        )}

        <label htmlFor="group-search">
          {t('chat.group.pickMembers')}
          {selected.length > 0 && ` · ${t('chat.group.selected', { count: selected.length })}`}
        </label>
        <div className="ms-pick-search">
          <Search size={15} />
          <input
            autoComplete="off"
            id="group-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('common.search')}
          />
        </div>
        <div className="ms-pick-list">
          {shown.length === 0 && <p className="ms-pick-empty">{t('chat.group.noCandidates')}</p>}
          {shown.map((p) => {
            const checked = selected.includes(p.chatId);
            return (
              <label key={p.chatId} className={`ms-pick-item ${checked ? 'checked' : ''}`}>
                <input type="checkbox" checked={checked} onChange={() => toggle(p.chatId)} />
                <Avatar name={p.name} extension={p.extension} size={32} />
                <span className="ms-pick-info">
                  <span className="ms-pick-name">{p.name}</span>
                  <span className="ms-pick-sub">
                    {getDepartmentName(p.department)} · {p.extension}
                  </span>
                </span>
              </label>
            );
          })}
        </div>

        {creating && (
          <>
            <label htmlFor="group-leader">{t('chat.group.leader')}</label>
            <select id="group-leader" value={leader} onChange={(e) => setLeader(e.target.value)}>
              <option value={user.extension}>
                {user.name} ({t('chat.you')})
              </option>
              {candidates
                .filter((p) => selected.includes(p.chatId))
                .map((p) => (
                  <option key={p.chatId} value={p.chatId}>
                    {p.name}
                  </option>
                ))}
            </select>
            <p className="ms-pick-hint">{t('chat.group.leaderHint')}</p>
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
          <button type="submit" className="primary-btn" disabled={busy}>
            {creating ? t('chat.group.submitCreate') : t('chat.group.submitAdd')}
          </button>
        </div>
      </form>
    </div>
  );
}

export default GroupModal;
