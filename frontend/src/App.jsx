import { useEffect } from 'react';
import AppRoutes from '@/routes/AppRoutes';
import PreferencesProvider from '@/context/PreferencesProvider';
import SoftphoneProvider from '@/context/SoftphoneProvider';
import CallScreen from '@/components/layout/CallScreen';
import {
  api,
  AUTH_EXPIRED_EVENT,
  getToken,
  isPasswordChangeRequired,
  PASSWORD_CHANGE_REQUIRED_EVENT,
  TOKEN_KEY,
} from '@/api/client';
import { resetStores } from '@/utils/storage';
import { onRealtime, syncRealtime, wakeRealtime } from '@/api/realtime';
import { logout, refreshSession, SESSION_CHANGED_EVENT, setLoginNotice } from '@/services/authService';
import { loadLoginImages, loadSiteLogo } from '@/services/photoService';
import { refreshPresence } from '@/services/presenceService';
import { loadSiteFooter, loadSiteLoginText } from '@/services/siteService';
import { loadAllData, refreshFrequent, refreshOccasional } from '@/services/syncService';
import { watchFavicon } from '@/utils/favicon';

onRealtime('session:replaced', () => {
  if (getToken()) api('/auth/me').catch(() => {});
});

const FREQUENT_REFRESH_MS = 5 * 1000;
const OCCASIONAL_REFRESH_MS = 60 * 1000;
const PRESENCE_REFRESH_MS = 20 * 1000;

function isVisible() {
  return document.visibilityState === 'visible';
}

// Phiên đăng nhập thay đổi
function onSessionChanged() {
  syncRealtime();
  loadAllData().catch(() => {});
}

// Server báo phải đổi mật khẩu
function onPasswordChangeRequired() {
  refreshSession().catch(() => {});
}

// Đăng nhập / đăng xuất ở tab khác
function onStorage(e) {
  if (e.key !== null && e.key !== TOKEN_KEY) return;
  if (!getToken()) {
    logout();
    return;
  }
  resetStores();
  refreshSession().catch(() => {});
}

// Tải lại khi quay lại tab
function refreshWhenVisible() {
  if (!isVisible()) return;
  wakeRealtime();
  refreshFrequent();
  refreshOccasional();
}

function App() {
  useEffect(() => watchFavicon(), []);

  useEffect(() => {
    // Phiên hết hạn hoặc bị đăng nhập ở máy khác
    const onExpired = (e) => {
      if (e?.detail?.reason === 'session_replaced') setLoginNotice('session_replaced');
      logout();
      if (window.location.pathname !== '/') window.location.assign('/');
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    window.addEventListener(SESSION_CHANGED_EVENT, onSessionChanged);
    window.addEventListener(PASSWORD_CHANGE_REQUIRED_EVENT, onPasswordChangeRequired);
    window.addEventListener('storage', onStorage);
    window.addEventListener('online', wakeRealtime);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    const frequent = setInterval(() => isVisible() && refreshFrequent(), FREQUENT_REFRESH_MS);
    const occasional = setInterval(() => isVisible() && refreshOccasional(), OCCASIONAL_REFRESH_MS);
    const presence = setInterval(
      () => getToken() && !isPasswordChangeRequired() && refreshPresence().catch(() => {}),
      PRESENCE_REFRESH_MS
    );
    syncRealtime();
    if (getToken()) refreshSession().catch(() => {});
    loadSiteLogo().catch(() => {});
    loadLoginImages().catch(() => {});
    loadSiteFooter().catch(() => {});
    loadSiteLoginText().catch(() => {});
    return () => {
      window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
      window.removeEventListener(SESSION_CHANGED_EVENT, onSessionChanged);
      window.removeEventListener(PASSWORD_CHANGE_REQUIRED_EVENT, onPasswordChangeRequired);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('online', wakeRealtime);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      clearInterval(frequent);
      clearInterval(occasional);
      clearInterval(presence);
    };
  }, []);

  return (
    <PreferencesProvider>
      <SoftphoneProvider>
        <AppRoutes />
        <CallScreen />
      </SoftphoneProvider>
    </PreferencesProvider>
  );
}

export default App;
