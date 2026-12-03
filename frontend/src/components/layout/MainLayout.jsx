import { useState } from 'react';
import TopBar from './TopBar';
import Sidebar from './Sidebar';
import IncomingCallBar from './IncomingCallBar';
import SupportChat from './SupportChat';
import SiteFooter from './SiteFooter';
import { isMobile } from '@/utils/mobile';
import './MainLayout.css';

const SIDEBAR_KEY = 'app_sidebar_collapsed';

// Đọc trạng thái thu gọn menu
function readCollapsed() {
  try {
    const saved = localStorage.getItem(SIDEBAR_KEY);
    return saved === 'true' || saved === '1';
  } catch {
    return false;
  }
}

function MainLayout({ children, fullBleed = false }) {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [menuOpen, setMenuOpen] = useState(false);

  const toggleSidebar = () => {
    if (isMobile()) {
      setMenuOpen((open) => !open);
      return;
    }
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(SIDEBAR_KEY, String(next));
    } catch {}
  };

  return (
    <div className={`app-layout ${menuOpen ? 'menu-open' : ''}`}>
      <TopBar collapsed={collapsed} onToggleSidebar={toggleSidebar} />
      <Sidebar collapsed={collapsed} onNavigate={() => setMenuOpen(false)} />
      {menuOpen && <div className="sidebar-backdrop" onClick={() => setMenuOpen(false)} />}
      <IncomingCallBar />
      <main className={`app-content ${collapsed ? 'collapsed' : ''} ${fullBleed ? 'full-bleed' : ''}`}>{children}</main>
      {!fullBleed && (
        <div className={`app-footer ${collapsed ? 'collapsed' : ''}`}>
          <SiteFooter />
        </div>
      )}
      {!fullBleed && <SupportChat />}
    </div>
  );
}

export default MainLayout;
