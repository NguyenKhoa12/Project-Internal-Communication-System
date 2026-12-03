import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bell, Check, MonitorCog, Moon, Palette, Phone, Sun, UserRound } from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import { AvatarUploader, LoginImageUploader, LogoUploader } from '@/components/common/ImageUploaders';
import { usePreferences } from '@/context/preferences';
import { getCurrentUser } from '@/utils/currentUser';
import { loadSettings, previewSettings, saveSettings } from '@/services/settingsService';
import { softphoneErrorText } from '@/services/callService';
import { PREFS_UPDATED_EVENT } from '@/services/prefsService';
import { useSoftphoneContext } from '@/context/softphone';
import { getRoleName } from '@/utils/labels';
import FooterSettings from './FooterSettings';
import LoginTextSettings from './LoginTextSettings';
import PersonalInfoCard from './PersonalInfoCard';
import './SettingsPage.css';

const TABS = [
  { id: 'account', icon: UserRound, title: 'settings.account', desc: 'settings.accountDesc' },
  { id: 'appearance', icon: Palette, title: 'settings.appearance', desc: 'settings.appearanceDesc' },
  { id: 'calls', icon: Phone, title: 'settings.calls', desc: 'settings.callsDesc' },
  { id: 'notifications', icon: Bell, title: 'settings.notifications', desc: 'settings.notificationsDesc' },
  {
    id: 'system',
    icon: MonitorCog,
    title: 'settings.system',
    desc: 'settings.systemDesc',
    permission: 'system.settings',
  },
];

// Mục đang mở theo #hash
function tabFromHash(tabs, hash) {
  return tabs.find((tab) => `#${tab.id}` === hash) || tabs[0];
}

