import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  ChevronDown,
  CircleCheck,
  FilePlus2,
  Headset,
  Info,
  RotateCcw,
  Search,
  SendHorizontal,
  Smile,
  ThumbsUp,
} from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import Avatar from '@/components/common/Avatar';
import { usePreferences } from '@/context/preferences';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { usePresence } from '@/hooks/usePresence';
import { firstName, formatDateTime, formatSeparator, isSameDay, shortAgo } from '@/utils/format';
import { isMobile } from '@/utils/mobile';
import {
  canReplySupport,
  getSupportStatuses,
  getSupportStore,
  getSupportThreads,
  isSupportLoaded,
  isSupportReply,
  refreshSupport,
  sendSupportReply,
  setSupportStatus,
  SUPPORT_DONE_EVENT,
  SUPPORT_REOPENED_EVENT,
  supportRequestStart,
} from '@/services/supportService';
import { loadStaff } from '@/services/staffService';
import { getChatId } from '@/services/chatService';
import { getDepartmentName, getPositionLabel } from '@/utils/labels';
import { attachmentPreview } from '@/utils/chatFiles';
import { RequestCode, RequestStatus } from './requestShared';
import { requestPath, SUPPORT_HOME_PATH, SUPPORT_NEW_PATH, useRequestData } from './requestUtils';
import { subscribeSupport } from './supportShared';
import '@/pages/chat/ChatPage.css';
import './SupportInboxPage.css';

const FILTERS = [
  { id: 'all', labelKey: 'common.all' },
  { id: 'open', labelKey: 'supportPage.filter.open' },
  { id: 'done', labelKey: 'supportPage.filter.done' },
];

const EMOJIS = [
  '😀',
  '😂',
  '😍',
  '🥰',
  '😎',
  '🤔',
  '😅',
  '😢',
  '😡',
  '👍',
  '👏',
  '🙏',
  '💪',
  '🙌',
  '🤝',
  '👀',
  '🎉',
  '❤️',
  '🔥',
  '✅',
  '📌',
  '📞',
  '📅',
  '☕',
];

const GROUP_GAP_MS = 5 * 60 * 1000;
const SEPARATOR_GAP_MS = 20 * 60 * 1000;
const COMPOSER_MAX_HEIGHT = 120;
const SECTIONS_OPEN = { details: true, linked: true };

const isDone = (thread) => thread.status === 'done';
const inFilter = (thread, filter) => filter === 'all' || (filter === 'done') === isDone(thread);

// Tin chỉ có emoji
function isEmojiOnly(text) {
  if (!text) return false;
  const compact = text.replace(/\s/g, '');
  return compact.length <= 12 && /^(\p{Extended_Pictographic}|‍|️)+$/u.test(compact);
}

// Nội dung hiển thị của một tin
function messageText(t, m) {
  if (m.recalled) return t('chat.msg.recalled');
  if (m.text) return m.text;
  if (m.attachment) return attachmentPreview(m.attachment);
  if (m.meeting) return m.meeting.title || t('chat.startedVideoPreview');
  return '';
}

// Dòng hệ thống đánh dấu đã hoàn thành / mở lại
function eventText(t, m) {
  const name = m.agentName || t('supportPage.supportPrefix');
  if (m.event.type === SUPPORT_DONE_EVENT) return t('supportPage.eventDone', { name });
  if (m.event.type === SUPPORT_REOPENED_EVENT) return t('supportPage.eventReopened', { name });
  return '';
}

// Dòng xem trước ở danh sách
function previewText(t, last, me) {
  if (last.event) return eventText(t, last);
  const body = messageText(t, last);
  if (!isSupportReply(last)) return body;
  if (last.agent === me) return `${t('chat.you')}: ${body}`;
  return `${firstName(last.agentName) || t('supportPage.supportPrefix')}: ${body}`;
}

