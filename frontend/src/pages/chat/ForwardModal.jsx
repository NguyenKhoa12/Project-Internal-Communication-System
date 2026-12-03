import { useMemo, useState } from 'react';
import { FileText, Search } from 'lucide-react';
import { t } from '@/i18n';
import { formatFileSize } from '@/utils/format';
import { attachmentPreview } from '@/utils/chatFiles';

const MAX_FORWARD = 20;

// Hộp thoại chuyển tiếp tin nhắn
function ForwardModal({ message, targets, renderAvatar, onClose, onSubmit }) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState('');

  const shown = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return targets.filter((c) => !keyword || `${c.name} ${c.sub || ''}`.toLowerCase().includes(keyword));
  }, [targets, search]);

  const toggle = (id) => {
    setErrorKey('');
    if (selected.includes(id)) {
      setSelected(selected.filter((x) => x !== id));
      return;
    }
    if (selected.length >= MAX_FORWARD) {
      setErrorKey('chat.forward.tooMany');
      return;
    }
    setSelected([...selected, id]);
  };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (selected.length === 0) {
      setErrorKey('chat.forward.errorNone');
      return;
    }
    setBusy(true);
    const failed = await onSubmit(selected);
    if (failed) {
      setErrorKey(failed);
      setBusy(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <form className="modal-box ms-group-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h3>{t('chat.forward.title')}</h3>

        <div className="ms-forward-preview">
          {message.attachment ? (
            <span className="ms-forward-file">
              <FileText size={16} />
              <span>
                {message.attachment.kind === 'image' || message.attachment.voice
                  ? attachmentPreview(message.attachment)
                  : message.attachment.name}
              </span>
              <span className="ms-forward-size">{formatFileSize(message.attachment.size)}</span>
            </span>
          ) : (
            <span className="ms-forward-text">{message.text}</span>
          )}
        </div>

        <label htmlFor="forward-search">
          {t('chat.forward.pick')}
          {selected.length > 0 && ` · ${t('chat.group.selected', { count: selected.length })}`}
        </label>
        <div className="ms-pick-search">
          <Search size={15} />
          <input
            autoComplete="off"
            id="forward-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('common.search')}
            autoFocus
          />
        </div>
        <div className="ms-pick-list">
          {shown.length === 0 && <p className="ms-pick-empty">{t('chat.emptySearch')}</p>}
          {shown.map((c) => {
            const checked = selected.includes(c.id);
            return (
              <label key={c.id} className={`ms-pick-item ${checked ? 'checked' : ''}`}>
                <input type="checkbox" checked={checked} onChange={() => toggle(c.id)} />
                {renderAvatar(c)}
                <span className="ms-pick-info">
                  <span className="ms-pick-name">{c.name}</span>
                  {c.sub && <span className="ms-pick-sub">{c.sub}</span>}
                </span>
              </label>
            );
          })}
        </div>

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
            {t('chat.forward.submit')}
          </button>
        </div>
      </form>
    </div>
  );
}

export default ForwardModal;
