import { useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  ChevronRight,
  Home,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  UserRound,
} from 'lucide-react';
import { logout } from '@/services/authService';
import { getSiteFooter, SITE_FOOTER_EVENT } from '@/services/siteService';
import logo from '@/assets/logo.svg';
import NotificationBell from './NotificationBell';
import SearchBox from './SearchBox';
import Avatar from '@/components/common/Avatar';
import { findMenuItem } from './menuItems';
import { usePreferences } from '@/context/preferences';
import { useProfilePhoto, useSiteLogo } from '@/hooks/useProfilePhoto';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { getRoleName } from '@/utils/labels';
import './TopBar.css';

function subscribeFooter(callback) {
  window.addEventListener(SITE_FOOTER_EVENT, callback);
  return () => window.removeEventListener(SITE_FOOTER_EVENT, callback);
}

const NAMED_SUB_PAGES = {
  'support/new': 'req.newTitle',
  'support/inbox': 'supportPage.tabRequests',
  'support/settings': 'reqSettings.title',
};

// Mã yêu cầu hỗ trợ trên đường dẫn
function requestCodeOf(itemKey, sub) {
  const match = itemKey === 'support' ? /^requests\/(\d+)$/.exec(sub) : null;
  return match ? `REQ-${match[1].padStart(4, '0')}` : null;
}

// Phần đuôi đường dẫn của trang con
function subPath(pathname, item) {
  if (!item || pathname === item.path) return '';
  const rest = pathname.slice(item.path.length + 1).replace(/\/+$/, '');
  try {
    return decodeURIComponent(rest);
  } catch {
    return rest;
  }
}

// Vị trí trang đang mở
function Breadcrumb() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { t } = usePreferences();
  const item = findMenuItem(pathname);
  const sub = subPath(pathname, item);
  const namedSub = item && sub ? NAMED_SUB_PAGES[`${item.key}/${sub}`] : null;
  const isHome = item?.key === 'home' && !sub;

  const itemIcon = item && (
    <span className="crumb-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none">
        {item.icon}
      </svg>
    </span>
  );

  return (
    <nav className="topbar-crumbs" aria-label={t('topbar.breadcrumb')}>
      <button
        type="button"
        className={`crumb crumb-home ${isHome ? 'here' : ''}`}
        onClick={() => navigate('/home')}
        title={t('nav.home')}
        aria-label={t('nav.home')}
      >
        <Home size={16} />
      </button>
      {item && <ChevronRight size={14} className="crumb-sep" aria-hidden="true" />}
      {item && !sub && (
        <span className="crumb current" aria-current="page">
          {itemIcon}
          <span className="crumb-text">{t(`nav.${item.key}`)}</span>
        </span>
      )}
      {item && sub && (
        <>
          <button type="button" className="crumb crumb-link" onClick={() => navigate(item.path)}>
            {itemIcon}
            <span className="crumb-text">{t(`nav.${item.key}`)}</span>
          </button>
          <ChevronRight size={14} className="crumb-sep" aria-hidden="true" />
          <span className={`crumb current ${namedSub ? '' : 'crumb-sub'}`} aria-current="page">
            <span className="crumb-text">{namedSub ? t(namedSub) : requestCodeOf(item.key, sub) || sub}</span>
          </span>
        </>
      )}
    </nav>
  );
}

function TopBar({ collapsed, onToggleSidebar }) {
  const navigate = useNavigate();
  const { t, lang, setLanguage, theme, toggleTheme } = usePreferences();
  const user = useCurrentUser();
  const photo = useProfilePhoto(user.extension);
  const siteLogo = useSiteLogo();
  const footer = useSyncExternalStore(subscribeFooter, getSiteFooter);
  const brandSub = footer.schoolName || t('brand.tagline');
  const toggleTitle = collapsed ? t('topbar.expandMenu') : t('topbar.collapseMenu');

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  return (
    <header className={`topbar ${collapsed ? 'collapsed' : ''}`}>
      <div className="topbar-brand">
        <button className="topbar-logo" onClick={onToggleSidebar} title={toggleTitle} aria-expanded={!collapsed}>
          <img src={siteLogo || logo} alt="Logo" className="logo-img" />
        </button>
        <span className="topbar-brand-text">
          <span className="topbar-brand-name">{t('brand.name')}</span>
          <span className="topbar-brand-sub" title={brandSub}>
            {brandSub}
          </span>
        </span>
      </div>

      <div className="topbar-main">
        <div className="topbar-left">
          <button
            className="icon-btn topbar-toggle"
            onClick={onToggleSidebar}
            title={toggleTitle}
            aria-label={toggleTitle}
            aria-expanded={!collapsed}
          >
            <Menu size={20} className="topbar-toggle-mobile" />
            {collapsed ? (
              <PanelLeftOpen size={18} className="topbar-toggle-desktop" />
            ) : (
              <PanelLeftClose size={18} className="topbar-toggle-desktop" />
            )}
          </button>
          <Breadcrumb />
        </div>

        <div className="topbar-right">
          <SearchBox user={user} />

          <button
            className="lang-switch"
            onClick={() => setLanguage(lang === 'vi' ? 'en' : 'vi')}
            title={t('topbar.switchLanguage')}
          >
            <span className={lang === 'vi' ? 'active' : ''}>VI</span>
            <span className={lang === 'en' ? 'active' : ''}>EN</span>
          </button>

          <button
            className="icon-btn theme-btn"
            onClick={toggleTheme}
            title={theme === 'dark' ? t('topbar.lightMode') : t('topbar.darkMode')}
          >
            {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </button>

          <NotificationBell />

          <span className="topbar-divider" aria-hidden="true" />

          <div className="avatar-wrapper">
            <button className="avatar-btn" onClick={() => navigate('/settings#account')} title={t('topbar.profile')}>
              <Avatar name={user.name} src={photo} size={34} className="topbar-avatar" />
              <span className="avatar-meta">
                <span className="avatar-meta-name">{user.name}</span>
                <span className="avatar-meta-role">{getRoleName(user.role)}</span>
              </span>
              <ChevronDown size={15} className="avatar-chevron" aria-hidden="true" />
            </button>

            <div className="avatar-dropdown">
              <div className="avatar-dropdown-head">
                <Avatar name={user.name} src={photo} size={42} />
                <span className="avatar-dropdown-info">
                  <span className="avatar-name">{user.name}</span>
                  {user.username && <span className="avatar-sub keycap">{user.username}</span>}
                </span>
              </div>
              <button className="avatar-menu-item" onClick={() => navigate('/settings#account')}>
                <UserRound size={16} />
                {t('topbar.profile')}
              </button>
              <button className="logout-btn" onClick={handleLogout}>
                <LogOut size={16} />
                {t('topbar.logout')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}

export default TopBar;
