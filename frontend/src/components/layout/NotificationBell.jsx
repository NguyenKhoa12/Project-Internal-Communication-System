import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  CalendarClock,
  CheckCheck,
  ChevronRight,
  ClipboardList,
  Headset,
  MessageSquare,
  Video,
  X,
} from 'lucide-react';
import { getCurrentUser } from '@/utils/currentUser';
import { formatAssignmentTime, formatDateTime, timeAgo } from '@/utils/format';
import { usePreferences } from '@/context/preferences';
import { useAssignmentAlerts } from '@/hooks/useAssignmentAlerts';
import { useChatUnread } from '@/hooks/useChatUnread';
import { useConferenceInvites } from '@/hooks/useConferenceInvites';
import { useRequestsNeedingMe, useSupportRequestsWaiting } from '@/hooks/useSupportWaiting';
import { CategoryIconBadge } from '@/components/common/NewsCategory';
import {
  getNotificationsForUser,
  isNotificationsLoaded,
  markAllAsRead,
  NOTI_UPDATED_EVENT,
} from '@/services/notificationService';
import {
  ASSIGNMENTS_UPDATED_EVENT,
  getUnseenAssignments,
  isAssignmentsLoaded,
  markAssignmentsSeen,
} from '@/services/assignmentService';
import { STAFF_UPDATED_EVENT } from '@/services/staffService';
import { CHAT_INVITED_EVENT } from '@/services/chatService';
import {
  CONF_UPDATED_EVENT,
  getRoomStatus,
  getUnseenInvites,
  isRoomsLoaded,
  markInvitesSeen,
} from '@/services/conferenceService';
import { loadSettings } from '@/services/settingsService';
import { getSupportAlerts, isSupportLoaded, SUPPORT_UPDATED_EVENT } from '@/services/supportService';
import { getRequestAlerts, isRequestsLoaded, REQUESTS_UPDATED_EVENT } from '@/services/supportRequestService';
import { SESSION_CHANGED_EVENT } from '@/services/authService';
import { onResetStores } from '@/utils/storage';
import { getTargetLabel } from '@/utils/labels';
import './NotificationBell.css';

const TOAST_DURATION = 6000;
const MAX_TOASTS = 3;

let toastList = [];
const toastListeners = new Set();
const toastTimers = new Map();

function emitToasts() {
  toastListeners.forEach((listener) => listener());
}

function subscribeToasts(listener) {
  toastListeners.add(listener);
  return () => toastListeners.delete(listener);
}

const getToasts = () => toastList;

function removeToast(id) {
  clearTimeout(toastTimers.get(id));
  toastTimers.delete(id);
  if (!toastList.some((t) => t.id === id)) return;
  toastList = toastList.filter((t) => t.id !== id);
  emitToasts();
}

// Hiện popup thông báo
function addToasts(items) {
  if (items.length === 0) return;
  toastList = [...items, ...toastList].slice(0, MAX_TOASTS);
  items.forEach((item) => {
    clearTimeout(toastTimers.get(item.id));
    toastTimers.set(
      item.id,
      setTimeout(() => removeToast(item.id), TOAST_DURATION)
    );
  });
  emitToasts();
}

onResetStores(() => {
  toastTimers.forEach((timer) => clearTimeout(timer));
  toastTimers.clear();
  toastList = [];
  emitToasts();
});

// Cài đặt thông báo
function loadNotificationSettings() {
  const settings = loadSettings();
  return {
    sound: settings.notificationSound !== false,
    popup: settings.notificationPopup !== false,
  };
}

// Âm báo
function playChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const start = ctx.currentTime;
    [880, 1320].forEach((freq, i) => {
      const t = start + i * 0.14;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.15, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.4);
    });
    setTimeout(() => ctx.close(), 1000);
  } catch {}
}

function countUnread(list, extension) {
  return list.filter((n) => !n.readBy.includes(extension)).length;
}

// Khóa thông báo phân công
const alertKey = (a) => `${a.id}:${a.updatedAt}`;