// Gộp tin theo cụm
function buildRows(list) {
  const gap = (a, b) => new Date(b.time).getTime() - new Date(a.time).getTime();
  const needsSeparator = (prev, cur) => !prev || gap(prev, cur) > SEPARATOR_GAP_MS || !isSameDay(prev.time, cur.time);
  const sideOf = (m) => (isSupportReply(m) ? `agent:${m.agent || ''}` : 'user');
  const joins = (a, b) =>
    Boolean(a && b) &&
    !a.event &&
    !b.event &&
    sideOf(a) === sideOf(b) &&
    gap(a, b) <= GROUP_GAP_MS &&
    !needsSeparator(a, b);
  return list.map((m, i) => {
    const joinsPrev = joins(list[i - 1], m);
    const joinsNext = joins(m, list[i + 1]);
    let position = 'single';
    if (joinsPrev && joinsNext) position = 'middle';
    else if (joinsPrev) position = 'last';
    else if (joinsNext) position = 'first';
    return { m, position, own: isSupportReply(m), separator: needsSeparator(list[i - 1], m) };
  });
}

// Trạng thái đoạn chat
function ThreadStatus({ done }) {
  const { t } = usePreferences();
  return (
    <span className={`rq-status ${done ? 'completed' : 'in_progress'}`}>
      {t(done ? 'supportPage.status.done' : 'supportPage.status.open')}
    </span>
  );
}

function InfoSection({ title, open, onToggle, children }) {
  return (
    <section className="ms-info-section">
      <button type="button" className="ms-info-section-header" onClick={onToggle} aria-expanded={open}>
        <span>{title}</span>
        <ChevronDown size={18} className={open ? 'open' : ''} />
      </button>
      {open && <div className="ms-info-section-body">{children}</div>}
    </section>
  );
}

