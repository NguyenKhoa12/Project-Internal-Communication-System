import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRightLeft,
  CircleAlert,
  Download,
  FileText,
  Headset,
  Hourglass,
  Paperclip,
  SendHorizontal,
} from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import Avatar from '@/components/common/Avatar';
import Toast from '@/components/common/Toast';
import { usePreferences } from '@/context/preferences';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useToast } from '@/hooks/useToast';
import { formatDateTime, formatFileSize } from '@/utils/format';
import { getDepartmentName } from '@/utils/labels';
import { canReplySupport } from '@/services/supportService';
import {
  actOnRequest,
  APPROVER_ROLES,
  COMMENT_MAX,
  commentOnRequest,
  downloadRequestFile,
  fetchRequest,
  getRequestImageUrl,
  HANDLER_ROLES,
  isOpenStatus,
  NOTE_MAX,
  PRIORITIES,
  uploadRequestFile,
} from '@/services/supportRequestService';
import { GroupIcon, PendingFiles, RequestCode, RequestPriority, RequestStatus } from './requestShared';
import {
  addPendingFiles,
  groupName,
  requestErrorKey,
  SUPPORT_HOME_PATH,
  unitName,
  useRequestData,
} from './requestUtils';
import { SUPPORT_INBOX_PATH } from './supportShared';
import './SupportDesk.css';

const PRIMARY_ACTION = { pending: 'receive', received: 'start', in_progress: 'complete', need_info: 'start' };
const HANDLER_ACTIONS = ['start', 'need_info', 'request_approval', 'complete', 'transfer', 'reject'];
const ALLOWED_FROM = {
  receive: ['pending'],
  start: ['pending', 'received', 'need_info'],
  need_info: ['pending', 'received', 'in_progress'],
  request_approval: ['pending', 'received', 'in_progress', 'need_info'],
  complete: ['pending', 'received', 'in_progress', 'need_info'],
  reject: ['pending', 'received', 'in_progress', 'need_info'],
  transfer: ['pending', 'received', 'in_progress', 'need_info'],
};
const INSTANT_ACTIONS = ['receive', 'start'];
const NOTE_REQUIRED = ['need_info', 'reject', 'decline'];

// Ảnh đính kèm
function ImageThumb({ file }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let active = true;
    getRequestImageUrl(file.id)
      .then((value) => active && setUrl(value))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [file.id]);
  return url ? <img src={url} alt="" className="rq-thumb" /> : <span className="rq-thumb placeholder" />;
}

function FileItem({ file }) {
  const { t } = usePreferences();
  const [failed, setFailed] = useState(false);
  const open = async () => {
    setFailed(false);
    try {
      if (file.kind === 'image') window.open(await getRequestImageUrl(file.id), '_blank', 'noopener');
      else await downloadRequestFile(file);
    } catch {
      setFailed(true);
    }
  };
  return (
    <li className={`rq-file ${file.kind}`}>
      <button type="button" className="rq-file-open" onClick={open} title={t('req.fileOpen')}>
        {file.kind === 'image' ? (
          <ImageThumb file={file} />
        ) : (
          <span className="rq-file-icon">
            <FileText size={18} />
          </span>
        )}
        <span className="rq-file-text">
          <span className="rq-file-name">{file.name}</span>
          <span className="rq-file-size">{failed ? t('req.fileFailed') : formatFileSize(file.size)}</span>
        </span>
        {file.kind !== 'image' && <Download size={15} aria-hidden="true" className="rq-file-download" />}
      </button>
    </li>
  );
}

