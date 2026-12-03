import { useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { t } from '@/i18n';
import SocialIcon from '@/components/common/SocialIcon';
import { SOCIAL_TYPES } from '@/utils/social';
import { getSiteFooter, loadSiteFooter, saveSiteFooter } from '@/services/siteService';

const MAX_CAMPUSES = 6;
const MAX_SOCIALS = 8;

function TextField({ label, value, onChange, ...input }) {
  return (
    <label className="settings-field">
      <span className="settings-field-label">{label}</span>
      <input
        autoComplete="off"
        className="settings-input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        {...input}
      />
    </label>
  );
}

// Thông tin ở chân trang
function FooterSettings({ onSaved }) {
  const [form, setForm] = useState(getSiteFooter);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const touched = useRef(false);

  useEffect(() => {
    loadSiteFooter()
      .then(() => {
        if (!touched.current) setForm(getSiteFooter());
      })
      .catch(() => {});
  }, []);

  const change = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
    touched.current = true;
  };

  const changeCampus = (index, key, value) => {
    change(
      'campuses',
      form.campuses.map((c, i) => (i === index ? { ...c, [key]: value } : c))
    );
  };

  const addCampus = () => {
    change('campuses', [...form.campuses, { name: `${t('footer.campus')} ${form.campuses.length + 1}`, address: '' }]);
  };

  const removeCampus = (index) => {
    change(
      'campuses',
      form.campuses.filter((_, i) => i !== index)
    );
  };

  const socials = form.socials || [];

  const changeSocial = (index, key, value) => {
    change(
      'socials',
      socials.map((x, i) => (i === index ? { ...x, [key]: value } : x))
    );
  };

  // Gợi ý mạng chưa có trong danh sách
  const addSocial = () => {
    const unused = SOCIAL_TYPES.find((x) => x.id !== 'other' && !socials.some((s) => s.type === x.id));
    change('socials', [...socials, { type: unused?.id || 'other', label: '', url: '' }]);
  };

  const removeSocial = (index) => {
    change(
      'socials',
      socials.filter((_, i) => i !== index)
    );
  };

  const save = async () => {
    setSaving(true);
    try {
      setForm(await saveSiteFooter(form));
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
    <div className="settings-card-body">
      <div className="settings-fields">
        <TextField
          label={t('settings.footer.schoolName')}
          value={form.schoolName}
          maxLength={150}
          onChange={(v) => change('schoolName', v)}
        />
        <TextField
          label={t('settings.footer.unit')}
          value={form.unit}
          maxLength={150}
          onChange={(v) => change('unit', v)}
        />
      </div>

      <div className="settings-footer-campuses">
        <span className="settings-field-label">{t('footer.campuses')}</span>
        {form.campuses.map((c, i) => (
          <div key={i} className="settings-footer-campus">
            <input
              autoComplete="off"
              className="settings-input"
              value={c.name}
              maxLength={60}
              placeholder={t('settings.footer.campusName')}
              aria-label={t('settings.footer.campusName')}
              onChange={(e) => changeCampus(i, 'name', e.target.value)}
            />
            <input
              autoComplete="off"
              className="settings-input"
              value={c.address}
              maxLength={250}
              placeholder={t('settings.footer.campusAddress')}
              aria-label={t('settings.footer.campusAddress')}
              onChange={(e) => changeCampus(i, 'address', e.target.value)}
            />
            <button
              type="button"
              className="settings-footer-remove"
              onClick={() => removeCampus(i)}
              title={t('common.delete')}
              aria-label={t('common.delete')}
            >
              <Trash2 size={18} />
            </button>
          </div>
        ))}
        {form.campuses.length < MAX_CAMPUSES && (
          <button type="button" className="settings-footer-add" onClick={addCampus}>
            <Plus size={16} /> {t('settings.footer.addCampus')}
          </button>
        )}
      </div>

      <div className="settings-footer-campuses">
        <span className="settings-field-label">{t('footer.socials')}</span>
        {socials.map((x, i) => (
          <div key={i} className="settings-footer-campus settings-footer-social">
            <span className="settings-footer-social-type">
              <SocialIcon type={x.type} size={18} />
              <select
                className="settings-input"
                value={x.type}
                aria-label={t('settings.footer.socialType')}
                onChange={(e) => changeSocial(i, 'type', e.target.value)}
              >
                {SOCIAL_TYPES.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.label || t('settings.footer.socialOther')}
                  </option>
                ))}
              </select>
            </span>
            <input
              autoComplete="off"
              className="settings-input"
              value={x.url}
              maxLength={300}
              placeholder={`${t('settings.footer.socialUrl')} (https://…)`}
              aria-label={t('settings.footer.socialUrl')}
              onChange={(e) => changeSocial(i, 'url', e.target.value)}
            />
            <input
              autoComplete="off"
              className="settings-input"
              value={x.label}
              maxLength={60}
              placeholder={t('settings.footer.socialLabel')}
              aria-label={t('settings.footer.socialLabel')}
              onChange={(e) => changeSocial(i, 'label', e.target.value)}
            />
            <button
              type="button"
              className="settings-footer-remove"
              onClick={() => removeSocial(i)}
              title={t('common.delete')}
              aria-label={t('common.delete')}
            >
              <Trash2 size={18} />
            </button>
          </div>
        ))}
        {socials.length < MAX_SOCIALS && (
          <button type="button" className="settings-footer-add" onClick={addSocial}>
            <Plus size={16} /> {t('settings.footer.addSocial')}
          </button>
        )}
      </div>

      <div className="settings-fields">
        <TextField
          label={t('settings.footer.phone')}
          type="tel"
          value={form.phone}
          maxLength={60}
          onChange={(v) => change('phone', v)}
        />
        <TextField
          label={t('settings.footer.email')}
          type="email"
          value={form.email}
          maxLength={120}
          onChange={(v) => change('email', v)}
        />
        <TextField
          label={t('settings.footer.website')}
          value={form.website}
          maxLength={200}
          placeholder="https://"
          onChange={(v) => change('website', v)}
        />
      </div>

      <div className="settings-actions">
        <button type="button" className="settings-btn" onClick={save} disabled={!dirty || saving}>
          {t('common.save')}
        </button>
        {error && <span className="settings-sip-error">{t('common.saveFailed')}</span>}
      </div>
    </div>
  );
}

export default FooterSettings;
