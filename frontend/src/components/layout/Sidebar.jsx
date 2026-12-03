import { useLocation, useNavigate } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { logout } from '@/services/authService';
import { getCurrentUser } from '@/utils/currentUser';
import { usePreferences } from '@/context/preferences';
import { useAssignmentAlerts } from '@/hooks/useAssignmentAlerts';
import { useChatUnread } from '@/hooks/useChatUnread';
import { useVoicemailUnread } from '@/hooks/useVoicemailUnread';
import { useSupportWaiting } from '@/hooks/useSupportWaiting';
import { hasMenuPermission, MENU_ITEMS, MENU_SECTIONS } from './menuItems';
import './Sidebar.css';

// Kiểm tra mục menu đang chọn
function isItemActive(path, pathname) {
  return pathname === path || pathname.startsWith(`${path}/`);
}

// Số trên huy hiệu
function badgeText(count) {
  return count > 99 ? '99+' : String(count);
}

// Gom các mục liền nhau cùng nhóm thành từng khối
function groupBySection(items) {
  const groups = [];
  items.forEach((item) => {
    const last = groups[groups.length - 1];
    if (last && last.section === item.section) last.items.push(item);
    else groups.push({ section: item.section, items: [item] });
  });
  return groups;
}

function Sidebar({ collapsed, onNavigate }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = usePreferences();
  const user = getCurrentUser();
  const chatUnread = useChatUnread();
  const voicemailUnread = useVoicemailUnread();
  const supportWaiting = useSupportWaiting();
  const assignmentAlerts = useAssignmentAlerts();

  const counts = {
    chat: chatUnread,
    voicemail: voicemailUnread,
    support: supportWaiting,
    schedule: assignmentAlerts.length,
  };

  const items = MENU_ITEMS.filter((item) => hasMenuPermission(item, user.permissions));
  const groups = groupBySection(items);
  const topGroups = groups.filter((g) => !MENU_SECTIONS[g.section]?.bottom);
  const bottomGroups = groups.filter((g) => MENU_SECTIONS[g.section]?.bottom);

  const renderItem = (item) => {
    const active = isItemActive(item.path, location.pathname);
    const count = counts[item.key] || 0;
    const label = t(`nav.${item.key}`);
    return (
      <button
        key={item.key}
        className={`sidebar-item ${active ? 'active' : ''}`}
        onClick={() => {
          navigate(item.path);
          onNavigate?.();
        }}
        title={collapsed ? label : undefined}
        aria-current={active ? 'page' : undefined}
      >
        <span className="sidebar-icon">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none">
            {item.icon}
          </svg>
        </span>
        <span className="sidebar-label">{label}</span>
        {count > 0 && <span className="sidebar-badge">{badgeText(count)}</span>}
      </button>
    );
  };

  const renderGroup = (group) => (
    <div key={group.section} className={`sidebar-section section-${group.section}`}>
      {MENU_SECTIONS[group.section]?.label && (
        <div className="sidebar-section-label">{t(`nav.section.${group.section}`)}</div>
      )}
      {group.items.map(renderItem)}
    </div>
  );

  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`}>
      <nav className="sidebar-nav" aria-label={t('nav.menu')}>
        <div className="sidebar-main">{topGroups.map(renderGroup)}</div>

        <div className="sidebar-bottom">
          {bottomGroups.map(renderGroup)}
          <button
            className="sidebar-item sidebar-logout"
            onClick={() => {
              logout();
              navigate('/');
            }}
            title={collapsed ? t('topbar.logout') : undefined}
          >
            <span className="sidebar-icon">
              <LogOut size={20} />
            </span>
            <span className="sidebar-label">{t('topbar.logout')}</span>
          </button>
        </div>
      </nav>
    </aside>
  );
}

export default Sidebar;
