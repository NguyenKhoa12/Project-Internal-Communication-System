import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Headset, MessageCircle, SendHorizontal, X } from 'lucide-react';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { t } from '@/i18n';
import { formatClock, formatSeparator } from '@/utils/format';
import { attachmentPreview } from '@/utils/chatFiles';
import { SESSION_CHANGED_EVENT } from '@/services/authService';
import {
  CHAT_UPDATED_EVENT,
  countUnread,
  getSupportConvId,
  loadAllMessages,
  loadReadState,
  markConversationRead,
  sendMessage,
  SUPPORT_CHAT_ID,
} from '@/services/chatService';
import {
  fetchSupportOnline,
  SUPPORT_DONE_EVENT,
  SUPPORT_REOPENED_EVENT,
  supportRequestStart,
} from '@/services/supportService';
import './SupportChat.css';

const OPEN_KEY = 'support_chat_open';
const ONLINE_CHECK_MS = 60 * 1000;
const CHAT_PERMISSION = 'chat.use';
const SEPARATOR_GAP_MS = 20 * 60 * 1000;
const EMPTY = [];

// Mở sẵn khi chuyển trang nếu trước đó đang mở
function readOpen() {
  try {
    return sessionStorage.getItem(OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

function saveOpen(open) {
  try {
    sessionStorage.setItem(OPEN_KEY, open ? '1' : '0');
  } catch {}
}

function subscribe(callback) {
  window.addEventListener(CHAT_UPDATED_EVENT, callback);
  window.addEventListener(SESSION_CHANGED_EVENT, callback);
  return () => {
    window.removeEventListener(CHAT_UPDATED_EVENT, callback);
    window.removeEventListener(SESSION_CHANGED_EVENT, callback);
  };
}

const EVENT_TEXT = {
  [SUPPORT_DONE_EVENT]: 'support.eventDone',
  [SUPPORT_REOPENED_EVENT]: 'support.eventReopened',
};

// Nội dung hiển thị của một tin
function messageText(m) {
  if (m.event) return EVENT_TEXT[m.event.type] ? t(EVENT_TEXT[m.event.type]) : '';
  if (m.recalled) return t('chat.msg.recalled');
  if (m.text) return m.text;
  if (m.attachment) return attachmentPreview(m.attachment);
  if (m.meeting) return m.meeting.title || t('chat.startedVideoPreview');
  return '';
}

function needsSeparator(prev, current) {
  if (!prev) return true;
  return new Date(current.time) - new Date(prev.time) > SEPARATOR_GAP_MS;
}

// Nút nhắn tin với dịch vụ hỗ trợ
function SupportChat() {
  const user = useCurrentUser();
  const me = user.extension;
  const convId = me ? getSupportConvId(me) : '';
  const messages = useSyncExternalStore(subscribe, () => loadAllMessages()[convId] || EMPTY);
  const lastRead = useSyncExternalStore(subscribe, () => loadReadState()[me]?.[convId] || '');
  const [open, setOpen] = useState(readOpen);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [online, setOnline] = useState(null);
  const [showEarlier, setShowEarlier] = useState(false);
  const listRef = useRef(null);
  const inputRef = useRef(null);

  const unread = open ? 0 : countUnread(messages, me, lastRead);
  const requestStart = supportRequestStart(messages);
  const shown = showEarlier ? messages : messages.slice(requestStart);
  const enabled = Boolean(me) && me !== SUPPORT_CHAT_ID && user.permissions.includes(CHAT_PERMISSION);

  const toggle = (next) => {
    setOpen(next);
    saveOpen(next);
    if (!next) setShowEarlier(false);
  };

  useEffect(() => {
    if (!open || !enabled) return;
    markConversationRead(me, convId);
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [open, enabled, me, convId, messages]);

  useEffect(() => {
    if (!open || !enabled) return undefined;
    inputRef.current?.focus();
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      saveOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, enabled]);

  useEffect(() => {
    if (!open || !enabled) return undefined;
    let cancelled = false;
    const check = () =>
      fetchSupportOnline().then(
        (value) => {
          if (!cancelled) setOnline(value);
        },
        () => {
          if (!cancelled) setOnline(null);
        }
      );
    check();
    const timer = setInterval(check, ONLINE_CHECK_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [open, enabled]);

  if (!enabled) return null;

  const send = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setError('');
    try {
      await sendMessage(convId, { senderName: user.name, text });
      setDraft('');
    } catch (e) {
      if (e?.status === 429) setError(t('support.tooFast', { seconds: e.data?.retryAfter || 60 }));
      else setError(t('chat.sendFailed'));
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

  return (
    <div className="support-chat">
      {open && (
        <section className="support-panel" role="dialog" aria-label={t('support.title')}>
          <header className="support-header">
            <span className="support-header-icon">
              <Headset size={20} />
            </span>
            <div className="support-header-text">
              <strong>{t('support.title')}</strong>
              {online === null ? (
                <span>{t('support.subtitle')}</span>
              ) : (
                <span className="support-presence">
                  <span className={`support-presence-dot ${online ? 'online' : ''}`} />
                  {online ? t('support.online') : t('support.offline')}
                </span>
              )}
            </div>
            <button type="button" className="support-close" onClick={() => toggle(false)} title={t('common.close')}>
              <X size={18} />
            </button>
          </header>

          <div className="support-messages" ref={listRef}>
            <div className="support-msg theirs">
              <div className="support-bubble">{t('support.welcome')}</div>
            </div>
            {requestStart > 0 && (
              <button type="button" className="support-earlier" onClick={() => setShowEarlier((v) => !v)}>
                {showEarlier ? t('support.hideEarlier') : t('support.showEarlier')}
              </button>
            )}
            {shown.map((m, i) => {
              const mine = m.senderExt === me;
              return (
                <Fragment key={m.id}>
                  {needsSeparator(shown[i - 1], m) && (
                    <div className="support-separator">{formatSeparator(m.time)}</div>
                  )}
                  {m.event ? (
                    <div className={`support-event ${m.event.type}`} title={formatClock(m.time)}>
                      {messageText(m)}
                    </div>
                  ) : (
                    <div className={`support-msg ${mine ? 'mine' : 'theirs'}`}>
                      <div className="support-bubble" title={formatClock(m.time)}>
                        {messageText(m)}
                      </div>
                    </div>
                  )}
                </Fragment>
              );
            })}
          </div>

          {error && <div className="support-error">{error}</div>}

          <div className="support-composer">
            <textarea
              ref={inputRef}
              rows={1}
              value={draft}
              maxLength={4000}
              placeholder={t('support.placeholder')}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onInputKey}
            />
            <button
              type="button"
              className="support-send"
              onClick={send}
              disabled={!draft.trim() || sending}
              title={t('chat.send')}
            >
              <SendHorizontal size={18} />
            </button>
          </div>
        </section>
      )}

      <button
        type="button"
        className={`support-fab ${open ? 'active' : ''}`}
        onClick={() => toggle(!open)}
        aria-expanded={open}
        title={unread ? t('support.openUnread', { count: unread }) : t('support.open')}
        aria-label={unread ? t('support.openUnread', { count: unread }) : t('support.open')}
      >
        {open ? <X size={22} /> : <MessageCircle size={22} />}
        {unread > 0 && <span className="support-badge">{unread > 99 ? '99+' : unread}</span>}
      </button>
    </div>
  );
}

export default SupportChat;
