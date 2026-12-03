import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { CircleAlert, Eye, EyeOff, LockKeyhole, Moon, Sun, UserRound } from 'lucide-react';
import './LoginPage.css';
import LoginAside from './LoginAside';
import { getToken } from '@/api/client';
import { clearLoginNotice, login, readLoginNotice } from '@/services/authService';
import { usePreferences } from '@/context/preferences';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useLoginImage } from '@/hooks/useProfilePhoto';

const LOGIN_ERRORS = {
  empty: 'login.errorEmpty',
  invalid: 'login.errorInvalid',
  locked: 'login.errorLocked',
  in_use: 'login.errorInUse',
  throttled: 'login.errorThrottled',
  network: 'login.errorNetwork',
};

// Trang cần quay lại sau khi đăng nhập
function returnPath(state) {
  const from = state?.from;
  return typeof from === 'string' &&
    from.startsWith('/') &&
    !from.startsWith('//') &&
    from !== '/' &&
    from !== '/change-password'
    ? from
    : '/home';
}

function LoginPage() {
  const { t, lang, setLanguage, theme, toggleTheme } = usePreferences();
  const user = useCurrentUser();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [notice] = useState(readLoginNotice);
  useEffect(() => clearLoginNotice(), []);
  const passwordRef = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();

  const background = useLoginImage('background');

  if (getToken()) {
    const dest = returnPath(location.state);
    return <Navigate to={user.mustChangePassword ? '/change-password' : dest} replace />;
  }

  // Enter chuyển xuống ô mật khẩu
  const handleUsernameKeyDown = (e) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    passwordRef.current?.focus();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    const result = await login(username, password, remember);
    setSubmitting(false);
    if (result.status === 'ok') {
      navigate(returnPath(location.state), { replace: true });
      return;
    }
    setError({ key: LOGIN_ERRORS[result.status], minutes: result.minutes });
  };

  return (
    <div
      className={`login-page ${background ? 'has-bg' : ''}`}
      style={background ? { '--login-bg': `url("${background}")` } : undefined}
    >
      <div className="login-toolbar">
        <button
          type="button"
          className="login-tool-btn"
          onClick={() => setLanguage(lang === 'vi' ? 'en' : 'vi')}
          title={t('topbar.switchLanguage')}
        >
          {lang === 'vi' ? 'Tiếng Việt' : 'English'}
        </button>
        <button
          type="button"
          className="login-tool-btn icon"
          onClick={toggleTheme}
          title={theme === 'dark' ? t('topbar.lightMode') : t('topbar.darkMode')}
        >
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>
      </div>

      <div className="login-card">
        <LoginAside />

        <div className="login-right">
          <form onSubmit={handleSubmit}>
            <div className="login-form-head">
              <h2>{t('login.title')}</h2>
            </div>

            <div className="input-group">
              <label htmlFor="username">{t('login.username')}</label>
              <div className="login-field">
                <UserRound size={18} className="login-field-icon" aria-hidden="true" />
                <input
                  id="username"
                  type="text"
                  autoComplete="username"
                  placeholder={t('login.usernameHint')}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  onKeyDown={handleUsernameKeyDown}
                />
              </div>
            </div>

            <div className="input-group">
              <label htmlFor="password">{t('login.password')}</label>
              <div className="login-field login-password">
                <LockKeyhole size={18} className="login-field-icon" aria-hidden="true" />
                <input
                  ref={passwordRef}
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder={t('login.passwordHint')}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="login-password-toggle"
                  onClick={() => setShowPassword((v) => !v)}
                  title={showPassword ? t('login.hidePassword') : t('login.showPassword')}
                  aria-label={showPassword ? t('login.hidePassword') : t('login.showPassword')}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <label className="login-remember">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              {t('login.remember')}
            </label>

            {!error && notice === 'session_replaced' && (
              <p className="login-error" role="status">
                <CircleAlert size={16} aria-hidden="true" />
                <span>{t('login.sessionReplaced')}</span>
              </p>
            )}

            {error && (
              <p className="login-error" role="alert">
                <CircleAlert size={16} aria-hidden="true" />
                <span>{t(error.key, { count: error.minutes })}</span>
              </p>
            )}

            <button type="submit" className="login-btn" disabled={submitting}>
              {submitting && <span className="login-spinner" aria-hidden="true" />}
              {t('login.submit')}
            </button>

            <p className="login-help">{t('login.help')}</p>
          </form>
        </div>
      </div>
    </div>
  );
}

export default LoginPage;
