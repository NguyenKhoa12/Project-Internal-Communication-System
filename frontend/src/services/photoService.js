import { api, apiUrl } from '@/api/client';
import { notifyChange, readJSON } from '@/utils/storage';
import { getChatId, loadStaff } from './staffService';

export const PHOTOS_KEY = 'profile_photos';
const PHOTO_VERSIONS_KEY = 'profile_photo_versions';
const PHOTO_FETCH_CONCURRENCY = 4;
export const LOGO_KEY = 'app_logo';
export const LOGIN_IMAGES_KEY = 'login_images';
export const PROFILE_PHOTO_EVENT = 'profile-photo-updated';

let photoCache = null;
let loginImageCache = null;

// Đọc ảnh đại diện
function readPhotos() {
  if (photoCache) return photoCache;
  try {
    const parsed = JSON.parse(localStorage.getItem(PHOTOS_KEY) || '{}');
    photoCache = parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    photoCache = {};
  }
  return photoCache;
}

function cachePhotos(next) {
  photoCache = next;
  try {
    localStorage.setItem(PHOTOS_KEY, JSON.stringify(next));
  } catch {}
  notifyChange(PROFILE_PHOTO_EVENT);
}

window.addEventListener('storage', (e) => {
  if (e.key === PHOTOS_KEY) photoCache = null;
  if (e.key === LOGIN_IMAGES_KEY) loginImageCache = null;
});

// Ảnh đại diện theo mã định danh
export function getProfilePhoto(key) {
  if (!key) return null;
  const photos = readPhotos();
  const person = loadStaff().find((p) => getChatId(p) === key || p.extension === key);
  if (!person) return photos[key] || null;
  const account = person.uid || person.username;
  return (account ? photos[account] : photos[person.extension]) || null;
}

function readVersions() {
  const versions = readJSON(PHOTO_VERSIONS_KEY, {});
  return versions && typeof versions === 'object' ? versions : {};
}

function saveVersions(versions) {
  try {
    localStorage.setItem(PHOTO_VERSIONS_KEY, JSON.stringify(versions));
  } catch {}
}

// Tải ảnh đại diện
export async function loadProfilePhotos() {
  const { data: index } = await api('/photos');
  const versions = readVersions();
  const photos = { ...readPhotos() };
  const stale = Object.keys(index || {}).filter((ext) => !photos[ext] || versions[ext] !== index[ext]);
  const queue = [...stale];
  const worker = async () => {
    while (queue.length) {
      const ext = queue.shift();
      try {
        const { data, version } = await api(`/photos/${encodeURIComponent(ext)}`);
        photos[ext] = data;
        versions[ext] = version;
      } catch {}
    }
  };
  await Promise.all(Array.from({ length: Math.min(PHOTO_FETCH_CONCURRENCY, queue.length) }, worker));
  Object.keys(photos).forEach((ext) => {
    if (!(ext in (index || {}))) {
      delete photos[ext];
      delete versions[ext];
    }
  });
  saveVersions(versions);
  cachePhotos(photos);
}

export async function setProfilePhoto(extension, dataUrl) {
  const { version } = await api(`/photos/${encodeURIComponent(extension)}`, { method: 'PUT', body: { dataUrl } });
  saveVersions({ ...readVersions(), [extension]: version });
  cachePhotos({ ...readPhotos(), [extension]: dataUrl });
}

export async function removeProfilePhoto(extension) {
  await api(`/photos/${encodeURIComponent(extension)}`, { method: 'DELETE' });
  const next = { ...readPhotos() };
  delete next[extension];
  const versions = readVersions();
  delete versions[extension];
  saveVersions(versions);
  cachePhotos(next);
}

export function getSiteLogo() {
  try {
    return localStorage.getItem(LOGO_KEY);
  } catch {
    return null;
  }
}

function cacheLogo(dataUrl) {
  try {
    if (dataUrl) localStorage.setItem(LOGO_KEY, dataUrl);
    else localStorage.removeItem(LOGO_KEY);
  } catch {}
  notifyChange(PROFILE_PHOTO_EVENT);
}

// Tải logo
export async function loadSiteLogo() {
  const { data } = await api('/site/logo');
  cacheLogo(data);
}

// Đổi logo
export async function setSiteLogo(dataUrl) {
  await api('/site/logo', { method: 'PUT', body: { dataUrl } });
  cacheLogo(dataUrl);
}

export async function removeSiteLogo() {
  await api('/site/logo', { method: 'DELETE' });
  cacheLogo(null);
}

// Ảnh trang đăng nhập
function readLoginImages() {
  if (loginImageCache) return loginImageCache;
  const saved = readJSON(LOGIN_IMAGES_KEY, {});
  loginImageCache = saved && typeof saved === 'object' ? saved : {};
  return loginImageCache;
}

function cacheLoginImages(next) {
  loginImageCache = next;
  try {
    localStorage.setItem(LOGIN_IMAGES_KEY, JSON.stringify(next));
  } catch {}
  notifyChange(PROFILE_PHOTO_EVENT);
}

// Ảnh trang đăng nhập
export function getLoginImage(slot) {
  const version = readLoginImages()[slot];
  if (typeof version !== 'string' || !version) return null;
  return apiUrl(`/site/login/${slot}/image?v=${encodeURIComponent(version)}`);
}

export async function loadLoginImages() {
  const { data } = await api('/site/login');
  cacheLoginImages(data || {});
}

export async function setLoginImage(slot, dataUrl) {
  const { version } = await api(`/site/login/${slot}`, { method: 'PUT', body: { dataUrl } });
  cacheLoginImages({ ...readLoginImages(), [slot]: version });
}

export async function removeLoginImage(slot) {
  await api(`/site/login/${slot}`, { method: 'DELETE' });
  cacheLoginImages({ ...readLoginImages(), [slot]: null });
}
