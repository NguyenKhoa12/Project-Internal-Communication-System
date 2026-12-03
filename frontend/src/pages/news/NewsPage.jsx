import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BarChart3,
  Building2,
  ClipboardList,
  Check,
  ChevronDown,
  Eye,
  Heart,
  ImagePlus,
  Inbox,
  Newspaper,
  Pin,
  PinOff,
  School,
  Search,
  Send,
  SquarePen,
  TrendingUp,
  Trash2,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import Avatar from '@/components/common/Avatar';
import Toast from '@/components/common/Toast';
import { useToast } from '@/hooks/useToast';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { useNotificationPhotos } from '@/hooks/useNotificationImage';
import { useDepartments } from '@/hooks/useDepartments';
import { CategoryTag } from '@/components/common/NewsCategory';
import { usePreferences } from '@/context/preferences';
import { getCurrentUser } from '@/utils/currentUser';
import { formatDate, formatPostedAt, timeAgo } from '@/utils/format';
import { matchesSearch } from '@/utils/search';
import { inDateRange } from '@/utils/dateRange';
import DateRangeFilter from '@/components/common/DateRangeFilter';
import { toCover } from '@/utils/image';
import { loadStaff, STAFF_UPDATED_EVENT } from '@/services/staffService';
import { hasPermission } from '@/services/authService';
import { DEPARTMENT_GROUPS } from '@/services/departmentService';
import {
  addNotification,
  deleteNotification,
  fetchSentNotifications,
  getNotificationsForUser,
  markAsRead,
  MAX_POST_PHOTOS,
  NOTI_CATEGORIES,
  NOTI_UPDATED_EVENT,
  setNotificationLiked,
  updateNotification,
} from '@/services/notificationService';
import { getCategoryLabel, getDepartmentGroupLabel, getDepartmentName } from '@/utils/labels';
import { PhotoEditor, PhotoGallery, PhotoViewer } from './PostPhotos';
import './NewsPage.css';

const TITLE_MAX = 120;
const PREVIEW_CHARS = 280;
const SEEN_AFTER_MS = 1500;
const PHOTO_SOURCE_MAX_BYTES = 20 * 1024 * 1024;
const OPEN_PHOTO_DELAY_MS = 250;

const TARGETS = [
  { id: 'all', icon: School },
  { id: 'department', icon: Building2 },
  { id: 'staff', icon: UserRound },
  { id: 'group', icon: Users },
];
const TARGET_ICONS = Object.fromEntries(TARGETS.map(({ id, icon }) => [id, icon]));

const emptyForm = {
  title: '',
  message: '',
  photos: [],
  layout: 'grid',
  coverKey: null,
  category: 'general',
  pinned: false,
  targetType: 'all',
  departmentId: '',
  staffId: '',
  groupIds: [],
};

// Sắp xếp mới nhất trước
const byNewest = (a, b) => new Date(b.createdAt) - new Date(a.createdAt);

// Ô nhập tự giãn theo nội dung
function useAutoGrow(value) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return ref;
}

