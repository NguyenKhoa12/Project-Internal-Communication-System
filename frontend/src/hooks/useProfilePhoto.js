import { useSyncExternalStore } from 'react';
import {
  getLoginImage,
  getProfilePhoto,
  getSiteLogo,
  LOGIN_IMAGES_KEY,
  LOGO_KEY,
  PHOTOS_KEY,
  PROFILE_PHOTO_EVENT,
} from '@/services/photoService';
import { STAFF_CACHE_KEY, STAFF_UPDATED_EVENT } from '@/services/staffService';

// Ảnh đại diện / logo / ảnh trang đăng nhập
function subscribe(callback) {
  const onStorage = (e) => {
    if ([PHOTOS_KEY, LOGO_KEY, LOGIN_IMAGES_KEY, STAFF_CACHE_KEY].includes(e.key)) callback();
  };
  window.addEventListener(PROFILE_PHOTO_EVENT, callback);
  window.addEventListener(STAFF_UPDATED_EVENT, callback);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(PROFILE_PHOTO_EVENT, callback);
    window.removeEventListener(STAFF_UPDATED_EVENT, callback);
    window.removeEventListener('storage', onStorage);
  };
}

export function useProfilePhoto(extension) {
  return useSyncExternalStore(subscribe, () => getProfilePhoto(extension));
}

export function useSiteLogo() {
  return useSyncExternalStore(subscribe, getSiteLogo);
}

// Ảnh trang đăng nhập
export function useLoginImage(slot) {
  return useSyncExternalStore(subscribe, () => getLoginImage(slot));
}
