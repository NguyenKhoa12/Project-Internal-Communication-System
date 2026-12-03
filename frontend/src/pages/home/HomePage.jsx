import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, MessageCircle, Phone, Pin, Users, Video, X } from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import Avatar from '@/components/common/Avatar';
import { CategoryTag, NewsCover } from '@/components/common/NewsCategory';
import { usePreferences } from '@/context/preferences';
import { getCurrentUser } from '@/utils/currentUser';
import {
  formatClock,
  formatClockSeconds,
  formatDate,
  formatLongDate,
  formatPostedAt,
  VN_TIME_ZONE,
  weekdayShort,
} from '@/utils/format';

import { STAFF_UPDATED_EVENT } from '@/services/staffService';
import {
  NOTI_CATEGORIES,
  NOTI_UPDATED_EVENT,
  getNotificationsForUser,
  markAsRead,
} from '@/services/notificationService';
import { CONF_UPDATED_EVENT, getRoomStatus, getRoomsForUser } from '@/services/conferenceService';
import { getDepartmentName, getCategoryLabel, getTargetLabel } from '@/utils/labels';
import { findMenuItem, hasMenuPermission } from '@/components/layout/menuItems';
import './HomePage.css';

const HOME_NEWS_LIMIT = 3;

function excerpt(text, max = 160) {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max).trimEnd()}…` : clean;
}

// Một tin ở bảng tin Trang chủ
function HomeNewsItem({ news: n, compact = false, unread, onOpen }) {
  const { t } = usePreferences();
  return (
    <button type="button" className={`news-featured ${compact ? 'compact' : ''}`} onClick={() => onOpen(n.id)}>
      <NewsCover category={n.category} notification={n} large={!compact} />
      <span className="news-featured-body">
        <span className="news-card-tags">
          <CategoryTag category={n.category} />
          {n.pinned && (
            <span className="news-pinned">
              <Pin size={12} /> {t('home.pinned')}
            </span>
          )}
          {unread && <span className="news-new">{t('home.new')}</span>}
        </span>
        <span className={compact ? 'news-card-title' : 'news-featured-title'}>{n.title}</span>
        <span className={compact ? 'news-card-excerpt' : 'news-featured-excerpt'}>
          {excerpt(n.message, compact ? 160 : 240)}
        </span>
        <span className="news-meta">
          <Avatar name={n.senderName} extension={n.senderExt} size={compact ? 22 : 26} />
          <span className="news-meta-author">{n.senderName}</span>
          <span>·</span>
          <time dateTime={n.createdAt}>{formatPostedAt(n.createdAt)}</time>
          {!compact && (
            <>
              <span>·</span>
              <span>{getTargetLabel(n)}</span>
            </>
          )}
        </span>
      </span>
    </button>
  );
}

// Khung đọc bài
function ArticleReader({ article, onClose }) {
  const { t } = usePreferences();

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <article className="news-reader" onClick={(e) => e.stopPropagation()}>
        <NewsCover category={article.category} notification={article} large />
        <button className="news-reader-close" onClick={onClose} title={t('common.close')}>
          <X size={18} />
        </button>
        <div className="news-reader-body">
          <div className="news-card-tags">
            <CategoryTag category={article.category} />
            {article.pinned && (
              <span className="news-pinned">
                <Pin size={12} /> {t('home.pinned')}
              </span>
            )}
          </div>
          <h2 className="news-reader-title">{article.title}</h2>
          <div className="news-byline">
            <Avatar name={article.senderName} extension={article.senderExt} size={36} />
            <div>
              <div className="news-byline-name">{article.senderName}</div>
              <div className="news-byline-meta">
                {formatClock(article.createdAt)} · {formatDate(article.createdAt)} ·{' '}
                {t('home.sentTo', { target: getTargetLabel(article) })}
              </div>
            </div>
          </div>
          <div className="news-reader-content">
            {article.message.split(/\n+/).map((para, i) => (
              <p key={i}>{para}</p>
            ))}
          </div>
        </div>
      </article>
    </div>
  );
}

const VN_TIME_PARTS = new Intl.DateTimeFormat('en-GB', {
  timeZone: VN_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function vnTimeParts(date) {
  const parts = {};
  VN_TIME_PARTS.formatToParts(date).forEach((p) => {
    parts[p.type] = Number(p.value);
  });
  return { h: parts.hour % 24, m: parts.minute, s: parts.second };
}

const CLOCK_MARKS = Array.from({ length: 60 }, (_, i) => i);
const CLOCK_NUMBERS = Array.from({ length: 12 }, (_, i) => {
  const n = i + 1;
  const angle = (n * 30 * Math.PI) / 180;
  return { n, x: 60 + 35 * Math.sin(angle), y: 60 - 35 * Math.cos(angle) };
});

// Đồng hồ treo tường giờ Việt Nam
function WallClock({ date }) {
  const { h, m, s } = vnTimeParts(date);
  const rotate = (deg) => `rotate(${deg} 60 60)`;
  return (
    <svg className="wall-clock" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="wall-clock-bezel" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5c4433" />
          <stop offset="1" stopColor="#2a1e15" />
        </linearGradient>
        <radialGradient id="wall-clock-face" cx="0.5" cy="0.42" r="0.6">
          <stop offset="0" stopColor="#fffdf8" />
          <stop offset="1" stopColor="#efeadf" />
        </radialGradient>
      </defs>
      <circle cx="60" cy="60" r="59" fill="url(#wall-clock-bezel)" />
      <circle cx="60" cy="60" r="53" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="1" />
      <circle cx="60" cy="60" r="52" fill="url(#wall-clock-face)" />
      {CLOCK_MARKS.map((i) => (
        <line
          key={i}
          className={i % 5 === 0 ? 'wall-clock-mark hour' : 'wall-clock-mark'}
          x1="60"
          y1="11"
          x2="60"
          y2={i % 5 === 0 ? 17 : 13.5}
          transform={rotate(i * 6)}
        />
      ))}
      {CLOCK_NUMBERS.map(({ n, x, y }) => (
        <text key={n} className="wall-clock-number" x={x} y={y} textAnchor="middle" dominantBaseline="central">
          {n}
        </text>
      ))}
      <line
        className="wall-clock-hand hour"
        x1="60"
        y1="67"
        x2="60"
        y2="33"
        transform={rotate((h % 12) * 30 + m * 0.5)}
      />
      <line className="wall-clock-hand minute" x1="60" y1="69" x2="60" y2="19" transform={rotate(m * 6 + s * 0.1)} />
      <g transform={rotate(s * 6)}>
        <line className="wall-clock-hand second" x1="60" y1="76" x2="60" y2="15" />
        <circle className="wall-clock-counterweight" cx="60" cy="71" r="2.6" />
      </g>
      <circle cx="60" cy="60" r="3.6" fill="#1b1a18" />
      <circle cx="60" cy="60" r="1.6" fill="#d63c2f" />
    </svg>
  );
}

// Phần đầu Trang chủ
function HomeHeader({ user, children }) {
  const { t } = usePreferences();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer;
    // Cập nhật đồng hồ mỗi giây
    const tick = () => {
      setNow(new Date());
      timer = setTimeout(tick, 1000 - (Date.now() % 1000));
    };
    timer = setTimeout(tick, 1000 - (Date.now() % 1000));
    return () => clearTimeout(timer);
  }, []);

  const numericExtension = /^\d+$/.test(user.username);

  return (
    <header className="home-header">
      <figure className="home-clock">
        <WallClock date={now} />
        <figcaption className="home-clock-caption">
          <time dateTime={now.toISOString()}>{formatClockSeconds(now)}</time>
          <span>{t('home.vnTimeShort')}</span>
        </figcaption>
      </figure>
      <div className="home-header-text">
        <h1 className="page-title home-today">{formatLongDate(now, VN_TIME_ZONE)}</h1>
        <p className="home-whoami">
          <span className="home-whoami-name">{user.name}</span>
          {user.department && <span>{getDepartmentName(user.department)}</span>}
          {user.username && (
            <span className="home-whoami-ext">
              {t(numericExtension ? 'home.extensionLabel' : 'home.accountLabel')}
              <span className="keycap">{user.username}</span>
            </span>
          )}
        </p>
        {children}
      </div>
    </header>
  );
}

function HomePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = usePreferences();
  const [searchParams, setSearchParams] = useSearchParams();
  const [user, setUser] = useState(getCurrentUser);
  const [notifications, setNotifications] = useState(() => getNotificationsForUser(getCurrentUser()));
  const [rooms, setRooms] = useState(() => getRoomsForUser(getCurrentUser()));
  const [category, setCategory] = useState('all');
  const newsRef = useRef(null);
  // Kiểm tra quyền vào trang
  const can = (path) => {
    const item = findMenuItem(path);
    return !item || hasMenuPermission(item, user.permissions);
  };

  useEffect(() => {
    const refresh = () => {
      const u = getCurrentUser();
      setUser(u);
      setNotifications(getNotificationsForUser(u));
      setRooms(getRoomsForUser(u));
    };
    const events = [NOTI_UPDATED_EVENT, CONF_UPDATED_EVENT, STAFF_UPDATED_EVENT, 'storage'];
    events.forEach((evt) => window.addEventListener(evt, refresh));
    return () => events.forEach((evt) => window.removeEventListener(evt, refresh));
  }, []);

  useEffect(() => {
    if (location.hash === '#news') {
      newsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [location.key, location.hash]);

  const openId = searchParams.get('article');
  const openArticle = openId ? notifications.find((n) => String(n.id) === openId) || null : null;
  const openArticleId = openArticle?.id;

  useEffect(() => {
    if (openArticleId !== undefined) markAsRead(openArticleId, user.extension);
  }, [openArticleId, user.extension]);

  const upcomingRooms = useMemo(
    () =>
      rooms
        .filter((r) => getRoomStatus(r) !== 'ended')
        .sort((a, b) => new Date(a.startTime) - new Date(b.startTime))
        .slice(0, 3),
    [rooms]
  );

  const isUnread = (n) => !n.readBy.includes(user.extension);

  const visible =
    category === 'all' ? notifications : notifications.filter((n) => (n.category || 'general') === category);
  const picked = new Set(
    [...visible.filter((n) => n.pinned), ...visible.filter((n) => !n.pinned)].slice(0, HOME_NEWS_LIMIT)
  );
  const homeNews = visible.filter((n) => picked.has(n));

  const showArticle = (id) => setSearchParams({ article: String(id) });
  const closeArticle = () => setSearchParams({});

  return (
    <MainLayout>
      <div className="home-top">
        <HomeHeader user={user}>
          <nav className="home-shortcuts" aria-label={t('home.shortcuts')}>
            {can('/chat') && (
              <button className="home-shortcut" onClick={() => navigate('/chat')}>
                <MessageCircle size={16} className="home-shortcut-icon" aria-hidden="true" />
                {t('nav.chat')}
              </button>
            )}
            {can('/conference') && (
              <button className="home-shortcut" onClick={() => navigate('/conference')}>
                <Video size={16} className="home-shortcut-icon" aria-hidden="true" />
                {t('nav.conference')}
              </button>
            )}
            {can('/calls') && (
              <button className="home-shortcut" onClick={() => navigate('/calls')}>
                <Phone size={16} className="home-shortcut-icon" aria-hidden="true" />
                {t('home.shortcutCalls')}
              </button>
            )}
            {can('/staff') && (
              <button className="home-shortcut" onClick={() => navigate('/staff')}>
                <Users size={16} className="home-shortcut-icon" aria-hidden="true" />
                {t('home.shortcutStaff')}
              </button>
            )}
          </nav>
        </HomeHeader>

        <section className="home-panel home-meetings" aria-labelledby="home-meetings-title">
          <div className="home-panel-header">
            <h2 id="home-meetings-title" className="home-panel-title">
              {t('home.upcomingMeetings')}
            </h2>
            <button className="link-btn" onClick={() => navigate('/conference')}>
              {t('common.viewAll')}
            </button>
          </div>
          {upcomingRooms.length === 0 && <p className="home-panel-empty">{t('home.noMeetings')}</p>}
          {upcomingRooms.map((r) => {
            const live = getRoomStatus(r) === 'live';
            const start = new Date(r.startTime);
            return (
              <div key={r.id} className="home-meeting">
                <div className="home-meeting-date">
                  <span>{weekdayShort(r.startTime)}</span>
                  <strong>{start.getDate()}</strong>
                </div>
                <div className="home-meeting-info">
                  <span className="home-meeting-title" title={r.title}>
                    {r.title}
                  </span>
                  {live ? (
                    <span className="home-meeting-time live">
                      <span className="home-live-dot" /> {t('conf.status.live')}
                    </span>
                  ) : (
                    <span className="home-meeting-time">
                      {formatClock(r.startTime)}
                      {!r.instant && ` · ${t('common.minutes', { count: r.durationMin })}`}
                    </span>
                  )}
                </div>
                <button
                  className={`home-meeting-btn ${live ? 'primary' : ''}`}
                  onClick={() => navigate(`/conference/${r.code}`)}
                >
                  {live ? t('common.join') : t('common.details')}
                </button>
              </div>
            );
          })}
        </section>
      </div>

      <section className="news-section" id="news" ref={newsRef}>
        <div className="news-section-header">
          <h2 className="home-section-title">{t('home.news')}</h2>
          <div className="news-filters">
            <button className={`news-chip ${category === 'all' ? 'active' : ''}`} onClick={() => setCategory('all')}>
              {t('common.all')}
            </button>
            {NOTI_CATEGORIES.map((c) => (
              <button
                key={c.id}
                className={`news-chip ${category === c.id ? 'active' : ''}`}
                onClick={() => setCategory(c.id)}
              >
                {getCategoryLabel(c.id)}
              </button>
            ))}
          </div>
        </div>

        {homeNews.length === 0 && (
          <div className="news-empty">{t(notifications.length === 0 ? 'home.newsNone' : 'home.newsEmpty')}</div>
        )}

        {homeNews.length > 0 && (
          <div className="news-board">
            {homeNews.map((n, i) => (
              <HomeNewsItem
                key={n.id}
                news={n}
                compact={homeNews.length === HOME_NEWS_LIMIT && i > 0}
                unread={isUnread(n)}
                onOpen={showArticle}
              />
            ))}
          </div>
        )}

        {notifications.length > 0 && (
          <button type="button" className="news-all" onClick={() => navigate('/news')}>
            <span>{t('home.newsAll')}</span>
            <span className="news-all-count">{t('home.newsAllCount', { count: notifications.length })}</span>
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        )}
      </section>

      {openArticle && <ArticleReader article={openArticle} onClose={closeArticle} />}
    </MainLayout>
  );
}

export default HomePage;
