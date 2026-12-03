import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { MESSAGES } from '@/i18n/messages';
import { usePreferences } from '@/context/preferences';
import { hasMenuPermission, MENU_ITEMS } from './menuItems';
import './SearchBox.css';

const MAX_RESULTS = 8;

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);
const SHORTCUT_LABEL = IS_MAC ? '⌘K' : 'Ctrl K';

const SETTINGS_SECTIONS = [
  { id: 'appearance' },
  { id: 'calls' },
  { id: 'notifications' },
  { id: 'system', permission: 'system.settings' },
];

// Bỏ dấu và viết thường
function normalize(text) {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
}

// Chữ của một khóa i18n ở cả hai ngôn ngữ
function bothLanguages(key) {
  const entry = MESSAGES[key];
  return entry ? [entry.vi, entry.en] : [];
}

const settingsIcon = MENU_ITEMS.find((item) => item.key === 'settings').icon;

const FEATURES = [
  ...MENU_ITEMS.map((item) => ({ ...item, label: `nav.${item.key}`, desc: `search.desc.${item.key}` })),
  ...SETTINGS_SECTIONS.map(({ id, permission }) => ({
    key: `settings-${id}`,
    path: `/settings#${id}`,
    icon: settingsIcon,
    permission,
    label: `settings.${id}`,
    desc: `settings.${id}Desc`,
  })),
].map((feature) => ({
  ...feature,
  names: bothLanguages(feature.label).map(normalize),
  main: normalize([feature.label, `search.keywords.${feature.key}`].flatMap(bothLanguages).join(' ')),
  text: normalize([feature.label, `search.keywords.${feature.key}`, feature.desc].flatMap(bothLanguages).join(' ')),
}));

// Lọc chức năng theo từ khóa
function findFeatures(query, user) {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const phrase = words.join(' ');
  const rank = (feature) => {
    if (feature.names.some((name) => name.startsWith(phrase))) return 0;
    if (words.every((word) => feature.names.some((name) => name.includes(word)))) return 1;
    return words.every((word) => feature.main.includes(word)) ? 2 : 3;
  };
  return FEATURES.filter((feature) => hasMenuPermission(feature, user.permissions))
    .filter((feature) => words.every((word) => feature.text.includes(word)))
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, MAX_RESULTS);
}

// Ô tìm chức năng trên thanh trên cùng
function SearchBox({ user }) {
  const navigate = useNavigate();
  const { t } = usePreferences();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);

  const results = useMemo(() => findFeatures(query, user), [query, user]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
      const input = inputRef.current;
      if (!input || input.offsetParent === null) return;
      e.preventDefault();
      input.focus();
      input.select();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  const showList = open && query.trim() !== '';

  const openFeature = (feature) => {
    navigate(feature.path);
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
  };

  const handleKeyDown = (e) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
      return;
    }
    if (!showList || !results.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i + step + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      openFeature(results[active] || results[0]);
    }
  };

  return (
    <div className="search-wrap">
      <label className="search-box">
        <Search size={17} />
        <input
          autoComplete="off"
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls="search-results"
          aria-autocomplete="list"
          aria-activedescendant={showList && results[active] ? `search-result-${results[active].key}` : undefined}
          placeholder={t('search.placeholder')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={handleKeyDown}
        />
        <kbd className="search-kbd" aria-hidden="true">
          {SHORTCUT_LABEL}
        </kbd>
      </label>

      {showList && (
        <div id="search-results" className="search-results" role="listbox" onMouseDown={(e) => e.preventDefault()}>
          {results.length === 0 && <p className="search-empty">{t('search.empty')}</p>}
          {results.map((feature, i) => (
            <button
              key={feature.key}
              id={`search-result-${feature.key}`}
              type="button"
              role="option"
              aria-selected={i === active}
              tabIndex={-1}
              className={`search-result ${i === active ? 'active' : ''}`}
              onMouseEnter={() => setActive(i)}
              onClick={() => openFeature(feature)}
            >
              <span className="search-result-icon">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
                  {feature.icon}
                </svg>
              </span>
              <span className="search-result-text">
                <span className="search-result-label">{t(feature.label)}</span>
                <span className="search-result-desc">{t(feature.desc)}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default SearchBox;