// Hộp chọn đối tượng nhận
function AudienceDialog({ form, departmentId, departments, staff, onChange, onToggleMember, onClose }) {
  const { t } = usePreferences();
  const [groupSearch, setGroupSearch] = useState('');

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const groupCandidates = staff.filter((p) =>
    matchesSearch(groupSearch, [p.name, p.extension, getDepartmentName(p.department)])
  );

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="na-audience"
        role="dialog"
        aria-label={t('notiAdmin.audienceTitle')}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="na-audience-header">
          <h3>{t('notiAdmin.audienceTitle')}</h3>
          <button type="button" className="na-icon-btn" onClick={onClose} title={t('common.close')}>
            <X size={18} />
          </button>
        </header>
        <p className="na-audience-hint">{t('notiAdmin.audienceHint')}</p>

        <div className="na-audience-options">
          {TARGETS.map(({ id, icon: Icon }) => (
            <button
              type="button"
              key={id}
              className={`na-audience-option ${form.targetType === id ? 'active' : ''}`}
              onClick={() => onChange({ targetType: id })}
            >
              <span className="na-audience-icon">
                <Icon size={20} />
              </span>
              <span className="na-audience-text">
                <strong>{t(`notiAdmin.target.${id}`)}</strong>
                <span>{t(`notiAdmin.targetDesc.${id}`)}</span>
              </span>
              <span className="na-audience-radio">{form.targetType === id && <Check size={14} strokeWidth={3} />}</span>
            </button>
          ))}
        </div>

        {form.targetType === 'department' && (
          <label className="na-field">
            <span className="na-label">{t('notiAdmin.chooseDepartment')}</span>
            <select value={departmentId} onChange={(e) => onChange({ departmentId: e.target.value })}>
              {DEPARTMENT_GROUPS.map((group) => (
                <optgroup key={group.id} label={getDepartmentGroupLabel(group.id)}>
                  {departments
                    .filter((d) => d.group === group.id)
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {getDepartmentName(d.id)}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </label>
        )}

        {form.targetType === 'staff' && (
          <label className="na-field">
            <span className="na-label">{t('notiAdmin.chooseStaff')}</span>
            <select value={form.staffId} onChange={(e) => onChange({ staffId: e.target.value })}>
              <option value="">{t('notiAdmin.chooseStaffPlaceholder')}</option>
              {staff.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({[p.extension, getDepartmentName(p.department)].filter(Boolean).join(' · ')})
                </option>
              ))}
            </select>
          </label>
        )}

        {form.targetType === 'group' && (
          <div className="na-field">
            <span className="na-label">
              {t('notiAdmin.groupMembers')}
              <span className="na-counter">{t('notiAdmin.selectedCount', { count: form.groupIds.length })}</span>
            </span>
            <label className="na-search">
              <Search size={15} />
              <input
                autoComplete="off"
                value={groupSearch}
                onChange={(e) => setGroupSearch(e.target.value)}
                placeholder={t('common.search')}
              />
            </label>
            <div className="na-checklist">
              {groupCandidates.length === 0 && <p className="na-checklist-empty">{t('notiAdmin.noStaffFound')}</p>}
              {groupCandidates.map((p) => {
                const checked = form.groupIds.includes(p.id);
                return (
                  <label key={p.id} className={`na-check-item ${checked ? 'checked' : ''}`}>
                    <input type="checkbox" checked={checked} onChange={() => onToggleMember(p.id)} />
                    <Avatar name={p.name} extension={p.extension} size={28} />
                    <span className="na-check-info">
                      <span className="na-check-name">{p.name}</span>
                      <span className="na-check-sub">
                        {[getDepartmentName(p.department), p.extension].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        <div className="na-audience-footer">
          <button type="button" className="primary-btn na-pill" onClick={onClose}>
            {t('notiAdmin.audienceDone')}
          </button>
        </div>
      </div>
    </div>
  );
}

// Một bài trên bảng tin
function PostCard({ notification: n, audience, unread, focused, onSeen, onLike }) {
  const { t } = usePreferences();
  const photos = useNotificationPhotos(n);
  const [viewer, setViewer] = useState(null);
  const openTimer = useRef(null);
  const [expanded, setExpanded] = useState(focused);
  const cardRef = useRef(null);
  const AudienceIcon = TARGET_ICONS[n.targetType] || School;
  const long = n.message.length > PREVIEW_CHARS;
  const message = long && !expanded ? `${n.message.slice(0, PREVIEW_CHARS).trimEnd()}…` : n.message;

  useEffect(() => {
    if (!focused) return;
    setExpanded(true);
    cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [focused]);

  useEffect(() => {
    if (!unread || !onSeen || typeof IntersectionObserver === 'undefined') return undefined;
    let timer = null;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) timer = setTimeout(() => onSeen(n.id), SEEN_AFTER_MS);
        else clearTimeout(timer);
      },
      { threshold: 0.6 }
    );
    if (cardRef.current) observer.observe(cardRef.current);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [unread, onSeen, n.id]);

  const toggleExpanded = () => {
    setExpanded((v) => !v);
    if (unread && onSeen) onSeen(n.id);
  };

  const liked = Boolean(n.liked);
  const likes = n.likes || 0;
  const [popKey, setPopKey] = useState(0);
  const [burstKey, setBurstKey] = useState(0);
  const like = (next) => {
    if (next) setPopKey((k) => k + 1);
    if (unread && onSeen) onSeen(n.id);
    onLike(n, next);
  };
  const likeFromImage = () => {
    clearTimeout(openTimer.current);
    setBurstKey((k) => k + 1);
    if (!liked) like(true);
  };

  // Mở ảnh / thích ảnh
  const openPhoto = (index) => {
    clearTimeout(openTimer.current);
    openTimer.current = setTimeout(() => {
      setViewer(index);
      if (unread && onSeen) onSeen(n.id);
    }, OPEN_PHOTO_DELAY_MS);
  };
  useEffect(() => () => clearTimeout(openTimer.current), []);

  return (
    <article ref={cardRef} className={`na-post ${n.pinned ? 'pinned' : ''} ${focused ? 'focused' : ''}`}>
      {n.pinned && (
        <div className="na-post-pinned">
          <Pin size={13} /> {t('home.pinned')}
        </div>
      )}
      <header className="na-post-header">
        <Avatar name={n.senderName} extension={n.senderExt} size={42} />
        <div className="na-post-who">
          <strong>{n.senderName}</strong>
          <span className="na-post-meta">
            <time dateTime={n.createdAt} title={timeAgo(n.createdAt)}>
              {formatPostedAt(n.createdAt)}
            </time>
            <span aria-hidden="true">·</span>
            <span className="na-post-audience" title={audience}>
              <AudienceIcon size={13} /> {audience}
            </span>
          </span>
        </div>
        {unread && <span className="na-post-new">{t('home.new')}</span>}
      </header>

      <div className="na-post-body">
        <CategoryTag category={n.category} />
        <h3 className="na-post-title">{n.title}</h3>
        <p className="na-post-message">
          {message}
          {long && (
            <button type="button" className="na-more" onClick={toggleExpanded}>
              {expanded ? t('notiAdmin.seeLess') : t('notiAdmin.seeMore')}
            </button>
          )}
        </p>
      </div>

      {photos.length > 0 && (
        <div className="na-post-media">
          <PhotoGallery photos={photos} layout={n.photoLayout} onOpen={openPhoto} onDoubleClick={likeFromImage} />
          {burstKey > 0 && (
            <span key={burstKey} className="na-heart-burst" aria-hidden="true">
              <Heart size={128} fill="currentColor" strokeWidth={0} />
            </span>
          )}
        </div>
      )}

      {viewer !== null && (
        <PhotoViewer photos={photos} index={viewer} onIndex={setViewer} onClose={() => setViewer(null)} />
      )}

      <footer className="na-post-actions">
        <button
          type="button"
          className={`na-like ${liked ? 'liked' : ''}`}
          onClick={() => like(!liked)}
          aria-pressed={liked}
          aria-label={liked ? t('news.unlike') : t('news.like')}
          title={liked ? t('news.unlike') : t('news.like')}
        >
          <Heart
            key={popKey}
            size={24}
            className={popKey ? 'na-like-pop' : undefined}
            fill={liked ? 'currentColor' : 'none'}
          />
        </button>
        {likes > 0 && <span className="na-like-count">{t('news.likeCount', { count: likes })}</span>}
      </footer>
    </article>
  );
}

// Quản lý bảng tin
function ManageTable({ items, emptyText, onClearFilters, audienceOf, canManage, onOpen, onTogglePin, onDelete }) {
  const { t } = usePreferences();
  const [confirmId, setConfirmId] = useState(null);

  return (
    <div className="table-wrapper na-manage">
      <table className="data-table">
        <colgroup>
          <col />
          <col style={{ width: '12%' }} />
          <col style={{ width: '13%' }} />
          <col style={{ width: '100px' }} />
          <col style={{ width: '84px' }} />
          <col style={{ width: '92px' }} />
          <col style={{ width: '92px' }} />
        </colgroup>
        <thead>
          <tr>
            <th>{t('notiAdmin.col.title')}</th>
            <th>{t('notiAdmin.col.category')}</th>
            <th>{t('notiAdmin.col.sender')}</th>
            <th>{t('notiAdmin.col.date')}</th>
            <th className="col-num">{t('notiAdmin.col.reads')}</th>
            <th className="col-num">{t('notiAdmin.col.likes')}</th>
            <th className="col-actions">
              <span className="visually-hidden">{t('notiAdmin.col.actions')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {emptyText && (
            <tr>
              <td colSpan={7} className="empty-row">
                {emptyText}
                {onClearFilters && (
                  <>
                    {' '}
                    <button type="button" className="link-btn" onClick={onClearFilters}>
                      {t('calls.clearFilters')}
                    </button>
                  </>
                )}
              </td>
            </tr>
          )}
          {items.map((n) => {
            const audience = audienceOf(n);
            return (
              <tr key={n.id}>
                <td>
                  <button
                    type="button"
                    className="na-manage-title"
                    onClick={() => onOpen(n.id)}
                    title={t('notiAdmin.openPost')}
                  >
                    <span className="na-manage-name">
                      {n.pinned && <Pin size={13} className="na-manage-pin" aria-label={t('home.pinned')} />}
                      {n.title}
                    </span>
                    <span className="na-manage-sub" title={audience}>
                      {audience}
                    </span>
                  </button>
                </td>
                <td className="na-cell-wrap">
                  <CategoryTag category={n.category} />
                </td>
                <td className="na-cell-wrap">
                  <span className="na-cell-clamp" title={n.senderName}>
                    {n.senderName}
                  </span>
                </td>
                <td className="na-cell-small" title={formatPostedAt(n.createdAt)}>
                  {formatDate(n.createdAt)}
                </td>
                <td className="col-num">{n.readBy.length}</td>
                <td className="col-num">
                  {n.likes > 0 ? (
                    <span className="na-manage-likes">
                      <Heart size={13} fill="currentColor" strokeWidth={0} aria-hidden="true" />
                      {n.likes}
                    </span>
                  ) : (
                    0
                  )}
                </td>
                <td className="col-actions">
                  {canManage(n) && (
                    <div className={`row-actions ${confirmId === n.id ? 'confirming' : ''}`}>
                      {confirmId === n.id ? (
                        <>
                          <button
                            type="button"
                            className="row-confirm-btn danger"
                            aria-label={`${t('common.confirmDelete')}: ${n.title}`}
                            onClick={() => {
                              setConfirmId(null);
                              onDelete(n.id);
                            }}
                          >
                            {t('common.delete')}
                          </button>
                          <button type="button" className="row-confirm-btn" onClick={() => setConfirmId(null)}>
                            {t('common.cancel')}
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="row-icon-btn"
                            onClick={() => onTogglePin(n)}
                            aria-pressed={n.pinned}
                            title={n.pinned ? t('notiAdmin.unpinAction') : t('notiAdmin.pinAction')}
                            aria-label={`${n.pinned ? t('notiAdmin.unpinAction') : t('notiAdmin.pinAction')}: ${n.title}`}
                          >
                            {n.pinned ? <PinOff size={16} /> : <Pin size={16} />}
                          </button>
                          <button
                            type="button"
                            className="row-icon-btn danger"
                            onClick={() => setConfirmId(n.id)}
                            title={t('common.delete')}
                            aria-label={`${t('common.delete')}: ${n.title}`}
                          >
                            <Trash2 size={16} />
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Xem trước bài đang soạn
function PreviewCard({ form, user, audience, AudienceIcon }) {
  const { t } = usePreferences();
  const empty = !form.title.trim() && !form.message.trim() && form.photos.length === 0;
  return (
    <article className="na-preview">
      {form.pinned && (
        <div className="na-post-pinned">
          <Pin size={13} /> {t('home.pinned')}
        </div>
      )}
      <header className="na-post-header">
        <Avatar name={user.name} extension={user.extension} size={36} />
        <div className="na-post-who">
          <strong>{user.name}</strong>
          <span className="na-post-meta">
            <span>{t('time.justNow')}</span>
            <span aria-hidden="true">·</span>
            <span className="na-post-audience">
              <AudienceIcon size={13} /> {audience}
            </span>
          </span>
        </div>
      </header>
      <div className="na-preview-body">
        <CategoryTag category={form.category} />
        {empty ? (
          <p className="na-preview-empty">{t('notiAdmin.previewEmpty')}</p>
        ) : (
          <>
            <h3 className="na-post-title">{form.title.trim() || t('notiAdmin.titlePlaceholder')}</h3>
            {form.message.trim() && <p className="na-post-message">{form.message.trim()}</p>}
          </>
        )}
      </div>
      {form.photos.length > 0 && (
        <div className="na-preview-media">
          <PhotoGallery photos={form.photos} layout={form.layout} />
        </div>
      )}
    </article>
  );
}

// Thẻ ở cột phải
function SideCard({ icon: Icon, title, children }) {
  return (
    <section className="na-side-card">
      <h2 className="na-side-title">
        <Icon size={16} /> {title}
      </h2>
      {children}
    </section>
  );
}

// Bảng tin
function NewsPage() {
  const { t } = usePreferences();
  const [searchParams, setSearchParams] = useSearchParams();
  const [user, setUser] = useState(getCurrentUser);
  const [staff, setStaff] = useState(loadStaff);
  const [feed, setFeed] = useState(() => getNotificationsForUser(getCurrentUser()));
  const [sent, setSent] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [sender, setSender] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [audienceOpen, setAudienceOpen] = useState(false);
  const [toast, showToast] = useToast();
  const [sending, runSubmit] = useSubmitLock();
  const departments = useDepartments();
  const titleRef = useAutoGrow(form.title);
  const messageRef = useAutoGrow(form.message);
  const canSend = hasPermission('notifications.send');
  const tabParam = searchParams.get('tab');
  let tab = 'feed';
  if (canSend && tabParam === 'compose') tab = 'compose';
  else if (canSend && (tabParam === 'manage' || tabParam === 'posted')) tab = 'manage';
  const focusedId = searchParams.get('article');
  const setTab = (next) => setSearchParams(next === 'feed' ? {} : { tab: next }, { replace: true });
  const departmentId = form.departmentId || departments[0]?.id || '';
  const photoInputRef = useRef(null);
  const photoKeyRef = useRef(0);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState('');

  // Thêm một hoặc nhiều ảnh vào bài đang soạn
  const addPhotos = async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length) return;
    const room = MAX_POST_PHOTOS - form.photos.length;
    let errorText = files.length > room ? t('news.photos.limit', { max: MAX_POST_PHOTOS }) : '';
    setPhotoBusy(true);
    const added = [];
    for (const file of files.slice(0, Math.max(0, room))) {
      if (!file.type.startsWith('image/')) {
        errorText = t('upload.errorType');
        continue;
      }
      if (file.size > PHOTO_SOURCE_MAX_BYTES) {
        errorText = t('news.photos.tooLarge');
        continue;
      }
      try {
        photoKeyRef.current += 1;
        added.push({ key: 'p' + photoKeyRef.current, src: await toCover(file, 1600, 1600), caption: '' });
      } catch {
        errorText = t('upload.errorRead');
      }
    }
    if (added.length) setForm((prev) => ({ ...prev, photos: [...prev.photos, ...added].slice(0, MAX_POST_PHOTOS) }));
    setPhotoError(errorText);
    setPhotoBusy(false);
  };

  useEffect(() => {
    let latest = 0;
    let active = true;
    const refreshFeed = () => {
      const u = getCurrentUser();
      setUser(u);
      setFeed(getNotificationsForUser(u));
    };
    const refreshSent = () => {
      if (!canSend) return;
      const request = ++latest;
      fetchSentNotifications()
        .then((list) => {
          if (active && request === latest) setSent(list);
        })
        .catch(() => {});
    };
    const refreshNoti = () => {
      refreshFeed();
      refreshSent();
    };
    const refreshStaff = () => setStaff(loadStaff());
    const refreshAll = () => {
      refreshStaff();
      refreshNoti();
    };
    refreshSent();
    window.addEventListener(STAFF_UPDATED_EVENT, refreshStaff);
    window.addEventListener(NOTI_UPDATED_EVENT, refreshNoti);
    window.addEventListener('storage', refreshAll);
    return () => {
      active = false;
      window.removeEventListener(STAFF_UPDATED_EVENT, refreshStaff);
      window.removeEventListener(NOTI_UPDATED_EVENT, refreshNoti);
      window.removeEventListener('storage', refreshAll);
    };
  }, [canSend]);

  const isUnread = (n) => !n.readBy.includes(user.extension);

  const source = tab === 'manage' ? sent : feed;
  const posts = useMemo(
    () =>
      source
        .filter((n) => {
          if (filter === 'pinned') return n.pinned;
          return filter === 'all' || (n.category || 'general') === filter;
        })
        .filter((n) => tab !== 'manage' || sender === 'all' || n.senderExt === sender)
        .filter((n) => inDateRange(n.createdAt, fromDate, toDate))
        .filter((n) => matchesSearch(search, [n.title, n.message, n.senderName]))
        .sort(byNewest),
    [source, filter, search, fromDate, toDate, tab, sender]
  );

  useEffect(() => {
    if (focusedId && user.extension) markAsRead(Number(focusedId), user.extension);
  }, [focusedId, user.extension]);

  // Đánh dấu đã đọc
  const markSeen = useCallback(
    (id) => {
      if (user.extension) markAsRead(id, user.extension);
    },
    [user.extension]
  );

  const updateForm = (patch) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setError('');
  };

  const toggleGroupMember = (staffId) => {
    setForm((prev) => ({
      ...prev,
      groupIds: prev.groupIds.includes(staffId)
        ? prev.groupIds.filter((id) => id !== staffId)
        : [...prev.groupIds, staffId],
    }));
    setError('');
  };

  const resetForm = () => {
    setForm(emptyForm);
    setError('');
    setPhotoError('');
  };

  // Kiểm tra quyền ghim / xóa
  const canManage = (n) => canSend && (user.isAdmin || n.senderExt === user.extension);

  // Đối tượng nhận của một bài
  const targetSummary = (noti) => {
    switch (noti.targetType) {
      case 'all':
        return t('target.all');
      case 'department':
        return t('notiAdmin.summary.department', { name: getDepartmentName(noti.targetValue) });
      case 'staff': {
        const p = staff.find((s) => s.id === noti.targetValue);
        return t('notiAdmin.summary.staff', { name: p ? p.name : t('notiAdmin.deletedStaff') });
      }
      case 'group':
        return t('notiAdmin.summary.group', {
          count: Array.isArray(noti.targetValue) ? noti.targetValue.length : 0,
        });
      default:
        return '';
    }
  };

  // Nhãn trên nút chọn đối tượng của khung soạn bài
  const audienceLabel = () => {
    switch (form.targetType) {
      case 'department':
        return departmentId ? getDepartmentName(departmentId) : t('notiAdmin.target.department');
      case 'staff': {
        const p = staff.find((s) => String(s.id) === String(form.staffId));
        return p ? p.name : t('notiAdmin.target.staff');
      }
      case 'group':
        return form.groupIds.length
          ? t('notiAdmin.summary.group', { count: form.groupIds.length })
          : t('notiAdmin.target.group');
      default:
        return t('target.all');
    }
  };

  const canPost = form.title.trim() && form.message.trim() && !sending;

  const handleSubmit = async (e) => {
    e?.preventDefault();
    if (!form.title.trim()) {
      setError(t('notiAdmin.errorTitle'));
      return;
    }
    if (!form.message.trim()) {
      setError(t('notiAdmin.errorMessage'));
      return;
    }
    if (form.targetType === 'staff' && !form.staffId) {
      setError(t('notiAdmin.errorStaff'));
      setAudienceOpen(true);
      return;
    }
    if (form.targetType === 'group' && form.groupIds.length === 0) {
      setError(t('notiAdmin.errorGroup'));
      setAudienceOpen(true);
      return;
    }

    let targetValue = null;
    if (form.targetType === 'department') targetValue = departmentId;
    if (form.targetType === 'staff') targetValue = Number(form.staffId);
    if (form.targetType === 'group') targetValue = form.groupIds;

    const done = await runSubmit(async () => {
      try {
        await addNotification({
          title: form.title.trim(),
          message: form.message.trim(),
          senderName: user.name,
          category: form.category,
          pinned: form.pinned,
          targetType: form.targetType,
          targetValue,
          photos: form.photos.map((p) => ({ image: p.src, caption: p.caption.trim() })),
          photoLayout: form.layout,
          coverPhoto: Math.max(
            0,
            form.photos.findIndex((p) => p.key === form.coverKey)
          ),
        });
        return true;
      } catch (err) {
        let key = 'notiAdmin.errorSave';
        if (err?.code === 'rate_limited') key = 'common.rateLimited';
        else if (err?.code === 'photos_unavailable') key = 'news.photosUnavailable';
        setError(t(key));
        return false;
      }
    });
    if (!done) return;

    resetForm();
    showToast(t('notiAdmin.sentToast'));
  };

  // Ctrl / Cmd + Enter để đăng
  const onComposerKey = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleDelete = async (id) => {
    try {
      await deleteNotification(id);
      showToast(t('notiAdmin.deletedToast'));
    } catch {
      showToast(t('notiAdmin.errorSave'));
    }
  };

  const toggleLike = (n, liked) => {
    setNotificationLiked(n.id, liked).catch((err) =>
      showToast(t(err?.code === 'likes_unavailable' ? 'news.likeUnavailable' : 'news.likeFailed'))
    );
  };

  const togglePin = (n) => {
    updateNotification(n.id, { pinned: !n.pinned }).catch(() => showToast(t('notiAdmin.errorSave')));
  };

  const AudienceIcon = TARGET_ICONS[form.targetType] || School;

  const pinnedCount = sent.filter((n) => n.pinned).length;
  const totalReads = sent.reduce((sum, n) => sum + n.readBy.length, 0);
  const totalLikes = sent.reduce((sum, n) => sum + (n.likes || 0), 0);
  const categoryCounts = NOTI_CATEGORIES.map((c) => ({
    id: c.id,
    count: sent.filter((n) => (n.category || 'general') === c.id).length,
  }));
  const maxCategory = Math.max(1, ...categoryCounts.map((c) => c.count));
  const mostRead = [...sent]
    .filter((n) => n.readBy.length > 0)
    .sort((a, b) => b.readBy.length - a.readBy.length)
    .slice(0, 3);

  const filtering =
    search.trim() !== '' || filter !== 'all' || Boolean(fromDate || toDate) || (tab === 'manage' && sender !== 'all');
  const clearFilters = () => {
    setSearch('');
    setFilter('all');
    setFromDate('');
    setToDate('');
    setSender('all');
  };
  const senders = [...new Map(sent.map((n) => [n.senderExt, n.senderName])).entries()]
    .map(([ext, name]) => ({ ext, name: name || ext }))
    .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  let emptyText = '';
  if (source.length === 0) emptyText = tab === 'manage' ? t('notiAdmin.emptySent') : t('home.newsNone');
  else if (posts.length === 0) emptyText = t('notiAdmin.noMatch');

  return (
    <MainLayout>
      <div className="na-page">
        <h1 className="visually-hidden">{t('nav.news')}</h1>

        {canSend && (
          <nav className="na-tabs" role="tablist" aria-label={t('nav.news')}>
            {[
              { id: 'feed', icon: Newspaper, label: t('nav.news') },
              { id: 'compose', icon: SquarePen, label: t('notiAdmin.tabPost') },
              {
                id: 'manage',
                icon: ClipboardList,
                label: t('notiAdmin.tabManage'),
                short: t('notiAdmin.tabManageShort'),
              },
            ].map(({ id, icon: Icon, label, short }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                aria-label={label}
                className={`na-tab ${tab === id ? 'active' : ''}`}
                onClick={() => setTab(id)}
              >
                <Icon size={16} aria-hidden="true" />
                {short ? (
                  <>
                    <span className="na-tab-full">{label}</span>
                    <span className="na-tab-short" aria-hidden="true">
                      {short}
                    </span>
                  </>
                ) : (
                  label
                )}
              </button>
            ))}
          </nav>
        )}

        <div className={`na-shell ${tab === 'feed' ? 'single' : ''}`}>
          <div className="na-feed">
            {tab === 'compose' && (
              <form className="na-composer" onSubmit={handleSubmit} onKeyDown={onComposerKey}>
                <div className="na-composer-main">
                  <Avatar name={user.name} extension={user.extension} size={46} />
                  <div className="na-composer-body">
                    <div className="na-composer-who">
                      <strong>{user.name}</strong>
                      <button type="button" className="na-audience-pill" onClick={() => setAudienceOpen(true)}>
                        <AudienceIcon size={14} />
                        <span>{audienceLabel()}</span>
                        <ChevronDown size={14} />
                      </button>
                    </div>

                    <textarea
                      ref={titleRef}
                      rows={1}
                      className="na-composer-title"
                      maxLength={TITLE_MAX}
                      value={form.title}
                      placeholder={t('notiAdmin.titlePlaceholder')}
                      aria-label={t('notiAdmin.titleLabel')}
                      onChange={(e) => updateForm({ title: e.target.value.replace(/\n/g, ' ') })}
                      autoFocus
                    />
                    <textarea
                      ref={messageRef}
                      rows={3}
                      className="na-composer-text"
                      value={form.message}
                      placeholder={t('notiAdmin.messagePlaceholder', { name: user.name })}
                      aria-label={t('notiAdmin.messageLabel')}
                      onChange={(e) => updateForm({ message: e.target.value })}
                    />

                    {form.photos.length > 0 && (
                      <PhotoEditor
                        photos={form.photos}
                        coverKey={form.coverKey}
                        layout={form.layout}
                        max={MAX_POST_PHOTOS}
                        busy={photoBusy}
                        onAdd={() => photoInputRef.current?.click()}
                        onChange={(photos) => updateForm({ photos })}
                        onCover={(coverKey) => updateForm({ coverKey })}
                        onLayout={(layout) => updateForm({ layout })}
                      />
                    )}
                    {photoError && <p className="na-error">{photoError}</p>}
                    <input ref={photoInputRef} type="file" accept="image/*" multiple hidden onChange={addPhotos} />

                    <div className="na-composer-cats" aria-label={t('notiAdmin.category')}>
                      {NOTI_CATEGORIES.map((c) => (
                        <button
                          type="button"
                          key={c.id}
                          className={`na-chip cat-${c.id} ${form.category === c.id ? 'active' : ''}`}
                          onClick={() => updateForm({ category: c.id })}
                        >
                          <span className="na-chip-dot" />
                          {getCategoryLabel(c.id)}
                        </button>
                      ))}
                    </div>

                    {error && <p className="na-error">{error}</p>}
                  </div>
                </div>

                <div className="na-composer-toolbar">
                  <div className="na-composer-tools">
                    <button
                      type="button"
                      className="na-tool"
                      onClick={() => photoInputRef.current?.click()}
                      disabled={photoBusy || form.photos.length >= MAX_POST_PHOTOS}
                      title={t('notiAdmin.addImage')}
                    >
                      <ImagePlus size={19} />
                      <span>{t('news.photos.add')}</span>
                    </button>
                    <button
                      type="button"
                      className={`na-tool ${form.pinned ? 'on' : ''}`}
                      onClick={() => updateForm({ pinned: !form.pinned })}
                      title={t('notiAdmin.pinHint')}
                      aria-pressed={form.pinned}
                    >
                      <Pin size={19} />
                      <span>{form.pinned ? t('home.pinned') : t('notiAdmin.pinShort')}</span>
                    </button>
                  </div>
                  <div className="na-composer-submit">
                    {form.title.length > TITLE_MAX * 0.8 && (
                      <span className={`na-counter ${form.title.length >= TITLE_MAX ? 'full' : ''}`}>
                        {TITLE_MAX - form.title.length}
                      </span>
                    )}
                    {(form.title || form.message || form.photos.length > 0) && (
                      <button type="button" className="na-discard" onClick={resetForm}>
                        {t('notiAdmin.discard')}
                      </button>
                    )}
                    <button type="submit" className="primary-btn na-pill" disabled={!canPost}>
                      <Send size={15} /> {t('notiAdmin.post')}
                    </button>
                  </div>
                </div>
                <p className="na-composer-hint">{t('notiAdmin.postShortcut')}</p>
              </form>
            )}

            {tab !== 'compose' && (
              <section className="na-posted" aria-label={tab === 'manage' ? t('notiAdmin.tabManage') : t('nav.news')}>
                <div className="na-posted-tools">
                  <div className="na-search-row">
                    <label className="na-search">
                      <Search size={15} />
                      <input
                        autoComplete="off"
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder={t('common.search')}
                        aria-label={t('common.search')}
                      />
                    </label>
                    <DateRangeFilter from={fromDate} to={toDate} onFromChange={setFromDate} onToChange={setToDate} />
                  </div>
                  {tab === 'manage' ? (
                    <div className="na-manage-filters">
                      <select
                        className="list-select"
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                        aria-label={t('notiAdmin.col.category')}
                      >
                        <option value="all">{t('notiAdmin.allCategories')}</option>
                        {NOTI_CATEGORIES.map((c) => (
                          <option key={c.id} value={c.id}>
                            {getCategoryLabel(c.id)}
                          </option>
                        ))}
                        <option value="pinned">{t('home.pinned')}</option>
                      </select>
                      {senders.length > 1 && (
                        <select
                          className="list-select"
                          value={sender}
                          onChange={(e) => setSender(e.target.value)}
                          aria-label={t('notiAdmin.col.sender')}
                        >
                          <option value="all">{t('notiAdmin.allSenders')}</option>
                          {senders.map((p) => (
                            <option key={p.ext} value={p.ext}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  ) : (
                    <div className="na-filter-chips">
                      <button
                        type="button"
                        className={`na-chip ${filter === 'all' ? 'active' : ''}`}
                        onClick={() => setFilter('all')}
                      >
                        {t('common.all')}
                      </button>
                      {NOTI_CATEGORIES.map((c) => (
                        <button
                          type="button"
                          key={c.id}
                          className={`na-chip cat-${c.id} ${filter === c.id ? 'active' : ''}`}
                          onClick={() => setFilter(c.id)}
                        >
                          <span className="na-chip-dot" />
                          {getCategoryLabel(c.id)}
                        </button>
                      ))}
                      <button
                        type="button"
                        className={`na-chip ${filter === 'pinned' ? 'active' : ''}`}
                        onClick={() => setFilter('pinned')}
                      >
                        <Pin size={13} aria-hidden="true" />
                        {t('home.pinned')}
                      </button>
                    </div>
                  )}
                </div>

                {tab === 'manage' ? (
                  <ManageTable
                    items={posts}
                    emptyText={emptyText}
                    onClearFilters={filtering && source.length > 0 ? clearFilters : null}
                    audienceOf={targetSummary}
                    canManage={canManage}
                    onOpen={(id) => setSearchParams({ article: String(id) })}
                    onTogglePin={togglePin}
                    onDelete={handleDelete}
                  />
                ) : (
                  <>
                    {emptyText && (
                      <div className="na-empty">
                        <Inbox size={36} />
                        <span>{emptyText}</span>
                        {filtering && source.length > 0 && (
                          <button type="button" className="link-btn" onClick={clearFilters}>
                            {t('calls.clearFilters')}
                          </button>
                        )}
                      </div>
                    )}

                    {posts.map((n) => (
                      <PostCard
                        key={n.id}
                        notification={n}
                        audience={targetSummary(n)}
                        unread={isUnread(n)}
                        focused={String(n.id) === focusedId}
                        onSeen={markSeen}
                        onLike={toggleLike}
                      />
                    ))}
                  </>
                )}
              </section>
            )}
          </div>

          {tab === 'compose' && (
            <aside className="na-side">
              <SideCard icon={Eye} title={t('notiAdmin.previewTitle')}>
                <PreviewCard form={form} user={user} audience={audienceLabel()} AudienceIcon={AudienceIcon} />
              </SideCard>
            </aside>
          )}

          {tab === 'manage' && (
            <aside className="na-side">
              <SideCard icon={BarChart3} title={t('notiAdmin.overviewTitle')}>
                <div className="na-stats">
                  <div className="na-stat">
                    <strong>{sent.length}</strong>
                    <span>{t('notiAdmin.statPosts')}</span>
                  </div>
                  <div className="na-stat">
                    <strong>{pinnedCount}</strong>
                    <span>{t('notiAdmin.statPinned')}</span>
                  </div>
                  <div className="na-stat">
                    <strong>{totalReads}</strong>
                    <span>{t('notiAdmin.statReads')}</span>
                  </div>
                  <div className="na-stat">
                    <strong>{totalLikes}</strong>
                    <span>{t('notiAdmin.statLikes')}</span>
                  </div>
                </div>
                <ul className="na-cat-bars">
                  {categoryCounts.map((c) => (
                    <li key={c.id} className={`na-cat-bar cat-${c.id}`}>
                      <span className="na-cat-bar-label">
                        <span className="na-chip-dot" />
                        {getCategoryLabel(c.id)}
                      </span>
                      <span className="na-cat-bar-track">
                        <span style={{ width: `${(c.count / maxCategory) * 100}%` }} />
                      </span>
                      <span className="na-cat-bar-count">{c.count}</span>
                    </li>
                  ))}
                </ul>
              </SideCard>

              <SideCard icon={TrendingUp} title={t('notiAdmin.mostReadTitle')}>
                {mostRead.length === 0 ? (
                  <p className="na-side-empty">{t('notiAdmin.mostReadEmpty')}</p>
                ) : (
                  <ol className="na-top-list">
                    {mostRead.map((n, i) => (
                      <li key={n.id}>
                        <span className="na-top-rank">{i + 1}</span>
                        <span className="na-top-text">
                          <strong>{n.title}</strong>
                          <span>
                            {t('notiAdmin.readCount', { count: n.readBy.length })} · {formatDate(n.createdAt)}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </SideCard>
            </aside>
          )}
        </div>
      </div>

      {audienceOpen && (
        <AudienceDialog
          form={form}
          departmentId={departmentId}
          departments={departments}
          staff={staff}
          onChange={updateForm}
          onToggleMember={toggleGroupMember}
          onClose={() => setAudienceOpen(false)}
        />
      )}
      <Toast message={toast} />
    </MainLayout>
  );
}

export default NewsPage;
