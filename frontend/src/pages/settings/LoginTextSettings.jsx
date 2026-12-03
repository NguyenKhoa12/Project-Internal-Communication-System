import { useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { t } from '@/i18n';
import { getSiteLoginText, loadSiteLoginText, LOGIN_TEXT_MAX_LINES, saveSiteLoginText } from '@/services/siteService';

// Dữ liệu ban đầu của form
function toForm(saved) {
  return {
    headline: saved.headline || t('login.headline'),
    features: saved.features.length ? [...saved.features] : [''],
  };
}

// Khẩu hiệu ở cột ảnh trang đăng nhập
function LoginTextSettings({ onSaved }) {
  const [form, setForm] = useState(() => toForm(getSiteLoginText()));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const touched = useRef(false);

  useEffect(() => {
    loadSiteLoginText()
      .then(() => {
        if (!touched.current) setForm(toForm(getSiteLoginText()));
      })
      .catch(() => {});
  }, []);

  const update = (next) => {
    setForm(next);
    setDirty(true);
    touched.current = true;
  };

  const changeLine = (index, value) => {
    update({ ...form, features: form.features.map((line, i) => (i === index ? value : line)) });
  };

  const addLine = () => update({ ...form, features: [...form.features, ''] });

  const removeLine = (index) => update({ ...form, features: form.features.filter((_, i) => i !== index) });

  // Về khẩu hiệu mặc định, bỏ hết dòng giới thiệu
  const useDefaults = () => update({ headline: t('login.headline'), features: [''] });

  const isDefault = form.headline.trim() === t('login.headline') && form.features.every((line) => !line.trim());

  const save = async () => {
    setSaving(true);
    try {
      const headline = form.headline.trim() === t('login.headline') ? '' : form.headline;
      const saved = await saveSiteLoginText({ headline, features: form.features });
      setForm(toForm(saved));
      setDirty(false);
      setError(false);
      onSaved();
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="settings-card-body settings-login-text">
      <div className="settings-fields">
        <label className="settings-field">
          <span className="settings-field-label">{t('settings.loginText.headline')}</span>
          <input
            autoComplete="off"
            className="settings-input"
            value={form.headline}
            maxLength={120}
            onChange={(e) => update({ ...form, headline: e.target.value })}
          />
        </label>
      </div>

      <div className="settings-footer-campuses">
        <span className="settings-field-label">{t('settings.loginText.lines')}</span>
        {form.features.map((line, i) => (
          <div key={i} className="settings-footer-campus settings-login-line">
            <input
              autoComplete="off"
              className="settings-input"
              value={line}
              maxLength={120}
              aria-label={t('settings.loginText.line', { n: i + 1 })}
              onChange={(e) => changeLine(i, e.target.value)}
            />
            <button
              type="button"
              className="settings-footer-remove"
              onClick={() => removeLine(i)}
              title={t('common.delete')}
              aria-label={t('common.delete')}
            >
              <Trash2 size={18} />
            </button>
          </div>
        ))}
        {form.features.length < LOGIN_TEXT_MAX_LINES && (
          <button type="button" className="settings-footer-add" onClick={addLine}>
            <Plus size={16} /> {t('settings.loginText.addLine')}
          </button>
        )}
      </div>

      <p className="settings-login-hint">{t('settings.loginText.hint')}</p>

      <div className="settings-actions">
        <button type="button" className="settings-btn" onClick={save} disabled={!dirty || saving}>
          {t('common.save')}
        </button>
        {!isDefault && (
          <button type="button" className="settings-btn secondary" onClick={useDefaults} disabled={saving}>
            {t('settings.loginText.reset')}
          </button>
        )}
        {error && <span className="settings-sip-error">{t('common.saveFailed')}</span>}
      </div>
    </div>
  );
}

export default LoginTextSettings;
