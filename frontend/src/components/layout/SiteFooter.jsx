import { useEffect, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { Globe, Mail, MapPin, Phone } from 'lucide-react';
import logo from '@/assets/logo.svg';
import SocialIcon from '@/components/common/SocialIcon';
import { socialLabel } from '@/utils/social';
import { useSiteLogo } from '@/hooks/useProfilePhoto';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { getLocale, t } from '@/i18n';
import { getSiteFooter, getSiteStats, refreshSiteStats, SITE_FOOTER_EVENT } from '@/services/siteService';
import './SiteFooter.css';

const STATS_REFRESH_MS = 60 * 1000;
const YEAR = new Date().getFullYear();

function subscribe(callback) {
  window.addEventListener(SITE_FOOTER_EVENT, callback);
  return () => window.removeEventListener(SITE_FOOTER_EVENT, callback);
}

// Chuẩn hóa liên kết website
function websiteHref(value) {
  const url = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    return new URL(url).href;
  } catch {
    return null;
  }
}

// Chân trang
function SiteFooter() {
  const footer = useSyncExternalStore(subscribe, getSiteFooter);
  const stats = useSyncExternalStore(subscribe, getSiteStats);
  const siteLogo = useSiteLogo();
  const user = useCurrentUser();
  const canEdit = user.permissions.includes('system.settings');

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') refreshSiteStats().catch(() => {});
    };
    refresh();
    const timer = setInterval(refresh, STATS_REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  const name = footer.schoolName || t('footer.system');
  const socials = footer.socials || [];
  const website = footer.website && websiteHref(footer.website);
  const hasContact = footer.phone || footer.email || website;
  const total = typeof stats?.total === 'number' ? stats.total.toLocaleString(getLocale()) : '—';

  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="site-footer-brand">
          <div className="site-footer-identity">
            <img src={siteLogo || logo} alt="" className="site-footer-logo" />
            <div>
              {footer.unit && <div className="site-footer-unit">{footer.unit}</div>}
              <div className="site-footer-name">{name}</div>
              {!footer.schoolName && canEdit && (
                <Link to="/settings#system" className="site-footer-setup">
                  {t('footer.setup')}
                </Link>
              )}
            </div>
          </div>

          {footer.campuses.length > 0 && (
            <ul className="site-footer-list">
              {footer.campuses.map((c, i) => (
                <li key={i}>
                  <MapPin size={16} />
                  <span>
                    {c.name && (
                      <strong>
                        {c.name}
                        {c.address ? ': ' : ''}
                      </strong>
                    )}
                    {c.address}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {socials.length > 0 && (
          <section className="site-footer-col">
            <h3>{t('footer.socials')}</h3>
            <ul className="site-footer-list">
              {socials.map((s, i) => (
                <li key={i}>
                  <SocialIcon type={s.type} size={16} />
                  <a href={s.url} target="_blank" rel="noopener noreferrer">
                    {socialLabel(s)}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        {hasContact && (
          <section className="site-footer-col">
            <h3>{t('footer.contact')}</h3>
            <ul className="site-footer-list">
              {footer.phone && (
                <li>
                  <Phone size={16} />
                  <a href={`tel:${footer.phone.replace(/[^\d+]/g, '')}`}>{footer.phone}</a>
                </li>
              )}
              {footer.email && (
                <li>
                  <Mail size={16} />
                  <a href={`mailto:${footer.email}`}>{footer.email}</a>
                </li>
              )}
              {website && (
                <li>
                  <Globe size={16} />
                  <a href={website} target="_blank" rel="noopener noreferrer">
                    {footer.website.replace(/^https?:\/\//i, '').replace(/\/$/, '')}
                  </a>
                </li>
              )}
            </ul>
          </section>
        )}
      </div>

      <div className="site-footer-bottom">
        <span>
          © {YEAR} {name}. {t('footer.rights')}
        </span>
        <span>
          {t('footer.total')}: <strong>{total}</strong>
        </span>
      </div>
    </footer>
  );
}

export default SiteFooter;