// Thẻ cài đặt
function Card({ title, desc, action, children }) {
  return (
    <section className="settings-card">
      {title && (
        <div className={`settings-card-head ${action ? 'with-action' : ''}`}>
          <div className="settings-card-head-text">
            <h2 className="settings-card-title">{title}</h2>
            {desc && <p className="settings-card-desc">{desc}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

function InfoRow({ label, value }) {
  return (
    <div className="settings-row settings-row-info">
      <span className="settings-row-label">{label}</span>
      <span className="settings-row-value">{value}</span>
    </div>
  );
}

function RowText({ label, desc }) {
  return (
    <span className="settings-row-text">
      <span className="settings-row-title">{label}</span>
      <span className="settings-row-desc">{desc}</span>
    </span>
  );
}

function ToggleRow({ label, desc, checked, onChange }) {
  return (
    <label className="settings-row settings-row-toggle">
      <RowText label={label} desc={desc} />
      <span className="settings-switch">
        <input type="checkbox" checked={checked} onChange={onChange} />
        <span className="settings-switch-track" />
      </span>
    </label>
  );
}

// Hàng thanh trượt âm lượng 0–100%
function VolumeRow({ label, desc, value, onChange }) {
  return (
    <div className="settings-row settings-row-volume">
      <RowText label={label} desc={desc} />
      <div className="settings-volume">
        <input
          type="range"
          min="0"
          max="100"
          step="5"
          value={value}
          aria-label={label}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <span className="settings-volume-value">{value}%</span>
      </div>
    </div>
  );
}

// Hàng chọn một trong vài giá trị
function ChoiceRow({ label, desc, value, options, onChange }) {
  return (
    <div className="settings-row settings-row-choice">
      <RowText label={label} desc={desc} />
      <div className="settings-segmented" role="group" aria-label={label}>
        {options.map(({ value: option, label: text, icon: Icon }) => {
          const active = option === value;
          return (
            <button
              key={option}
              type="button"
              className={active ? 'active' : ''}
              aria-pressed={active}
              onClick={() => onChange(option)}
            >
              {active ? <Check size={16} /> : Icon && <Icon size={16} />}
              {text}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function SettingsPage() {
  const { t, theme, setTheme, lang, setLanguage } = usePreferences();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const [user] = useState(getCurrentUser);
  const tabs = TABS.filter(({ permission }) => !permission || user.permissions.includes(permission));
  const tab = tabFromHash(tabs, hash);
  const [settings, setSettings] = useState(loadSettings);
  const [saved, setSaved] = useState(false);

  const phone = useSoftphoneContext();
  const sipOnline = phone.status !== 'offline';

  useEffect(() => {
    const refresh = () => setSettings(loadSettings());
    window.addEventListener(PREFS_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(PREFS_UPDATED_EVENT, refresh);
  }, []);

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 2000);
    return () => clearTimeout(timer);
  }, [saved]);

  const toggle = (key) => {
    const next = { ...settings, [key]: !settings[key] };
    setSettings(next);
    saveSettings(next);
    setSaved(true);
  };

  const volumeTimer = useRef(null);
  useEffect(() => () => clearTimeout(volumeTimer.current), []);
  const changeVolume = (key, value) => {
    const next = { ...settings, [key]: value };
    setSettings(next);
    previewSettings(next);
    clearTimeout(volumeTimer.current);
    volumeTimer.current = setTimeout(() => {
      saveSettings(next);
      setSaved(true);
    }, 500);
  };

  const changeTheme = (next) => {
    setTheme(next);
    setSaved(true);
  };

  const changeLanguage = (next) => {
    setLanguage(next);
    setSaved(true);
  };

  return (
    <MainLayout>
      <div className="settings-page">
        <nav className="settings-nav" aria-label={t('settings.title')}>
          <h1 className="visually-hidden">{t('settings.title')}</h1>
          {tabs.map(({ id, icon: Icon, title }) => (
            <button
              key={id}
              type="button"
              className={`settings-nav-item ${id === tab.id ? 'active' : ''}`}
              aria-current={id === tab.id ? 'page' : undefined}
              onClick={() => navigate({ hash: id }, { replace: true })}
            >
              <Icon size={20} />
              {t(title)}
            </button>
          ))}
        </nav>

        <div className="settings-main">
          <header className="settings-hero">
            <h2 className="settings-hero-title">{t(tab.title)}</h2>
            {tab.desc && <p className="settings-hero-desc">{t(tab.desc)}</p>}
          </header>

          {tab.id === 'account' && (
            <>
              <Card title={t('settings.photos')}>
                <div className="settings-card-body">
                  <AvatarUploader extension={user.extension} name={user.name} />
                </div>
              </Card>

              <PersonalInfoCard Card={Card} InfoRow={InfoRow} onSaved={() => setSaved(true)} />

              <Card title={t('settings.basicInfo')}>
                <InfoRow label={t('settings.username')} value={user.username || '—'} />
                {user.sipExtension && <InfoRow label={t('settings.sipNumber')} value={user.sipExtension} />}
                <InfoRow label={t('settings.role')} value={getRoleName(user.role)} />
              </Card>

              <Card title={t('settings.password')} desc={t('settings.passwordDesc')}>
                <div className="settings-card-body">
                  <button type="button" className="settings-btn" onClick={() => navigate('/change-password')}>
                    {t('pwd.title')}
                  </button>
                </div>
              </Card>
            </>
          )}

          {tab.id === 'appearance' && (
            <Card>
              <ChoiceRow
                label={t('settings.theme')}
                desc={t('settings.themeDesc')}
                value={theme}
                onChange={changeTheme}
                options={[
                  { value: 'light', label: t('settings.light'), icon: Sun },
                  { value: 'dark', label: t('settings.dark'), icon: Moon },
                ]}
              />
              <ChoiceRow
                label={t('settings.language')}
                desc={t('settings.languageDesc')}
                value={lang}
                onChange={changeLanguage}
                options={[
                  { value: 'vi', label: 'Tiếng Việt' },
                  { value: 'en', label: 'English' },
                ]}
              />
            </Card>
          )}

          {tab.id === 'calls' && (
            <>
              <Card title={t('settings.volumeTitle')}>
                <VolumeRow
                  label={t('settings.callVolume')}
                  desc={t('settings.callVolumeDesc')}
                  value={settings.callVolume}
                  onChange={(value) => changeVolume('callVolume', value)}
                />
                <VolumeRow
                  label={t('settings.ringVolume')}
                  desc={t('settings.ringVolumeDesc')}
                  value={settings.ringVolume}
                  onChange={(value) => changeVolume('ringVolume', value)}
                />
              </Card>

              <Card title={t('settings.sipTitle')} desc={t('settings.sipDesc')}>
                <div className="settings-card-body">
                  <div className="settings-actions">
                    <span className={`settings-status ${sipOnline ? 'ok' : ''}`}>
                      <span className="settings-status-dot" />
                      {sipOnline
                        ? t('settings.sipRegistered')
                        : phone.standby
                          ? t('softphone.standby')
                          : softphoneErrorText(t, phone.error) || t('settings.sipNotConnected')}
                    </span>
                  </div>
                </div>
              </Card>
            </>
          )}

          {tab.id === 'notifications' && (
            <Card>
              <ToggleRow
                label={t('settings.sound')}
                desc={t('settings.soundDesc')}
                checked={settings.notificationSound}
                onChange={() => toggle('notificationSound')}
              />
              <ToggleRow
                label={t('settings.popup')}
                desc={t('settings.popupDesc')}
                checked={settings.notificationPopup}
                onChange={() => toggle('notificationPopup')}
              />
            </Card>
          )}

          {tab.id === 'system' && (
            <>
              <Card title={t('settings.siteLogo')} desc={t('settings.siteLogoDesc')}>
                <div className="settings-card-body">
                  <LogoUploader />
                </div>
              </Card>

              <Card title={t('settings.loginPage')} desc={t('settings.loginPageDesc')}>
                <div className="settings-card-body">
                  <LoginImageUploader slot="background" />
                  <LoginImageUploader slot="side" />
                </div>
                <LoginTextSettings onSaved={() => setSaved(true)} />
              </Card>

              <Card title={t('settings.footer')} desc={t('settings.footerDesc')}>
                <FooterSettings onSaved={() => setSaved(true)} />
              </Card>
            </>
          )}
        </div>

        {saved && (
          <div className="settings-snackbar" role="status">
            <Check size={16} /> {t('settings.saved')}
          </div>
        )}
      </div>
    </MainLayout>
  );
}

export default SettingsPage;
