import { useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CircleAlert, KeyRound, LockKeyhole, ShieldCheck } from 'lucide-react';
import '@/pages/login/LoginPage.css';
import './ChangePasswordPage.css';
import LoginAside from '@/pages/login/LoginAside';
import { changePassword, logout } from '@/services/authService';
import { usePreferences } from '@/context/preferences';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useLoginImage } from '@/hooks/useProfilePhoto';

const MIN_LENGTH = 8;

const SERVER_ERRORS = {
  wrong_password: 'pwd.errorWrong',
  password_short: 'pwd.errorShort',
  password_long: 'pwd.errorLong',
  password_composition: 'pwd.errorComposition',
  password_username: 'pwd.errorUsername',
  password_weak: 'pwd.errorWeak',
  same_password: 'pwd.errorSame',
  too_many_attempts: 'pwd.errorThrottled',
  network: 'pwd.errorNetwork',
};

// Đổi mật khẩu
function ChangePasswordPage() {
  const { t } = usePreferences();
  const user = useCurrentUser();
  const navigate = useNavigate();
  const location = useLocation();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const forced = user.mustChangePassword;
  const background = useLoginImage('background');
  const newRef = useRef(null);
  const confirmRef = useRef(null);

  // Enter chuyển sang ô tiếp theo
  const moveOnEnter = (e, ref) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    ref.current?.focus();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    let key = '';
    if (!current) key = 'pwd.errorEmpty';
    else if (next.length < MIN_LENGTH) key = 'pwd.errorShort';
    else if (next !== confirm) key = 'pwd.errorMismatch';
    else if (next === current) key = 'pwd.errorSame';
    if (key) {
      setError(t(key));
      return;
    }
    setSubmitting(true);
    const result = await changePassword(current, next);
    setSubmitting(false);
    if (result.status === 'ok') {
      const from = location.state?.from;
      const target =
        typeof from === 'string' &&
        from.startsWith('/') &&
        !from.startsWith('//') &&
        from !== '/' &&
        from !== '/change-password'
          ? from
          : '/home';
      navigate(target, { replace: true });
      return;
    }
    setError(t(SERVER_ERRORS[result.status] || 'pwd.errorNetwork'));
  };

  const handleLogout = () => {
    logout();
    navigate('/', { replace: true });
  };

  const handleCancel = () => {
    if (location.key !== 'default') {
      navigate(-1);
    } else {
      navigate('/settings');
    }
  };

  const inputType = showPassword ? 'text' : 'password';

  return (
    <div
      className={`login-page ${background ? 'has-bg' : ''}`}
      style={background ? { '--login-bg': `url("${background}")` } : undefined}
    >
      <div className="login-card">
        <LoginAside />

        <div className="login-right">
          <form onSubmit={handleSubmit}>
            <div className="login-form-head">
              <span className="login-form-icon" aria-hidden="true">
                <KeyRound size={22} />
              </span>
              <h2>{forced ? t('pwd.forcedTitle') : t('pwd.title')}</h2>
              {forced && <p className="pwd-desc">{t('pwd.forcedDesc')}</p>}
            </div>
            <input type="text" name="username" autoComplete="username" value={user.extension} readOnly hidden />

            <div className="input-group">
              <label htmlFor="pwd-current">{t('pwd.current')}</label>
              <div className="login-field">
                <LockKeyhole size={18} className="login-field-icon" aria-hidden="true" />
                <input
                  id="pwd-current"
                  type={inputType}
                  autoComplete="current-password"
                  autoFocus
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                  onKeyDown={(e) => moveOnEnter(e, newRef)}
                />
              </div>
            </div>
            <div className="input-group">
              <label htmlFor="pwd-new">{t('pwd.new')}</label>
              <div className="login-field">
                <KeyRound size={18} className="login-field-icon" aria-hidden="true" />
                <input
                  ref={newRef}
                  id="pwd-new"
                  type={inputType}
                  autoComplete="new-password"
                  value={next}
                  onChange={(e) => setNext(e.target.value)}
                  onKeyDown={(e) => moveOnEnter(e, confirmRef)}
                />
              </div>
            </div>
            <div className="input-group">
              <label htmlFor="pwd-confirm">{t('pwd.confirm')}</label>
              <div className="login-field">
                <ShieldCheck size={18} className="login-field-icon" aria-hidden="true" />
                <input
                  ref={confirmRef}
                  id="pwd-confirm"
                  type={inputType}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </div>
            </div>

            <label className="login-remember">
              <input type="checkbox" checked={showPassword} onChange={(e) => setShowPassword(e.target.checked)} />
              {t('pwd.show')}
            </label>

            {error && (
              <p className="login-error" role="alert">
                <CircleAlert size={16} aria-hidden="true" />
                <span>{error}</span>
              </p>
            )}

            <button type="submit" className="login-btn" disabled={submitting}>
              {t('pwd.submit')}
            </button>
            {forced ? (
              <button type="button" className="pwd-secondary" onClick={handleLogout}>
                {t('pwd.logout')}
              </button>
            ) : (
              <button type="button" className="pwd-secondary" onClick={handleCancel}>
                {t('common.cancel')}
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}

export default ChangePasswordPage;
