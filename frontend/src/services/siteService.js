import { api } from '@/api/client';
import { notifyChange, readJSON } from '@/utils/storage';

export const SITE_FOOTER_EVENT = 'site-footer-updated';
const FOOTER_KEY = 'site_footer';
const STATS_KEY = 'site_stats';

export const EMPTY_FOOTER = { schoolName: '', unit: '', campuses: [], socials: [], phone: '', email: '', website: '' };
const LOGIN_TEXT_KEY = 'site_login_text';
export const EMPTY_LOGIN_TEXT = { headline: '', features: [] };
export const LOGIN_TEXT_MAX_LINES = 5;

// Lưu bản cuối trên máy
function cache(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
  notifyChange(SITE_FOOTER_EVENT);
}

let footerCache = null;
let statsCache = null;
let loginTextCache = null;

export function getSiteLoginText() {
  if (!loginTextCache) loginTextCache = { ...EMPTY_LOGIN_TEXT, ...readJSON(LOGIN_TEXT_KEY, {}) };
  return loginTextCache;
}

export async function loadSiteLoginText() {
  const { data } = await api('/site/login-text');
  loginTextCache = { ...EMPTY_LOGIN_TEXT, ...data };
  cache(LOGIN_TEXT_KEY, loginTextCache);
}

export async function saveSiteLoginText(loginText) {
  const { data } = await api('/site/login-text', { method: 'PUT', body: loginText });
  loginTextCache = { ...EMPTY_LOGIN_TEXT, ...data };
  cache(LOGIN_TEXT_KEY, loginTextCache);
  return loginTextCache;
}

export function getSiteFooter() {
  if (!footerCache) footerCache = { ...EMPTY_FOOTER, ...readJSON(FOOTER_KEY, {}) };
  return footerCache;
}

export function getSiteStats() {
  if (statsCache === null) statsCache = readJSON(STATS_KEY, null);
  return statsCache;
}

export async function loadSiteFooter() {
  const { data } = await api('/site/footer');
  footerCache = { ...EMPTY_FOOTER, ...data };
  cache(FOOTER_KEY, footerCache);
}

export async function saveSiteFooter(footer) {
  const { data } = await api('/site/footer', { method: 'PUT', body: footer });
  footerCache = { ...EMPTY_FOOTER, ...data };
  cache(FOOTER_KEY, footerCache);
  return footerCache;
}

let visited = false;
export async function refreshSiteStats() {
  const first = !visited;
  const { data } = await api(first ? '/site/visits' : '/site/stats', first ? { method: 'POST' } : undefined);
  visited = true;
  statsCache = data;
  cache(STATS_KEY, data);
}