// Một dòng lịch sử xử lý
function describeEvent(t, ev, detail) {
  const name = ev.actorName || t('req.system');
  const data = ev.data || {};
  switch (ev.kind) {
    case 'created':
      return data.onBehalfOf
        ? { text: t('req.ev.createdBehalf', { name, requester: detail.requesterName }) }
        : { text: t('req.ev.created', { name }) };
    case 'approval_request':
      return ev.actor
        ? { text: t('req.ev.approvalRequest', { name, unit: unitName(t, data.role) }), note: ev.text, tone: 'approval' }
        : { text: t('req.ev.approvalBefore', { unit: unitName(t, data.role) }), tone: 'approval' };
    case 'approval':
      return data.result === 'rejected'
        ? { text: t('req.ev.declined', { name }), note: ev.text, tone: 'bad' }
        : { text: t('req.ev.approved', { name }), note: ev.text, tone: 'good' };
    case 'status': {
      if (ev.status === 'in_progress' && data.reason === 'info_added') return { text: t('req.ev.infoAdded', { name }) };
      const tone = { completed: 'good', rejected: 'bad', cancelled: 'muted', need_info: 'warn' }[ev.status];
      return { text: t(`req.ev.status.${ev.status}`, { name }), note: ev.text, tone };
    }
    case 'transfer':
      return {
        text: t('req.ev.transfer', { name, from: unitName(t, data.from), to: unitName(t, data.to) }),
        note: ev.text,
      };
    case 'assign':
      return data.assignee === ev.actor
        ? { text: t('req.ev.assignSelf', { name }), note: ev.text }
        : { text: t('req.ev.assign', { name, assignee: data.assigneeName || data.assignee }), note: ev.text };
    case 'priority':
      return {
        text: t('req.ev.priority', {
          name,
          from: t(`req.priority.${data.from}`),
          to: t(`req.priority.${data.to}`),
        }),
      };
    case 'file':
      return { text: t('req.ev.file', { name }) };
    default:
      return { text: name };
  }
}

