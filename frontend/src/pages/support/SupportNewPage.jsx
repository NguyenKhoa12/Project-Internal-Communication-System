import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, Headset, Paperclip, Search, SendHorizontal } from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import { usePreferences } from '@/context/preferences';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { matchesSearch } from '@/utils/search';
import {
  CONTENT_MAX,
  createRequest,
  PRIORITIES,
  refreshSupportRequests,
  routeForType,
  TITLE_MAX,
  uploadRequestFile,
} from '@/services/supportRequestService';
import { GroupIcon, PendingFiles } from './requestShared';
import {
  addPendingFiles,
  requestErrorKey,
  requestPath,
  SUPPORT_HOME_PATH,
  unitName,
  useRequestData,
} from './requestUtils';
import './SupportDesk.css';

// Trang gửi yêu cầu hỗ trợ
function SupportNewPage() {
  const { t } = usePreferences();
  const user = useCurrentUser();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { catalog } = useRequestData();
  const behalf = location.state?.onBehalfOf ? location.state : null;
  const [typeId, setTypeId] = useState(() => searchParams.get('type') || '');
  const [applied, setApplied] = useState(null);
  const [query, setQuery] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [priority, setPriority] = useState('normal');
  const [files, setFiles] = useState([]);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(null);
  const fileInputRef = useRef(null);
  const formRef = useRef(null);
  const contentRef = useRef(null);

  useEffect(() => {
    refreshSupportRequests().catch(() => {});
  }, []);

  const types = catalog.types.filter((x) => x.active);
  const type = types.find((x) => x.id === typeId) || null;

  if (type && applied?.id !== type.id) {
    const untouched = (value, previous) => !value.trim() || value === previous;
    setApplied(type);
    if (untouched(title, applied?.name ?? '')) setTitle(type.name);
    if (untouched(content, applied?.template ?? '')) setContent(type.template || '');
    setPriority(type.defaultPriority);
  }

  const pickedId = type?.id || '';
  useEffect(() => {
    if (!pickedId) return;
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const el = contentRef.current;
    if (el) {
      el.focus({ preventScroll: true });
      const firstBlank = el.value.indexOf(': ');
      if (firstBlank >= 0) el.setSelectionRange(firstBlank + 2, firstBlank + 2);
    }
  }, [pickedId]);

  const route = type ? routeForType(type, behalf ? null : user.role) : null;
  const matching = types.filter((x) =>
    matchesSearch(query, [x.name, x.description, catalog.groups.find((g) => g.id === x.groupId)?.name])
  );
  const groups = catalog.groups
    .map((group) => ({ ...group, types: matching.filter((x) => x.groupId === group.id) }))
    .filter((group) => group.types.length > 0);
  const common = types.filter((x) => x.common);

  const pickFiles = (e) => {
    const { files: next, error: fileError } = addPendingFiles(files, e.target.files || []);
    setFiles(next);
    setError(fileError ? t(fileError) : '');
    e.target.value = '';
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!type || sending) return;
    if (!content.trim()) {
      setError(t('req.errorContent'));
      contentRef.current?.focus();
      return;
    }
    setSending(true);
    setError('');
    let created;
    try {
      created = await createRequest({
        typeId: type.id,
        title: title.trim() || type.name,
        content,
        priority,
        onBehalfOf: behalf?.onBehalfOf || null,
        convId: behalf?.convId || null,
      });
    } catch (err) {
      setError(t(requestErrorKey(err)));
      setSending(false);
      return;
    }
    let failedFiles = 0;
    for (let i = 0; i < files.length; i += 1) {
      setUploading({ index: i + 1, total: files.length });
      try {
        await uploadRequestFile(created.id, files[i]);
      } catch {
        failedFiles += 1;
      }
    }
    navigate(requestPath(created.id), { replace: true, state: { created: true, failedFiles } });
  };

  const typeOption = (x) => {
    const selected = x.id === typeId;
    const xRoute = routeForType(x, behalf ? null : user.role);
    return (
      <button
        key={x.id}
        type="button"
        className={`rq-type ${selected ? 'selected' : ''}`}
        aria-pressed={selected}
        onClick={() => setTypeId(x.id)}
      >
        <span className="rq-type-name">
          {x.name}
          {selected && <Check size={15} aria-hidden="true" />}
        </span>
        {x.description && <span className="rq-type-desc">{x.description}</span>}
        <span className="rq-type-unit">
          {xRoute.approverRole && `${t('req.approvalBy', { unit: unitName(t, xRoute.approverRole) })} · `}
          {unitName(t, xRoute.handlerRole)}
        </span>
      </button>
    );
  };

  return (
    <MainLayout>
      <div className="rq-page rq-new">
        <h1 className="visually-hidden">{t('req.newTitle')}</h1>
        <button type="button" className="rq-back" onClick={() => navigate(SUPPORT_HOME_PATH)}>
          <ArrowLeft size={16} aria-hidden="true" />
          {t('req.backToList')}
        </button>

        <div className="rq-new-grid">
          <div className="rq-new-main">
            {behalf && (
              <div className="rq-banner info">
                <Headset size={18} aria-hidden="true" />
                <span>{t('req.onBehalf', { name: behalf.onBehalfName || behalf.onBehalfOf })}</span>
              </div>
            )}

            <section className="rq-card rq-step">
              <header className="rq-step-head">
                <span className="rq-step-num">1</span>
                <h2>{t('req.step.type')}</h2>
              </header>
              {type ? (
                <div className="rq-picked">
                  <span className="rq-group-tile">
                    <GroupIcon groupId={type.groupId} size={18} />
                  </span>
                  <span className="rq-picked-text">
                    <strong>{type.name}</strong>
                    <span>{catalog.groups.find((g) => g.id === type.groupId)?.name}</span>
                  </span>
                  <button type="button" className="secondary-btn" onClick={() => setTypeId('')} disabled={sending}>
                    {t('req.changeType')}
                  </button>
                </div>
              ) : (
                <>
                  <label className="list-search rq-type-search">
                    <Search size={16} aria-hidden="true" />
                    <input
                      autoComplete="off"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={t('req.typeSearch')}
                      aria-label={t('req.typeSearch')}
                    />
                  </label>
                  {!query.trim() && common.length > 0 && (
                    <div className="rq-common">
                      <span className="rq-label">{t('req.common')}</span>
                      <div className="rq-common-list">
                        {common.map((x) => (
                          <button key={x.id} type="button" className="rq-chip" onClick={() => setTypeId(x.id)}>
                            <GroupIcon groupId={x.groupId} size={14} />
                            {x.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {groups.length === 0 && (
                    <p className="rq-muted rq-type-empty">
                      {catalog.types.length ? t('req.typeNoMatch') : t('req.loading')}
                    </p>
                  )}
                  {groups.map((group) => (
                    <div key={group.id} className="rq-type-group">
                      <h3 className="rq-type-group-title">
                        <span className="rq-group-tile small">
                          <GroupIcon groupId={group.id} size={15} />
                        </span>
                        {group.name}
                      </h3>
                      <div className="rq-type-grid">{group.types.map(typeOption)}</div>
                    </div>
                  ))}
                </>
              )}
            </section>

            {type && (
              <form className="rq-card rq-step" ref={formRef} onSubmit={submit}>
                <header className="rq-step-head">
                  <span className="rq-step-num">2</span>
                  <h2>{t('req.step.details')}</h2>
                </header>

                <label className="rq-field">
                  <span className="rq-label">{t('req.field.title')}</span>
                  <input
                    autoComplete="off"
                    value={title}
                    maxLength={TITLE_MAX}
                    onChange={(e) => setTitle(e.target.value)}
                    disabled={sending}
                  />
                </label>

                <label className="rq-field">
                  <span className="rq-label">{t('req.field.content')}</span>
                  <textarea
                    ref={contentRef}
                    rows={8}
                    value={content}
                    maxLength={CONTENT_MAX}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder={t('req.contentPlaceholder')}
                    disabled={sending}
                  />
                  {type.template && <span className="rq-hint">{t('req.contentHint')}</span>}
                </label>

                <div className="rq-field" role="radiogroup" aria-label={t('req.field.priority')}>
                  <span className="rq-label">{t('req.field.priority')}</span>
                  <div className="rq-segment">
                    {PRIORITIES.map((p) => (
                      <button
                        key={p}
                        type="button"
                        role="radio"
                        aria-checked={priority === p}
                        className={`rq-segment-btn ${p} ${priority === p ? 'active' : ''}`}
                        onClick={() => setPriority(p)}
                        disabled={sending}
                      >
                        {t(`req.priority.${p}`)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rq-field">
                  <span className="rq-label">{t('req.field.files')}</span>
                  <div className="rq-attach-row">
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={sending}
                    >
                      <Paperclip size={16} aria-hidden="true" />
                      {t('req.attach')}
                    </button>
                    <span className="rq-hint">{t('req.attachHint')}</span>
                  </div>
                  <input ref={fileInputRef} type="file" multiple hidden onChange={pickFiles} />
                  <PendingFiles
                    files={files}
                    disabled={sending}
                    onRemove={(index) => setFiles((prev) => prev.filter((_, i) => i !== index))}
                  />
                </div>

                {error && <div className="rq-error">{error}</div>}

                <div className="rq-form-actions">
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => navigate(SUPPORT_HOME_PATH)}
                    disabled={sending}
                  >
                    {t('common.cancel')}
                  </button>
                  <button type="submit" className="primary-btn" disabled={sending || !content.trim()}>
                    <SendHorizontal size={16} aria-hidden="true" />
                    {uploading
                      ? t('req.uploading', { index: uploading.index, total: uploading.total })
                      : sending
                        ? t('req.sending')
                        : t('req.send')}
                  </button>
                </div>
              </form>
            )}
          </div>

          <aside className="rq-new-side">
            <section className="rq-card">
              <h2 className="rq-card-title">{t('req.flowTitle')}</h2>
              {route ? (
                <ol className="rq-flow">
                  <li className="done">
                    <span className="rq-flow-dot" />
                    <span>{behalf ? t('req.flowSendBehalf') : t('req.flowSend')}</span>
                  </li>
                  {route.approverRole && (
                    <li>
                      <span className="rq-flow-dot" />
                      <span>{t('req.flowApprove', { unit: unitName(t, route.approverRole) })}</span>
                    </li>
                  )}
                  <li>
                    <span className="rq-flow-dot" />
                    <span>{t('req.flowHandle', { unit: unitName(t, route.handlerRole) })}</span>
                  </li>
                  <li>
                    <span className="rq-flow-dot" />
                    <span>{t('req.flowDone')}</span>
                  </li>
                </ol>
              ) : (
                <p className="rq-muted">{t('req.flowPick')}</p>
              )}
              <p className="rq-hint rq-flow-note">{t('req.flowNote')}</p>
            </section>
          </aside>
        </div>
      </div>
    </MainLayout>
  );
}

export default SupportNewPage;