// Phân công vừa giao hay vừa được sửa
const assignmentLabel = (a) => (a.createdAt === a.updatedAt ? 'bell.assignmentNew' : 'bell.assignmentChanged');

// Giờ họp của lời mời
const inviteTime = (room, t) =>
  getRoomStatus(room) === 'live' ? t('conf.status.live') : formatDateTime(room.startTime);

// Nội dung popup của hộp thư hỗ trợ
function supportToastText(alert, t) {
  const { thread } = alert;
  return {
    label: t('bell.supportRequest', { name: thread.requesterName }),
    title: thread.last.text || t('bell.supportOpen'),
  };
}

// Nội dung popup của yêu cầu hỗ trợ
function requestToastText(alert, t) {
  const r = alert.request;
  const title = `${r.code} · ${r.title}`;
  const last = r.lastEvent || {};
  switch (alert.kind) {
    case 'new':
      return { label: t('bell.requestNew', { name: r.requesterName }), title };
    case 'approval':
      return { label: t('bell.requestApproval', { name: r.requesterName }), title };
    case 'assigned':
      return { label: t('bell.requestAssigned'), title };
    case 'reply':
      return { label: t('bell.requestReply', { name: r.requesterName }), title };
    default:
      if (last.kind === 'comment' || last.kind === 'file') return { label: t('bell.requestComment'), title };
      if (last.kind === 'created') return { label: t('bell.requestCreatedForYou', { name: r.createdByName }), title };
      if (last.kind === 'transfer') return { label: t('bell.requestTransferred'), title };
      return { label: t('bell.requestStatus', { status: t(`req.status.${r.status}`) }), title };
  }
}

