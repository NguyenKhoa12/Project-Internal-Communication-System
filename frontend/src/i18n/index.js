import { MESSAGES } from './messages';

export const LANGUAGE_KEY = 'app_language';
export const LANGUAGES = ['vi', 'en'];

function readLanguage() {
  try {
    const saved = localStorage.getItem(LANGUAGE_KEY);
    return LANGUAGES.includes(saved) ? saved : 'vi';
  } catch {
    return 'vi';
  }
}

let currentLanguage = readLanguage();
document.documentElement.lang = currentLanguage;

export function getLanguage() {
  return currentLanguage;
}

export function setLanguage(lang) {
  if (!LANGUAGES.includes(lang)) return;
  currentLanguage = lang;
  document.documentElement.lang = lang;
  try {
    localStorage.setItem(LANGUAGE_KEY, lang);
  } catch {}
}

// Locale ngày giờ
export function getLocale() {
  return currentLanguage === 'en' ? 'en-GB' : 'vi-VN';
}

function interpolate(text, vars) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name) => (name in vars ? String(vars[name]) : match));
}

// Chọn dạng số ít / số nhiều
function resolve(key, vars) {
  if (MESSAGES[key]) return MESSAGES[key];
  if (vars && typeof vars.count === 'number') {
    return MESSAGES[`${key}.${vars.count === 1 ? 'one' : 'other'}`] || MESSAGES[`${key}.other`] || null;
  }
  return null;
}

// Dịch theo khóa
export function t(key, vars) {
  const entry = resolve(key, vars);
  const text = entry ? (entry[currentLanguage] ?? entry.vi) : key;
  return interpolate(text, vars);
}

// Dịch kèm số đếm
export function tp(key, count, vars) {
  return t(key, { count, ...vars });
}

// Dịch kèm giá trị dự phòng
export function tOr(key, fallback, vars) {
  return resolve(key, vars) ? t(key, vars) : fallback;
}
