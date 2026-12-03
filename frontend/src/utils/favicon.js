import { getSiteLogo, LOGO_KEY, PROFILE_PHOTO_EVENT } from '@/services/photoService';

const DEFAULT_ICON = '/favicon.svg';

function applyFavicon() {
  let link = document.querySelector('link[rel~="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  const href = getSiteLogo() || DEFAULT_ICON;
  if (link.getAttribute('href') === href) return;
  link.removeAttribute('type');
  link.setAttribute('href', href);
}

// Đặt favicon và đổi theo mỗi khi logo thay đổi
export function watchFavicon() {
  applyFavicon();
  const onStorage = (e) => {
    if (e.key === null || e.key === LOGO_KEY) applyFavicon();
  };
  window.addEventListener(PROFILE_PHOTO_EVENT, applyFavicon);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(PROFILE_PHOTO_EVENT, applyFavicon);
    window.removeEventListener('storage', onStorage);
  };
}
