import { useState, useSyncExternalStore } from 'react';
import { CircleCheck } from 'lucide-react';
import { getSiteFooter, getSiteLoginText, SITE_FOOTER_EVENT } from '@/services/siteService';
import loginImg from '@/assets/login_illustration.png';
import logo from '@/assets/logo.svg';
import { usePreferences } from '@/context/preferences';
import { useLoginImage, useSiteLogo } from '@/hooks/useProfilePhoto';

function subscribeFooter(callback) {
  window.addEventListener(SITE_FOOTER_EVENT, callback);
  return () => window.removeEventListener(SITE_FOOTER_EVENT, callback);
}

// Cột ảnh bên trái của trang đăng nhập / đổi mật khẩu
function LoginAside() {
  const { t } = usePreferences();
  const sideImage = useLoginImage('side');
  const siteLogo = useSiteLogo();
  const footer = useSyncExternalStore(subscribeFooter, getSiteFooter);
  const loginText = useSyncExternalStore(subscribeFooter, getSiteLoginText);
  const headline = loginText.headline || t('login.headline');
  const features = loginText.features.map((text) => ({ text, Icon: CircleCheck }));
  const [brokenSide, setBrokenSide] = useState(null);
  const customSide = sideImage && sideImage !== brokenSide;

  return (
    <div className="login-left">
      <img
        className="login-left-img"
        src={customSide ? sideImage : loginImg}
        alt={customSide ? '' : t('login.illustration')}
        onError={() => setBrokenSide(sideImage)}
      />
      <div className="login-left-overlay">
        <div className="login-brand">
          <img src={siteLogo || logo} alt="" className="login-brand-logo" />
          <span className="login-brand-text">
            <strong>{t('brand.name')}</strong>
            <span>{footer.schoolName || t('brand.tagline')}</span>
          </span>
        </div>

        <div className="login-pitch">
          <h3>{headline}</h3>
          {features.length > 0 && (
            <ul className="login-features">
              {features.map(({ text, Icon }, i) => (
                <li key={i}>
                  <Icon size={18} className="login-feature-icon" aria-hidden="true" />
                  {text}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

export default LoginAside;