// Trang chi tiết một yêu cầu
function SupportDetailPage() {
  const { t } = usePreferences();
  const user = useCurrentUser();
  const navigate = useNavigate();
  const location = useLocation();
  const { id: idParam } = useParams();
  const id = Number(idParam);
  const { requests, catalog } = useRequestData();
  const summary = requests.find((r) => r.id === id) || null;
  const [detail, setDetail] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(null);
  const [actionError, setActionError] = useState('');
  const [draft, setDraft] = useState('');
  const [files, setFiles] = useState([]);
  const [sending, setSending] = useState(false);
  const [commentError, setCommentError] = useState('');
  const [toast, showToast] = useToast();
  const [createdNotice] = useState(location.state);
  const fileInputRef = useRef(null);
  const timelineEndRef = useRef(null);

  useEffect(() => {
    let active = true;
    fetchRequest(id).then(
      (data) => {
        if (!active) return;
        setDetail(data);
        setLoadError('');
      },
      (err) => active && setLoadError(err?.status === 404 ? 'not_found' : 'failed')
    );
    return () => {
      active = false;
    };
  }, [id]);

  const noticeShownRef = useRef(false);
  useEffect(() => {
    if (!createdNotice?.created || noticeShownRef.current) return;
    noticeShownRef.current = true;
    showToast(
      createdNotice.failedFiles ? t('req.sentWithFileErrors', { count: createdNotice.failedFiles }) : t('req.sent')
    );
  }, [createdNotice, showToast, t]);

  const summaryStamp = summary ? `${summary.updatedAt}|${summary.lastEvent?.id ?? ''}` : '';
  const detailStamp = detail ? `${detail.updatedAt}|${detail.lastEvent?.id ?? ''}` : '';
  useEffect(() => {
    if (!summaryStamp || !detailStamp || summaryStamp === detailStamp) return;
    let active = true;
    fetchRequest(id)
      .then((data) => active && setDetail(data))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [id, summaryStamp, detailStamp]);

  const back = () => navigate(SUPPORT_HOME_PATH);

  if (!detail) {
    return (
      <MainLayout>
        <div className="rq-page">
          <button type="button" className="rq-back" onClick={back}>
            <ArrowLeft size={16} aria-hidden="true" />
            {t('req.backToList')}
          </button>
          <div className="rq-card rq-placeholder">
            {loadError === 'not_found' ? t('req.errorNotFound') : loadError ? t('req.loadFailed') : t('req.loading')}
          </div>
        </div>
      </MainLayout>
    );
  }

  const p = detail.permissions;
  const me = user.extension;
  const mine = detail.requester === me || detail.createdBy === me;
  const open = isOpenStatus(detail.status);
  const lastNeedInfo = [...detail.events].reverse().find((ev) => ev.kind === 'status' && ev.status === 'need_info');
  const closingEvent = !open
    ? [...detail.events].reverse().find((ev) => ['status', 'approval'].includes(ev.kind) && ev.status === detail.status)
    : null;
  const filesById = new Map(detail.files.map((f) => [f.id, f]));
  const departmentName = detail.requesterDepartment ? getDepartmentName(detail.requesterDepartment) : '';

  const run = async (action, payload = {}) => {
    if (busy) return;
    setBusy(true);
    setActionError('');
    try {
      const next = await actOnRequest(id, action, payload);
      setForm(null);
      if (!next) {
        navigate(SUPPORT_HOME_PATH, { replace: true });
        return;
      }
      setDetail(next);
      showToast(t(`req.done.${action}`));
    } catch (err) {
      setActionError(t(requestErrorKey(err, 'req.errorAction')));
      if (err?.code === 'invalid_status' || err?.status === 403)
        fetchRequest(id)
          .then(setDetail)
          .catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  const startAction = (action) => {
    setActionError('');
    if (INSTANT_ACTIONS.includes(action)) {
      run(action);
      return;
    }
    const defaultRole =
      action === 'request_approval'
        ? APPROVER_ROLES.find((r) => r !== detail.handlerRole)
        : HANDLER_ROLES.find((r) => r !== detail.handlerRole);
    setForm({ action, note: '', role: defaultRole || '' });
  };

  const confirmForm = (e) => {
    e.preventDefault();
    if (!form) return;
    if (NOTE_REQUIRED.includes(form.action) && !form.note.trim()) {
      setActionError(t('req.errorNote'));
      return;
    }
    const payload = { note: form.note };
    if (form.action === 'request_approval' || form.action === 'transfer') payload.role = form.role;
    run(form.action, payload);
  };

  const sendComment = async (e) => {
    e?.preventDefault();
    const text = draft.trim();
    if ((!text && !files.length) || sending) return;
    setSending(true);
    setCommentError('');
    try {
      let next = detail;
      if (text) next = await commentOnRequest(id, text);
      let failed = 0;
      for (const file of files) {
        try {
          await uploadRequestFile(id, file);
        } catch {
          failed += 1;
        }
      }
      if (files.length) next = await fetchRequest(id);
      setDetail(next);
      setDraft('');
      setFiles([]);
      if (failed) setCommentError(t('req.sentWithFileErrors', { count: failed }));
      setTimeout(() => timelineEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
    } catch (err) {
      setCommentError(t(requestErrorKey(err, 'req.errorComment')));
    } finally {
      setSending(false);
    }
  };

  const pickFiles = (e) => {
    const { files: next, error } = addPendingFiles(files, e.target.files || []);
    setFiles(next);
    setCommentError(error ? t(error) : '');
    e.target.value = '';
  };

  const primary = p.handle ? PRIMARY_ACTION[detail.status] : null;
  const secondary = p.handle
    ? HANDLER_ACTIONS.filter((a) => a !== primary && ALLOWED_FROM[a].includes(detail.status))
    : [];
  const roleChoices =
    form?.action === 'request_approval'
      ? APPROVER_ROLES.filter((r) => r !== detail.handlerRole)
      : HANDLER_ROLES.filter((r) => r !== detail.handlerRole);
  const assigneeOptions = detail.handlers || [];

  return (
    <MainLayout>
      <div className="rq-page rq-detail">
        <h1 className="visually-hidden">{`${detail.code} ${detail.title}`}</h1>
        <button type="button" className="rq-back" onClick={back}>
          <ArrowLeft size={16} aria-hidden="true" />
          {t('req.backToList')}
        </button>

        <header className="rq-detail-head">
          <div className="rq-detail-badges">
            <RequestCode code={detail.code} />
            <RequestStatus status={detail.status} />
            <RequestPriority priority={detail.priority} />
          </div>
          <h2 className="rq-detail-title">{detail.title}</h2>
          <p className="rq-detail-meta">
            <GroupIcon groupId={detail.groupId} size={14} />
            {[
              detail.title !== detail.typeName ? detail.typeName : '',
              groupName(catalog, detail.groupId),
              t('req.sentBy', { name: detail.requesterName, time: formatDateTime(detail.createdAt) }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </header>

        <div className={`rq-detail-grid ${p.handle || p.approve ? 'actions-first' : ''}`}>
          <div className="rq-detail-main">
            {detail.status === 'need_info' && (
              <div className="rq-banner warn">
                <CircleAlert size={18} aria-hidden="true" />
                <div>
                  <strong>{mine ? t('req.banner.needInfoMine') : t('req.banner.needInfo')}</strong>
                  {lastNeedInfo?.text && <p>{lastNeedInfo.text}</p>}
                </div>
              </div>
            )}
            {detail.status === 'waiting_approval' && (
              <div className="rq-banner approval">
                <Hourglass size={18} aria-hidden="true" />
                <div>
                  <strong>
                    {p.approve
                      ? t('req.banner.approveMe')
                      : t('req.banner.waitingApproval', { unit: unitName(t, detail.approverRole) })}
                  </strong>
                  {detail.approvalBefore && (
                    <p>{t('req.banner.approvalBeforeHint', { unit: unitName(t, detail.handlerRole) })}</p>
                  )}
                </div>
              </div>
            )}
            {open && detail.handlerCount === 0 && (
              <div className="rq-banner info">
                <Headset size={18} aria-hidden="true" />
                <span>
                  {t(detail.adminFallback ? 'req.banner.noHandler' : 'req.banner.noHandlerWait', {
                    unit: unitName(t, detail.handlerRole),
                  })}
                </span>
              </div>
            )}
            {!open && (
              <div className={`rq-banner ${detail.status === 'completed' ? 'good' : 'muted'}`}>
                <div>
                  <strong>{t(`req.banner.closed.${detail.status}`, { time: formatDateTime(detail.closedAt) })}</strong>
                  {closingEvent?.text && <p>{closingEvent.text}</p>}
                </div>
              </div>
            )}

            <section className="rq-card">
              <h3 className="rq-card-title">{t('req.contentTitle')}</h3>
              <div className="rq-content">{detail.content}</div>
              {detail.files.length > 0 && (
                <>
                  <h4 className="rq-subtitle">{t('req.filesTitle', { count: detail.files.length })}</h4>
                  <ul className="rq-files">
                    {detail.files.map((file) => (
                      <FileItem key={file.id} file={file} />
                    ))}
                  </ul>
                </>
              )}
            </section>

            <section className="rq-card">
              <h3 className="rq-card-title">{t('req.historyTitle')}</h3>
              <ol className="rq-timeline">
                {detail.events.map((ev) => {
                  if (ev.kind === 'comment') {
                    const fromRequester = ev.actor === detail.requester;
                    return (
                      <li key={ev.id} className={`rq-ev comment ${fromRequester ? 'requester' : 'staff'}`}>
                        <span className="rq-ev-avatar">
                          <Avatar name={ev.actorName || ''} extension={ev.actor || ''} size={32} />
                        </span>
                        <div className="rq-comment">
                          <div className="rq-comment-head">
                            <strong>{ev.actorName || t('req.system')}</strong>
                            {fromRequester && <span className="rq-tag">{t('req.requesterTag')}</span>}
                            <time dateTime={ev.at}>{formatDateTime(ev.at)}</time>
                          </div>
                          <p className="rq-comment-text">{ev.text}</p>
                        </div>
                      </li>
                    );
                  }
                  const view = describeEvent(t, ev, detail);
                  const file = ev.kind === 'file' ? filesById.get(ev.data?.fileId) : null;
                  return (
                    <li key={ev.id} className={`rq-ev ${view.tone || ''}`}>
                      <span className="rq-ev-dot" aria-hidden="true" />
                      <div className="rq-ev-body">
                        <p className="rq-ev-text">
                          {view.text}
                          <time dateTime={ev.at}>{formatDateTime(ev.at)}</time>
                        </p>
                        {view.note && <p className="rq-ev-note">{view.note}</p>}
                        {ev.kind === 'file' &&
                          (file ? (
                            <ul className="rq-files inline">
                              <FileItem file={file} />
                            </ul>
                          ) : (
                            <p className="rq-ev-note">{ev.data?.name}</p>
                          ))}
                      </div>
                    </li>
                  );
                })}
              </ol>
              <div ref={timelineEndRef} />

              {p.comment ? (
                <form
                  className={`rq-composer ${detail.status === 'need_info' && mine ? 'highlight' : ''}`}
                  onSubmit={sendComment}
                >
                  <textarea
                    rows={3}
                    value={draft}
                    maxLength={COMMENT_MAX}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder={
                      detail.status === 'need_info' && mine ? t('req.replyInfoPlaceholder') : t('req.replyPlaceholder')
                    }
                    aria-label={t('req.replyPlaceholder')}
                    disabled={sending}
                  />
                  <PendingFiles
                    files={files}
                    disabled={sending}
                    onRemove={(index) => setFiles((prev) => prev.filter((_, i) => i !== index))}
                  />
                  {commentError && <div className="rq-error">{commentError}</div>}
                  <div className="rq-composer-actions">
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={sending}
                      title={t('req.attach')}
                    >
                      <Paperclip size={16} aria-hidden="true" />
                      {t('req.attach')}
                    </button>
                    <input ref={fileInputRef} type="file" multiple hidden onChange={pickFiles} />
                    <button
                      type="submit"
                      className="primary-btn"
                      disabled={sending || (!draft.trim() && !files.length)}
                    >
                      <SendHorizontal size={16} aria-hidden="true" />
                      {detail.status === 'need_info' && mine ? t('req.sendInfo') : t('req.sendReply')}
                    </button>
                  </div>
                </form>
              ) : (
                <p className="rq-muted rq-composer-off">{open ? t('req.replyNotAllowed') : t('req.replyClosed')}</p>
              )}
            </section>
          </div>

          <aside className="rq-detail-side">
            {(p.handle || p.approve || p.cancel) && (
              <section className="rq-card rq-actions">
                <h3 className="rq-card-title">{t('req.actionsTitle')}</h3>
                {form ? (
                  <form className="rq-action-form" onSubmit={confirmForm}>
                    <p className="rq-action-form-title">{t(`req.action.${form.action}`)}</p>
                    {(form.action === 'request_approval' || form.action === 'transfer') && (
                      <label className="rq-field">
                        <span className="rq-label">
                          {form.action === 'transfer' ? t('req.transferTo') : t('req.approvalFrom')}
                        </span>
                        <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                          {roleChoices.map((role) => (
                            <option key={role} value={role}>
                              {unitName(t, role)}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label className="rq-field">
                      <span className="rq-label">{t(`req.noteLabel.${form.action}`)}</span>
                      <textarea
                        rows={4}
                        value={form.note}
                        maxLength={NOTE_MAX}
                        onChange={(e) => setForm({ ...form, note: e.target.value })}
                        autoFocus
                      />
                    </label>
                    {actionError && <div className="rq-error">{actionError}</div>}
                    <div className="rq-action-form-buttons">
                      <button type="button" className="secondary-btn" onClick={() => setForm(null)} disabled={busy}>
                        {t('common.cancel')}
                      </button>
                      <button
                        type="submit"
                        className={
                          ['reject', 'decline', 'cancel'].includes(form.action) ? 'primary-btn danger' : 'primary-btn'
                        }
                        disabled={busy}
                      >
                        {t(`req.confirm.${form.action}`)}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="rq-action-list">
                    {p.approve && (
                      <>
                        <button
                          type="button"
                          className="primary-btn"
                          onClick={() => startAction('approve')}
                          disabled={busy}
                        >
                          {t('req.action.approve')}
                        </button>
                        <button
                          type="button"
                          className="secondary-btn"
                          onClick={() => startAction('decline')}
                          disabled={busy}
                        >
                          {t('req.action.decline')}
                        </button>
                      </>
                    )}
                    {primary && (
                      <button
                        type="button"
                        className="primary-btn"
                        onClick={() => startAction(primary)}
                        disabled={busy}
                      >
                        {t(`req.action.${primary === 'start' && detail.status === 'need_info' ? 'resume' : primary}`)}
                      </button>
                    )}
                    {secondary.map((action) => (
                      <button
                        key={action}
                        type="button"
                        className={`secondary-btn ${action === 'reject' ? 'rq-danger-text' : ''}`}
                        onClick={() => startAction(action)}
                        disabled={busy}
                      >
                        {action === 'transfer' && <ArrowRightLeft size={15} aria-hidden="true" />}
                        {t(`req.action.${action === 'start' && detail.status === 'need_info' ? 'resume' : action}`)}
                      </button>
                    ))}
                    {p.cancel && (
                      <button
                        type="button"
                        className="secondary-btn rq-danger-text"
                        onClick={() => startAction('cancel')}
                        disabled={busy}
                      >
                        {t('req.action.cancel')}
                      </button>
                    )}
                    {actionError && <div className="rq-error">{actionError}</div>}
                  </div>
                )}
              </section>
            )}

            <section className="rq-card">
              <h3 className="rq-card-title">{t('req.infoTitle')}</h3>
              <dl className="rq-info">
                <div>
                  <dt>{t('req.col.status')}</dt>
                  <dd>
                    <RequestStatus status={detail.status} />
                  </dd>
                </div>
                <div>
                  <dt>{t('req.col.priority')}</dt>
                  <dd>
                    {p.handle ? (
                      <select
                        className="rq-inline-select"
                        value={detail.priority}
                        onChange={(e) => run('priority', { priority: e.target.value })}
                        disabled={busy}
                        aria-label={t('req.col.priority')}
                      >
                        {PRIORITIES.map((value) => (
                          <option key={value} value={value}>
                            {t(`req.priority.${value}`)}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <RequestPriority priority={detail.priority} />
                    )}
                  </dd>
                </div>
                <div>
                  <dt>{t('req.col.unit')}</dt>
                  <dd>
                    {unitName(t, detail.handlerRole)}
                    {detail.handlerRole === 'manager' && departmentName && (
                      <span className="rq-muted"> · {departmentName}</span>
                    )}
                  </dd>
                </div>
                {detail.status === 'waiting_approval' && (
                  <div>
                    <dt>{t('req.waitingApprovalLabel')}</dt>
                    <dd>{unitName(t, detail.approverRole)}</dd>
                  </div>
                )}
                <div>
                  <dt>{t('req.col.assignee')}</dt>
                  <dd>
                    {p.handle && assigneeOptions.length > 0 ? (
                      <select
                        className="rq-inline-select"
                        value={detail.assignee || ''}
                        onChange={(e) => e.target.value && run('assign', { assignee: e.target.value })}
                        disabled={busy}
                        aria-label={t('req.col.assignee')}
                      >
                        {!detail.assignee && <option value="">{t('req.unassigned')}</option>}
                        {detail.assignee && !assigneeOptions.some((m) => m.username === detail.assignee) && (
                          <option value={detail.assignee}>{detail.assigneeName}</option>
                        )}
                        {assigneeOptions.map((m) => (
                          <option key={m.username} value={m.username}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      detail.assigneeName || <span className="rq-muted">{t('req.unassigned')}</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>{t('req.col.requester')}</dt>
                  <dd className="rq-person">
                    <Avatar name={detail.requesterName} extension={detail.requester} size={28} />
                    <span>
                      <strong>{detail.requesterName}</strong>
                      <span className="rq-muted">
                        {departmentName && `${departmentName} · `}
                        <span className="keycap">{detail.requesterUsername || detail.requester}</span>
                      </span>
                    </span>
                  </dd>
                </div>
                {detail.createdBy !== detail.requester && (
                  <div>
                    <dt>{t('req.createdByLabel')}</dt>
                    <dd>{detail.createdByName}</dd>
                  </div>
                )}
                <div>
                  <dt>{t('req.col.type')}</dt>
                  <dd>{detail.typeName}</dd>
                </div>
                <div>
                  <dt>{t('req.sentAt')}</dt>
                  <dd>{formatDateTime(detail.createdAt)}</dd>
                </div>
                <div>
                  <dt>{t('req.col.updated')}</dt>
                  <dd>{formatDateTime(detail.updatedAt)}</dd>
                </div>
                {detail.closedAt && (
                  <div>
                    <dt>{t('req.closedAt')}</dt>
                    <dd>{formatDateTime(detail.closedAt)}</dd>
                  </div>
                )}
                {detail.convId && canReplySupport() && (
                  <div>
                    <dt>{t('req.chatLabel')}</dt>
                    <dd>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => navigate(SUPPORT_INBOX_PATH, { state: { convId: detail.convId } })}
                      >
                        {t('req.openChat')}
                      </button>
                    </dd>
                  </div>
                )}
              </dl>
            </section>
          </aside>
        </div>
      </div>
      <Toast message={toast} />
    </MainLayout>
  );
}

export default SupportDetailPage;