function NotificationBell() {
  const navigate = useNavigate();
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('all');
  const [user, setUser] = useState(getCurrentUser);
  const [notifications, setNotifications] = useState(() => getNotificationsForUser(getCurrentUser()));
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, getToasts);
  const [ringing, setRinging] = useState(false);
  const chatUnread = useChatUnread();
  const assignmentAlerts = useAssignmentAlerts();
  const meetingInvites = useConferenceInvites();
  const supportWaiting = useSupportRequestsWaiting();
  const requestsNeedingMe = useRequestsNeedingMe();
  const wrapperRef = useRef(null);
  const knownIdsRef = useRef(new Set());
  const knownAlertsRef = useRef(new Set());
  const knownInvitesRef = useRef(new Set());
  const knownSupportRef = useRef(new Set());
  const knownRequestsRef = useRef(new Set());
  const unreadRef = useRef(0);

  useEffect(() => {
    const u = getCurrentUser();
    const initial = getNotificationsForUser(u);
    knownIdsRef.current = new Set(initial.map((n) => n.id));
    unreadRef.current = countUnread(initial, u.extension);
    knownAlertsRef.current = new Set(getUnseenAssignments(u.staffId).map(alertKey));
    knownInvitesRef.current = new Set(getUnseenInvites(u).map((r) => r.id));
    knownSupportRef.current = new Set(getSupportAlerts().map((a) => a.key));
    knownRequestsRef.current = new Set(getRequestAlerts().map((a) => a.key));
    let notiBaseline = isNotificationsLoaded();
    let alertBaseline = isAssignmentsLoaded();
    let inviteBaseline = isRoomsLoaded();
    let supportBaseline = isSupportLoaded();
    let requestBaseline = isRequestsLoaded();

    const refresh = () => {
      const current = getCurrentUser();
      const list = getNotificationsForUser(current);
      setUser(current);
      setNotifications(list);

      if (!notiBaseline) {
        if (!isNotificationsLoaded()) return;
        notiBaseline = true;
        list.forEach((n) => knownIdsRef.current.add(n.id));
        unreadRef.current = countUnread(list, current.extension);
        return;
      }

      const unread = countUnread(list, current.extension);
      if (unread > unreadRef.current) setRinging(true);
      unreadRef.current = unread;

      const fresh = list.filter(
        (n) =>
          !knownIdsRef.current.has(n.id) && !n.readBy.includes(current.extension) && n.senderExt !== current.extension
      );
      list.forEach((n) => knownIdsRef.current.add(n.id));
      if (fresh.length === 0) return;

      const settings = loadNotificationSettings();
      if (settings.sound) playChime();
      if (settings.popup) addToasts(fresh);
    };

    // Vừa được thêm vào một nhóm chat
    const onInvited = ({ detail }) => {
      const settings = loadNotificationSettings();
      setRinging(true);
      if (settings.sound) playChime();
      if (!settings.popup) return;
      addToasts([{ id: `chat-${detail.convId}-${Date.now()}`, chat: detail }]);
    };

    // Vừa được giao một phân công
    const onAssignments = () => {
      const list = getUnseenAssignments(getCurrentUser().staffId);
      if (!alertBaseline) {
        if (!isAssignmentsLoaded()) return;
        alertBaseline = true;
        list.forEach((a) => knownAlertsRef.current.add(alertKey(a)));
        return;
      }
      const fresh = list.filter((a) => !knownAlertsRef.current.has(alertKey(a)));
      list.forEach((a) => knownAlertsRef.current.add(alertKey(a)));
      if (fresh.length === 0) return;
      const settings = loadNotificationSettings();
      setRinging(true);
      if (settings.sound) playChime();
      if (!settings.popup) return;
      addToasts(fresh.map((a) => ({ id: `assignment-${alertKey(a)}`, assignment: a })));
    };

    // Vừa được mời vào một cuộc họp
    const onInvites = () => {
      const list = getUnseenInvites(getCurrentUser());
      if (!inviteBaseline) {
        if (!isRoomsLoaded()) return;
        inviteBaseline = true;
        list.forEach((r) => knownInvitesRef.current.add(r.id));
        return;
      }
      const fresh = list.filter((r) => !knownInvitesRef.current.has(r.id));
      list.forEach((r) => knownInvitesRef.current.add(r.id));
      if (fresh.length === 0) return;
      const settings = loadNotificationSettings();
      setRinging(true);
      if (settings.sound) playChime();
      if (!settings.popup) return;
      addToasts(fresh.map((r) => ({ id: `meeting-${r.id}`, meeting: r })));
    };

    // Thông báo hộp thư hỗ trợ
    const onSupport = () => {
      const list = getSupportAlerts();
      if (!supportBaseline) {
        if (!isSupportLoaded()) return;
        supportBaseline = true;
        list.forEach((a) => knownSupportRef.current.add(a.key));
        return;
      }
      const fresh = list.filter((a) => !knownSupportRef.current.has(a.key));
      list.forEach((a) => knownSupportRef.current.add(a.key));
      if (fresh.length === 0) return;
      const settings = loadNotificationSettings();
      setRinging(true);
      if (settings.sound) playChime();
      if (!settings.popup) return;
      addToasts(fresh.map((a) => ({ id: `support-${a.key}`, support: a })));
    };

    // Thông báo yêu cầu hỗ trợ
    const onRequests = () => {
      const list = getRequestAlerts();
      if (!requestBaseline) {
        if (!isRequestsLoaded()) return;
        requestBaseline = true;
        list.forEach((a) => knownRequestsRef.current.add(a.key));
        return;
      }
      const fresh = list.filter((a) => !knownRequestsRef.current.has(a.key));
      list.forEach((a) => knownRequestsRef.current.add(a.key));
      if (fresh.length === 0) return;
      const settings = loadNotificationSettings();
      setRinging(true);
      if (settings.sound) playChime();
      if (!settings.popup) return;
      addToasts(fresh.map((a) => ({ id: `request-${a.key}`, request: a })));
    };

    window.addEventListener(NOTI_UPDATED_EVENT, refresh);
    window.addEventListener(CONF_UPDATED_EVENT, onInvites);
    window.addEventListener(STAFF_UPDATED_EVENT, refresh);
    window.addEventListener(CHAT_INVITED_EVENT, onInvited);
    window.addEventListener(ASSIGNMENTS_UPDATED_EVENT, onAssignments);
    window.addEventListener(SUPPORT_UPDATED_EVENT, onSupport);
    window.addEventListener(SESSION_CHANGED_EVENT, onSupport);
    window.addEventListener(REQUESTS_UPDATED_EVENT, onRequests);
    window.addEventListener('storage', refresh);
    const interval = setInterval(refresh, 5000);
    return () => {
      window.removeEventListener(NOTI_UPDATED_EVENT, refresh);
      window.removeEventListener(CONF_UPDATED_EVENT, onInvites);
      window.removeEventListener(STAFF_UPDATED_EVENT, refresh);
      window.removeEventListener(CHAT_INVITED_EVENT, onInvited);
      window.removeEventListener(ASSIGNMENTS_UPDATED_EVENT, onAssignments);
      window.removeEventListener(SUPPORT_UPDATED_EVENT, onSupport);
      window.removeEventListener(SESSION_CHANGED_EVENT, onSupport);
      window.removeEventListener(REQUESTS_UPDATED_EVENT, onRequests);
      window.removeEventListener('storage', refresh);
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    function handleClickOutside(e) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const unreadCount = countUnread(notifications, user.extension) + assignmentAlerts.length + meetingInvites.length;
  const shown = tab === 'unread' ? notifications.filter((n) => !n.readBy.includes(user.extension)) : notifications;

  // Mở bài viết
  const openArticle = (id) => {
    setOpen(false);
    removeToast(id);
    navigate(`/news?article=${id}`);
  };

  const dismissToast = (id) => removeToast(id);

  // Mở thời khóa biểu ở tuần và bảng có phân công đó
  const openSchedule = (assignment, toastId) => {
    setOpen(false);
    if (toastId) dismissToast(toastId);
    navigate('/schedule', { state: { date: assignment.date, startTime: assignment.startTime } });
  };

  const markAllRead = () => {
    markAllAsRead(user);
    markAssignmentsSeen(user.staffId);
    markInvitesSeen(meetingInvites.map((r) => r.id));
  };

  // Mở lời mời họp
  const openMeeting = (room, toastId) => {
    setOpen(false);
    if (toastId) dismissToast(toastId);
    markInvitesSeen([room.id]);
    navigate(getRoomStatus(room) === 'live' ? `/conference/${room.code}` : '/conference');
  };

  // Mở nhóm chat vừa được thêm vào
  const openGroup = (toast) => {
    setOpen(false);
    dismissToast(toast.id);
    navigate('/chat', { state: { convId: toast.chat.convId } });
  };

  // Mở trang hỗ trợ
  const openSupport = (path, state, toastId) => {
    setOpen(false);
    if (toastId) dismissToast(toastId);
    navigate(path, state ? { state } : undefined);
  };

  const openSupportAlert = (toast) => openSupport('/support/inbox', { convId: toast.support.thread.convId }, toast.id);

  const openRequestAlert = (toast) => openSupport(`/support/requests/${toast.request.request.id}`, null, toast.id);

  return (
    <div className="noti-wrapper" ref={wrapperRef}>
      <button
        className={`icon-btn noti-btn ${open ? 'open' : ''}`}
        onClick={() => setOpen((v) => !v)}
        title={t('bell.title')}
      >
        <Bell size={20} className={ringing ? 'noti-ring' : ''} onAnimationEnd={() => setRinging(false)} />
        {unreadCount > 0 && <span className="noti-badge">{unreadCount > 9 ? '9+' : unreadCount}</span>}
        {unreadCount === 0 && (chatUnread > 0 || supportWaiting > 0 || requestsNeedingMe > 0) && (
          <span className="noti-chat-dot" />
        )}
      </button>

      {open && (
        <div className="noti-dropdown">
          <div className="noti-header">
            <span>{t('bell.title')}</span>
            <div className="noti-header-actions">
              {unreadCount > 0 && (
                <button className="noti-manage-link" onClick={markAllRead}>
                  <CheckCheck size={14} />
                  {t('bell.markAll')}
                </button>
              )}
              {user.permissions.includes('notifications.send') && (
                <button
                  className="noti-manage-link"
                  onClick={() => {
                    setOpen(false);
                    navigate('/news?tab=manage');
                  }}
                >
                  {t('bell.manage')}
                </button>
              )}
            </div>
          </div>

          <div className="noti-tabs">
            <button className={`noti-tab ${tab === 'all' ? 'active' : ''}`} onClick={() => setTab('all')}>
              {t('common.all')}
            </button>
            <button className={`noti-tab ${tab === 'unread' ? 'active' : ''}`} onClick={() => setTab('unread')}>
              {t('bell.unread')}
              {unreadCount > 0 ? ` (${unreadCount})` : ''}
            </button>
          </div>

          <div className="noti-list">
            {chatUnread > 0 && (
              <button
                className="noti-item unread"
                onClick={() => {
                  setOpen(false);
                  navigate('/chat');
                }}
              >
                <span className="noti-chat-icon">
                  <MessageSquare size={18} />
                </span>
                <span className="noti-item-body">
                  <span className="noti-item-top">
                    <span className="noti-title">{t('bell.newMessages', { count: chatUnread })}</span>
                    <span className="noti-dot" />
                  </span>
                  <span className="noti-message">{t('bell.openChat')}</span>
                </span>
              </button>
            )}
            {supportWaiting > 0 && (
              <button className="noti-item unread" onClick={() => openSupport('/support/inbox', null)}>
                <span className="noti-chat-icon">
                  <Headset size={18} />
                </span>
                <span className="noti-item-body">
                  <span className="noti-item-top">
                    <span className="noti-title">{t('bell.supportWaiting', { count: supportWaiting })}</span>
                    <span className="noti-dot" />
                  </span>
                  <span className="noti-message">{t('bell.supportOpen')}</span>
                </span>
              </button>
            )}
            {requestsNeedingMe > 0 && (
              <button className="noti-item unread" onClick={() => openSupport('/support', null)}>
                <span className="noti-chat-icon">
                  <ClipboardList size={18} />
                </span>
                <span className="noti-item-body">
                  <span className="noti-item-top">
                    <span className="noti-title">{t('bell.requestsNeedingMe', { count: requestsNeedingMe })}</span>
                    <span className="noti-dot" />
                  </span>
                  <span className="noti-message">{t('bell.requestsOpen')}</span>
                </span>
              </button>
            )}
            {assignmentAlerts.map((a) => (
              <button key={`assignment-${a.id}`} className="noti-item unread" onClick={() => openSchedule(a)}>
                <span className="noti-chat-icon">
                  <CalendarClock size={18} />
                </span>
                <span className="noti-item-body">
                  <span className="noti-item-top">
                    <span className="noti-title">{t(assignmentLabel(a), { task: a.task })}</span>
                    <span className="noti-dot" />
                  </span>
                  <span className="noti-message">{formatAssignmentTime(a)}</span>
                </span>
              </button>
            ))}
            {meetingInvites.map((r) => (
              <button key={`meeting-${r.id}`} className="noti-item unread" onClick={() => openMeeting(r)}>
                <span className="noti-chat-icon">
                  <Video size={18} />
                </span>
                <span className="noti-item-body">
                  <span className="noti-item-top">
                    <span className="noti-title">{t('bell.meetingInvite', { host: r.hostName, title: r.title })}</span>
                    <span className="noti-dot" />
                  </span>
                  <span className="noti-message">{inviteTime(r, t)}</span>
                </span>
              </button>
            ))}
            {shown.length === 0 &&
              chatUnread === 0 &&
              assignmentAlerts.length === 0 &&
              meetingInvites.length === 0 &&
              supportWaiting === 0 &&
              requestsNeedingMe === 0 && (
                <div className="noti-empty">{tab === 'unread' ? t('bell.emptyUnread') : t('bell.empty')}</div>
              )}
            {shown.map((n) => {
              const unread = !n.readBy.includes(user.extension);
              return (
                <button key={n.id} className={`noti-item ${unread ? 'unread' : ''}`} onClick={() => openArticle(n.id)}>
                  <CategoryIconBadge category={n.category} size={38} />
                  <span className="noti-item-body">
                    <span className="noti-item-top">
                      <span className="noti-title">{n.title}</span>
                      {unread && <span className="noti-dot" />}
                    </span>
                    <span className="noti-message">{n.message}</span>
                    <span className="noti-meta">
                      <span className="noti-target">{getTargetLabel(n)}</span>
                      <span>{n.senderName}</span>
                      <span>{timeAgo(n.createdAt)}</span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <button
            className="noti-footer"
            onClick={() => {
              setOpen(false);
              navigate('/news');
            }}
          >
            {t('bell.viewAll')}
            <ChevronRight size={16} />
          </button>
        </div>
      )}

      {toasts.length > 0 && (
        <div className="noti-toast-stack">
          {toasts.map((toast) => (
            <div key={toast.id} className="noti-toast" role="status">
              {toast.assignment && (
                <button className="noti-toast-body" onClick={() => openSchedule(toast.assignment, toast.id)}>
                  <span className="noti-chat-icon">
                    <CalendarClock size={18} />
                  </span>
                  <span className="noti-toast-text">
                    <span className="noti-toast-label">
                      {t(assignmentLabel(toast.assignment), { task: toast.assignment.task })}
                    </span>
                    <span className="noti-toast-title">{formatAssignmentTime(toast.assignment)}</span>
                  </span>
                </button>
              )}
              {toast.chat && (
                <button className="noti-toast-body" onClick={() => openGroup(toast)}>
                  <span className="noti-chat-icon">
                    <MessageSquare size={18} />
                  </span>
                  <span className="noti-toast-text">
                    <span className="noti-toast-label">{t('bell.newGroup')}</span>
                    <span className="noti-toast-title">
                      {t('bell.addedToGroup', { sender: toast.chat.senderName, group: toast.chat.groupName })}
                    </span>
                  </span>
                </button>
              )}
              {toast.meeting && (
                <button className="noti-toast-body" onClick={() => openMeeting(toast.meeting, toast.id)}>
                  <span className="noti-chat-icon">
                    <Video size={18} />
                  </span>
                  <span className="noti-toast-text">
                    <span className="noti-toast-label">
                      {t('bell.meetingInviteFrom', { host: toast.meeting.hostName })}
                    </span>
                    <span className="noti-toast-title">
                      {toast.meeting.title} · {inviteTime(toast.meeting, t)}
                    </span>
                  </span>
                </button>
              )}
              {toast.support && (
                <button className="noti-toast-body" onClick={() => openSupportAlert(toast)}>
                  <span className="noti-chat-icon">
                    <Headset size={18} />
                  </span>
                  <span className="noti-toast-text">
                    <span className="noti-toast-label">{supportToastText(toast.support, t).label}</span>
                    <span className="noti-toast-title">{supportToastText(toast.support, t).title}</span>
                  </span>
                </button>
              )}
              {toast.request && (
                <button className="noti-toast-body" onClick={() => openRequestAlert(toast)}>
                  <span className="noti-chat-icon">
                    <ClipboardList size={18} />
                  </span>
                  <span className="noti-toast-text">
                    <span className="noti-toast-label">{requestToastText(toast.request, t).label}</span>
                    <span className="noti-toast-title">{requestToastText(toast.request, t).title}</span>
                  </span>
                </button>
              )}
              {!toast.assignment && !toast.chat && !toast.meeting && !toast.support && !toast.request && (
                <button className="noti-toast-body" onClick={() => openArticle(toast.id)}>
                  <CategoryIconBadge category={toast.category} size={36} />
                  <span className="noti-toast-text">
                    <span className="noti-toast-label">{t('bell.newFrom', { sender: toast.senderName })}</span>
                    <span className="noti-toast-title">{toast.title}</span>
                  </span>
                </button>
              )}
              <button className="noti-toast-close" onClick={() => dismissToast(toast.id)} title={t('common.close')}>
                <X size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default NotificationBell;
