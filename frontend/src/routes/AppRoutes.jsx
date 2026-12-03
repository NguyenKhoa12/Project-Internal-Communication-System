import { BrowserRouter, Navigate, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { House, SearchX, ShieldX } from 'lucide-react';
import { getToken } from '@/api/client';
import MainLayout from '@/components/layout/MainLayout';
import { findMenuItem, hasMenuPermission } from '@/components/layout/menuItems';
import { usePreferences } from '@/context/preferences';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import LoginPage from '@/pages/login/LoginPage';
import ChangePasswordPage from '@/pages/change-password/ChangePasswordPage';
import HomePage from '@/pages/home/HomePage';
import SchedulePage from '@/pages/schedule/SchedulePage';
import AssignmentsPage from '@/pages/assignments/AssignmentsPage';
import StaffPage from '@/pages/staff/StaffPage';
import DepartmentsPage from '@/pages/departments/DepartmentsPage';
import CallsPage from '@/pages/calls/CallsPage';
import CallStatsPage from '@/pages/call-stats/CallStatsPage';
import SettingsPage from '@/pages/settings/SettingsPage';
import ChatPage from '@/pages/chat/ChatPage';
import NewsPage from '@/pages/news/NewsPage';
import ConferencePage from '@/pages/conference/ConferencePage';
import ConferenceRoomPage from '@/pages/conference/ConferenceRoomPage';
import GuestJoinPage from '@/pages/conference/GuestJoinPage';
import { ActiveMeetingHost, ActiveMeetingProvider } from '@/context/ActiveMeeting';
import AccountsPage from '@/pages/accounts/AccountsPage';
import DialerPage from '@/pages/dialer/DialerPage';
import VoicemailPage from '@/pages/voicemail/VoicemailPage';
import SupportInboxPage from '@/pages/support/SupportInboxPage';
import SupportHomePage from '@/pages/support/SupportHomePage';
import SupportNewPage from '@/pages/support/SupportNewPage';
import SupportDetailPage from '@/pages/support/SupportDetailPage';
import SupportSettingsPage from '@/pages/support/SupportSettingsPage';

const CHANGE_PASSWORD_PATH = '/change-password';

// Trang báo lỗi
function NotFound({ code = '404', titleKey = 'notfound.title', descKey = 'notfound.desc' }) {
  const { t } = usePreferences();
  const navigate = useNavigate();
  const Icon = code === '403' ? ShieldX : SearchX;

  return (
    <MainLayout>
      <div className="not-found">
        <span className="not-found-icon" aria-hidden="true">
          <Icon size={30} />
        </span>
        <p className="not-found-code">{code}</p>
        <h1 className="not-found-title">{t(titleKey)}</h1>
        <p className="not-found-desc">{t(descKey)}</p>
        <button type="button" className="primary-btn" onClick={() => navigate('/home')}>
          <House size={16} />
          {t('notfound.backHome')}
        </button>
      </div>
    </MainLayout>
  );
}

function PageRoutes() {
  const user = useCurrentUser();
  const { pathname, search, state } = useLocation();
  const loggedIn = Boolean(getToken());
  if (pathname.startsWith('/guest/')) {
    return (
      <Routes>
        <Route path="/guest/:key" element={<GuestJoinPage />} />
      </Routes>
    );
  }
  if (!loggedIn && pathname !== '/') {
    return <Navigate to="/" replace state={{ from: pathname + search }} />;
  }
  if (loggedIn && user.mustChangePassword && pathname !== CHANGE_PASSWORD_PATH) {
    const from = state?.from || (pathname !== '/' ? pathname + search : undefined);
    return <Navigate to={CHANGE_PASSWORD_PATH} replace state={from ? { from } : undefined} />;
  }
  if (loggedIn && pathname === '/') {
    const from = state?.from;
    const dest =
      typeof from === 'string' &&
      from.startsWith('/') &&
      !from.startsWith('//') &&
      from !== '/' &&
      from !== CHANGE_PASSWORD_PATH
        ? from
        : '/home';
    return <Navigate to={dest} replace />;
  }
  const menuItem = findMenuItem(pathname);
  if (loggedIn && menuItem && !hasMenuPermission(menuItem, user.permissions)) {
    return <NotFound code="403" titleKey="noPermission.title" descKey="noPermission.desc" />;
  }

  return (
    <Routes>
      <Route path="/" element={<LoginPage />} />
      <Route path={CHANGE_PASSWORD_PATH} element={<ChangePasswordPage />} />
      <Route path="/home" element={<HomePage />} />
      <Route path="/schedule" element={<SchedulePage />} />
      <Route path="/assignments" element={<AssignmentsPage />} />
      <Route path="/staff" element={<StaffPage />} />
      <Route path="/departments" element={<DepartmentsPage />} />
      <Route path="/calls" element={<CallsPage />} />
      <Route path="/call-stats" element={<CallStatsPage />} />
      <Route path="/voicemail" element={<VoicemailPage />} />
      <Route path="/dialer" element={<DialerPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="/chat" element={<ChatPage />} />
      <Route path="/support" element={<SupportHomePage />} />
      <Route path="/support/new" element={<SupportNewPage />} />
      <Route path="/support/requests/:id" element={<SupportDetailPage />} />
      <Route path="/support/requests" element={<Navigate to="/support" replace />} />
      <Route path="/support/inbox" element={<SupportInboxPage />} />
      <Route path="/support/settings" element={<SupportSettingsPage />} />
      <Route path="/news" element={<NewsPage />} />
      <Route path="/notifications-admin" element={<Navigate to="/news?tab=manage" replace />} />
      <Route path="/conference" element={<ConferencePage />} />
      <Route path="/conference/:code" element={<ConferenceRoomPage />} />
      <Route path="/accounts" element={<AccountsPage />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

function AppRoutes() {
  return (
    <BrowserRouter>
      <ActiveMeetingProvider>
        <PageRoutes />
        <ActiveMeetingHost />
      </ActiveMeetingProvider>
    </BrowserRouter>
  );
}

export default AppRoutes;
