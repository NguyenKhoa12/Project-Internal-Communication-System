import { useCallback, useEffect, useMemo, useState } from 'react';
import { PreferencesContext } from './preferences';
import { getLanguage, LANGUAGE_KEY, setLanguage, t } from '@/i18n';
import { applyTheme, getTheme, THEME_KEY } from '@/utils/theme';
import { getToken } from '@/api/client';
import { getPref, PREFS_UPDATED_EVENT, setPref } from '@/services/prefsService';

// Lưu theo tài khoản
function saveToAccount(key, value) {
  if (getToken()) setPref(key, value).catch(() => {});
}

function PreferencesProvider({ children }) {
  const [lang, setLangState] = useState(getLanguage);
  const [theme, setThemeState] = useState(getTheme);

  const changeLanguage = useCallback((next) => {
    setLanguage(next);
    setLangState(getLanguage());
    saveToAccount('language', next);
  }, []);

  const changeTheme = useCallback((next) => {
    applyTheme(next);
    setThemeState(next);
    saveToAccount('theme', next);
  }, []);

  useEffect(() => {
    const onPrefs = () => {
      const savedTheme = getPref('theme', null);
      const savedLang = getPref('language', null);
      if (savedTheme === 'light' || savedTheme === 'dark') {
        applyTheme(savedTheme);
        setThemeState(savedTheme);
      }
      if (savedLang) {
        setLanguage(savedLang);
        setLangState(getLanguage());
      }
    };
    window.addEventListener(PREFS_UPDATED_EVENT, onPrefs);
    return () => window.removeEventListener(PREFS_UPDATED_EVENT, onPrefs);
  }, []);

  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === LANGUAGE_KEY && e.newValue) {
        setLanguage(e.newValue);
        setLangState(getLanguage());
      }
      if (e.key === THEME_KEY) {
        const next = e.newValue === 'dark' ? 'dark' : 'light';
        document.documentElement.dataset.theme = next;
        setThemeState(next);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    document.title = t('app.title');
  }, [lang]);

  const value = useMemo(
    () => ({
      lang,
      setLanguage: changeLanguage,
      theme,
      setTheme: changeTheme,
      toggleTheme: () => changeTheme(theme === 'dark' ? 'light' : 'dark'),
      t,
    }),
    [lang, theme, changeLanguage, changeTheme]
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export default PreferencesProvider;