// Trang Tiếp nhận hỗ trợ
function SupportInboxPage() {
  const { t } = usePreferences();
  const user = useCurrentUser();
  const location = useLocation();
  const navigate = useNavigate();
  const online = usePresence();
  const canReply = canReplySupport();
  const all = useSyncExternalStore(subscribeSupport, getSupportStore);
  const statuses = useSyncExternalStore(subscribeSupport, getSupportStatuses);
  const { requests } = useRequestData();
  const threads = useMemo(() => getSupportThreads(all, statuses), [all, statuses]);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(() => location.state?.convId || '');
  const [threadOpen, setThreadOpen] = useState(() => Boolean(location.state?.convId));
  const [navState, setNavState] = useState(location.state);
  const [showInfo, setShowInfo] = useState(() => window.innerWidth >= 1200);
  const [sections, setSections] = useState(SECTIONS_OPEN);
  const [earlierFor, setEarlierFor] = useState('');
  const [showEmoji, setShowEmoji] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [drafts, setDrafts] = useState({});
  const [sending, setSending] = useState(false);
  const [errorKey, setErrorKey] = useState('');
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const emojiRef = useRef(null);

  if (location.state !== navState) {
    const state = location.state;
    setNavState(state);
    if (state?.convId) {
      setSelectedId(state.convId);
      setThreadOpen(true);
    }
  }

  useEffect(() => {
    refreshSupport().then(
      () => setLoadError(false),
      () => setLoadError(true)
    );
  }, []);

  const staff = loadStaff();
  const personOf = (id) => staff.find((p) => getChatId(p) === id || p.extension === id) || null;
  const photoKey = (username, person) => person?.extension || username;
  const isOnline = (username, person) =>
    online.has(username) || Boolean(person?.extension && online.has(person.extension));
  // Đang chờ trả lời
  const awaitsReply = (thread) => thread.needsReply && thread.requester !== user.extension;

  const keyword = search.trim().toLowerCase();
  const matchesSearch = (thread) => {
    if (!keyword) return true;
    const person = personOf(thread.requester);
    return [thread.requesterName, thread.requester, person ? getDepartmentName(person.department) : ''].some((value) =>
      String(value || '')
        .toLowerCase()
        .includes(keyword)
    );
  };
  const shown = threads.filter((thread) => inFilter(thread, filter) && matchesSearch(thread));
  const selected = threads.find((thread) => thread.convId === selectedId) || shown[0] || null;
  const convId = selected?.convId || '';
  const person = selected ? personOf(selected.requester) : null;
  const selectedPhoto = selected ? photoKey(selected.requester, person) : '';
  const selectedOnline = selected ? isOnline(selected.requester, person) : false;
  const department = person ? getDepartmentName(person.department) : '';
  const personSub = person
    ? `${getPositionLabel(person.position) || t('chat.staffFallback')} · ${department}`
    : selected?.requester || '';
  const done = selected ? isDone(selected) : false;
  const statusInfo = selected?.statusInfo;
  let updatedText = '';
  if (statusInfo?.updatedAt) {
    const time = formatDateTime(statusInfo.updatedAt);
    updatedText = statusInfo.updatedByName
      ? t('supportPage.updatedBy', { name: statusInfo.updatedByName, time })
      : t('supportPage.autoReopened', { time });
  }
  const linkedRequests = selected ? requests.filter((r) => r.convId === convId) : [];
  const messages = selected ? all[convId] || [] : [];
  const requestStart = supportRequestStart(messages);
  const showEarlier = requestStart > 0 && earlierFor === convId;
  const visible = showEarlier ? messages : messages.slice(requestStart);
  const rows = buildRows(visible);
  const draft = drafts[convId] || '';
  const ownRequest = selected?.requester === user.extension;
  const loaded = isSupportLoaded();

  let emptyKey = 'supportPage.empty';
  if (keyword) emptyKey = 'chat.emptySearch';
  else if (filter !== 'all') emptyKey = 'supportPage.emptyFilter';

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [convId, visible.length, threadOpen]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, COMPOSER_MAX_HEIGHT)}px`;
  }, [draft, convId, threadOpen]);

  useEffect(() => {
    if (!showEmoji) return undefined;
    const onDown = (e) => {
      if (emojiRef.current && !emojiRef.current.contains(e.target)) setShowEmoji(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [showEmoji]);

  const open = (id) => {
    setSelectedId(id);
    setThreadOpen(true);
    setShowEmoji(false);
    setErrorKey('');
    if (!isMobile()) setTimeout(() => inputRef.current?.focus(), 0);
  };

  // Nút quay lại trên điện thoại
  const backToList = () => {
    setThreadOpen(false);
    setShowInfo(false);
  };

  // Hoàn thành / mở lại
  const changeStatus = async () => {
    if (!selected || statusBusy) return;
    setStatusBusy(true);
    setErrorKey('');
    try {
      await setSupportStatus(convId, done ? 'in_progress' : 'done');
    } catch {
      setErrorKey('supportPage.statusFailed');
    } finally {
      setStatusBusy(false);
    }
  };

  // Tạo yêu cầu hộ người đã nhắn
  const createRequestFor = (thread) =>
    navigate(SUPPORT_NEW_PATH, {
      state: { onBehalfOf: thread.requester, onBehalfName: thread.requesterName, convId: thread.convId },
    });

  const setDraft = (value) => {
    if (convId) setDrafts((prev) => ({ ...prev, [convId]: value }));
  };

  // Gửi tin nhắn
  const send = async (preset) => {
    const text = (preset ?? draft).trim();
    if (!selected || !text || sending || ownRequest) return;
    const target = convId;
    setSending(true);
    setErrorKey('');
    try {
      await sendSupportReply(target, text);
      if (preset === undefined) setDrafts((prev) => ({ ...prev, [target]: '' }));
    } catch {
      setErrorKey('supportPage.sendFailed');
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  };

  const onInputKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };

  const insertEmoji = (emoji) => {
    setDraft(draft + emoji);
    inputRef.current?.focus();
  };

  const toggleSection = (key) => setSections((prev) => ({ ...prev, [key]: !prev[key] }));

  const renderBody = (m, own, position) => {
    const title = formatDateTime(m.time);
    const side = own ? 'own' : 'other';
    if (m.recalled) {
      return (
        <div className={`ms-bubble ms-recalled ${side} ${position}`} title={title}>
          {t('chat.msg.recalled')}
        </div>
      );
    }
    if (!m.attachment && !m.meeting && isEmojiOnly(m.text)) {
      return (
        <div className="ms-emoji-only" title={title}>
          {m.text}
        </div>
      );
    }
    return (
      <div className={`ms-bubble ${side} ${position}`} title={title}>
        {messageText(t, m)}
      </div>
    );
  };

  if (!canReply) return <Navigate to={SUPPORT_HOME_PATH} replace />;

  const statusLabel = t(done ? 'supportPage.action.reopen' : 'supportPage.action.done');
  const statusHint = t(done ? 'supportPage.action.reopenHint' : 'supportPage.action.doneHint');

  return (
    <MainLayout fullBleed>
      <div className={`ms-layout sp-inbox ${threadOpen ? 'thread-open' : ''}`}>
        <aside className="ms-sidebar">
          <div className="ms-sidebar-header">
            <div className="ms-sidebar-top">
              <h1 className="ms-sidebar-title">{t('supportPage.tabRequests')}</h1>
            </div>
            <label className="ms-search">
              <Search size={16} />
              <input
                autoComplete="off"
                type="text"
                placeholder={t('common.search')}
                aria-label={t('common.search')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
          </div>

          <div className="ms-filters" role="tablist" aria-label={t('supportPage.tabRequests')}>
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={filter === f.id}
                className={`ms-filter ${filter === f.id ? 'active' : ''}`}
                onClick={() => setFilter(f.id)}
              >
                {t(f.labelKey)}
              </button>
            ))}
          </div>

          <div className="ms-conv-list">
            {loadError && (
              <div className="ms-send-error ms-list-error" role="alert">
                {t('supportPage.loadFailed')}
              </div>
            )}
            {!loaded && !loadError && (
              <div className="ms-list-empty" role="status">
                {t('chat.loading')}
              </div>
            )}
            {loaded && !shown.length && <div className="ms-list-empty">{t(emptyKey)}</div>}
            {shown.map((thread) => {
              const p = personOf(thread.requester);
              const waiting = awaitsReply(thread);
              return (
                <button
                  key={thread.convId}
                  type="button"
                  className={`ms-conv ${thread.convId === convId ? 'active' : ''} ${waiting ? 'unread' : ''}`}
                  onClick={() => open(thread.convId)}
                  title={thread.requesterName}
                >
                  <Avatar
                    name={thread.requesterName}
                    extension={photoKey(thread.requester, p)}
                    size={48}
                    online={isOnline(thread.requester, p)}
                  />
                  <span className="ms-conv-body">
                    <span className="ms-conv-name">{thread.requesterName}</span>
                    <span className="ms-conv-preview">
                      <span className="ms-conv-text">{previewText(t, thread.last, user.extension)}</span>
                      <span className="ms-conv-time">&nbsp;· {shortAgo(thread.last.time)}</span>
                    </span>
                  </span>
                  {filter === 'all' && isDone(thread) && (
                    <span className="sp-conv-done" role="img" aria-label={t('supportPage.status.done')}>
                      <CircleCheck size={16} aria-hidden="true" />
                    </span>
                  )}
                  {waiting && <span className="ms-unread-dot" role="img" aria-label={t('supportPage.waiting')} />}
                </button>
              );
            })}
          </div>
        </aside>

        <section className="ms-main">
          {!selected ? (
            <div className="ms-placeholder">
              <Headset size={40} />
              <span>{loaded ? t(threads.length ? 'supportPage.pick' : 'supportPage.empty') : t('chat.loading')}</span>
              <span className="sp-placeholder-hint">
                {t(user.isAdmin ? 'supportPage.subtitleAdmin' : 'supportPage.subtitle')}
              </span>
            </div>
          ) : (
            <>
              <header className="ms-thread-header">
                <button
                  type="button"
                  className="ms-icon-btn ms-back"
                  onClick={backToList}
                  title={t('supportPage.back')}
                  aria-label={t('supportPage.back')}
                >
                  <ArrowLeft size={20} />
                </button>
                <Avatar name={selected.requesterName} extension={selectedPhoto} size={40} online={selectedOnline} />
                <div className="ms-thread-title">
                  <span className="ms-thread-name">{selected.requesterName}</span>
                  <span className="ms-thread-sub sp-thread-sub">
                    <ThreadStatus done={done} />
                    {department && <span className="sp-thread-dept">· {department}</span>}
                  </span>
                </div>
                <div className="ms-thread-actions">
                  {!ownRequest && (
                    <button
                      type="button"
                      className="ms-icon-btn"
                      onClick={() => createRequestFor(selected)}
                      title={t('supportInbox.createHint')}
                      aria-label={t('supportInbox.create')}
                    >
                      <FilePlus2 size={20} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="ms-icon-btn"
                    onClick={changeStatus}
                    disabled={statusBusy}
                    title={statusHint}
                    aria-label={statusLabel}
                  >
                    {done ? <RotateCcw size={20} /> : <CircleCheck size={20} />}
                  </button>
                  <button
                    type="button"
                    className={`ms-icon-btn ${showInfo ? 'active' : ''}`}
                    onClick={() => setShowInfo((v) => !v)}
                    title={t('chat.info')}
                    aria-label={t('chat.info')}
                    aria-pressed={showInfo}
                  >
                    <Info size={20} />
                  </button>
                </div>
              </header>

              <div className="ms-messages" ref={listRef}>
                {(requestStart === 0 || showEarlier) && (
                  <div className="ms-intro">
                    <Avatar name={selected.requesterName} extension={selectedPhoto} size={72} />
                    <span className="ms-intro-name">{selected.requesterName}</span>
                    <span className="ms-intro-sub">{personSub}</span>
                  </div>
                )}
                {requestStart > 0 && (
                  <button type="button" className="sp-earlier" onClick={() => setEarlierFor(showEarlier ? '' : convId)}>
                    {t(showEarlier ? 'supportPage.hideEarlier' : 'supportPage.showEarlier')}
                  </button>
                )}
                {rows.map(({ m, position, own, separator }) => (
                  <Fragment key={m.id}>
                    {separator && <div className="ms-separator">{formatSeparator(m.time)}</div>}
                    {m.event ? (
                      <div
                        className={`ms-event ${m.event.type === SUPPORT_DONE_EVENT ? 'sp-event-done' : ''}`}
                        title={formatDateTime(m.time)}
                      >
                        {eventText(t, m)}
                      </div>
                    ) : (
                      <div className={`ms-row ${own ? 'own' : ''} ${position}`}>
                        {!own && (
                          <span className="ms-row-avatar">
                            {(position === 'last' || position === 'single') && (
                              <Avatar name={selected.requesterName} extension={selectedPhoto} size={28} />
                            )}
                          </span>
                        )}
                        <div className="ms-row-content">
                          {own && m.agent !== user.extension && (position === 'first' || position === 'single') && (
                            <span className="ms-sender sp-agent">{m.agentName || t('supportPage.supportPrefix')}</span>
                          )}
                          {renderBody(m, own, position)}
                        </div>
                      </div>
                    )}
                  </Fragment>
                ))}
              </div>

              {errorKey && (
                <div className="ms-send-error" role="alert">
                  {t(errorKey)}
                </div>
              )}
              {ownRequest ? (
                <div className="ms-composer-locked">
                  <Ban size={16} />
                  {t('supportPage.ownRequest')}
                </div>
              ) : (
                <div className={`ms-composer ${draft.trim() ? 'typing' : ''}`}>
                  <div className="ms-input-wrap">
                    <textarea
                      ref={inputRef}
                      rows={1}
                      value={draft}
                      maxLength={4000}
                      placeholder="Aa"
                      title={t('supportPage.sendHint')}
                      aria-label={t('supportPage.placeholder')}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={onInputKey}
                    />
                    <div className="ms-emoji-wrap" ref={emojiRef}>
                      <button
                        type="button"
                        className="ms-icon-btn small"
                        onClick={() => setShowEmoji((v) => !v)}
                        title={t('chat.emoji')}
                        aria-label={t('chat.emoji')}
                        aria-expanded={showEmoji}
                      >
                        <Smile size={20} />
                      </button>
                      {showEmoji && (
                        <div className="ms-emoji-popover">
                          {EMOJIS.map((emoji) => (
                            <button key={emoji} type="button" onClick={() => insertEmoji(emoji)}>
                              {emoji}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                  {draft.trim() ? (
                    <button
                      type="button"
                      className="ms-icon-btn"
                      onClick={() => send()}
                      disabled={sending}
                      title={t('chat.send')}
                      aria-label={t('chat.send')}
                    >
                      <SendHorizontal size={20} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="ms-icon-btn"
                      onClick={() => send('👍')}
                      disabled={sending}
                      title={t('chat.sendLike')}
                      aria-label={t('chat.sendLike')}
                    >
                      <ThumbsUp size={20} />
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </section>

        {selected && showInfo && (
          <aside className="ms-info" aria-label={t('chat.info')}>
            <div className="ms-info-profile">
              <Avatar name={selected.requesterName} extension={selectedPhoto} size={80} online={selectedOnline} />
              <span className="ms-info-name">{selected.requesterName}</span>
              <span className="ms-info-sub">{personSub}</span>
            </div>

            <div className="ms-info-actions">
              <button
                type="button"
                className="ms-info-action"
                onClick={changeStatus}
                disabled={statusBusy}
                title={statusHint}
              >
                <span className="ms-info-action-icon">
                  {done ? <RotateCcw size={18} /> : <CircleCheck size={18} />}
                </span>
                {statusLabel}
              </button>
              {!ownRequest && (
                <button
                  type="button"
                  className="ms-info-action"
                  onClick={() => createRequestFor(selected)}
                  title={t('supportInbox.createHint')}
                >
                  <span className="ms-info-action-icon">
                    <FilePlus2 size={18} />
                  </span>
                  {t('supportInbox.create')}
                </button>
              )}
            </div>

            <InfoSection title={t('common.details')} open={sections.details} onToggle={() => toggleSection('details')}>
              <div className="ms-info-row">
                <span>{t('req.col.status')}</span>
                <ThreadStatus done={done} />
              </div>
              {updatedText && (
                <div className="ms-info-row">
                  <span>{t('req.col.updated')}</span>
                  <span>{updatedText}</span>
                </div>
              )}
              <div className="ms-info-row">
                <span>{t('settings.username')}</span>
                <span className="keycap">{person?.username || selected.requester}</span>
              </div>
              {department && (
                <div className="ms-info-row">
                  <span>{t('staffPage.department')}</span>
                  <span>{department}</span>
                </div>
              )}
            </InfoSection>

            {linkedRequests.length > 0 && (
              <InfoSection
                title={t('supportInbox.linkedTitle')}
                open={sections.linked}
                onToggle={() => toggleSection('linked')}
              >
                <ul className="sp-linked-list">
                  {linkedRequests.map((request) => (
                    <li key={request.id}>
                      <button type="button" className="sp-linked" onClick={() => navigate(requestPath(request.id))}>
                        <span className="sp-linked-top">
                          <RequestCode code={request.code} />
                          <RequestStatus status={request.status} />
                        </span>
                        <span className="sp-linked-title">{request.title}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </InfoSection>
            )}
          </aside>
        )}
      </div>
    </MainLayout>
  );
}

export default SupportInboxPage;
