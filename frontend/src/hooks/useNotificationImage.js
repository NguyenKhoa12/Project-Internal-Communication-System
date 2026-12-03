import { useEffect, useSyncExternalStore } from 'react';
import {
  getNotificationPhoto,
  getPhotoCache,
  loadNotificationPhoto,
  NOTI_IMAGE_EVENT,
  photoFromCache,
  postCoverPhoto,
  postPhotos,
} from '@/services/notificationService';

function subscribe(callback) {
  window.addEventListener(NOTI_IMAGE_EVENT, callback);
  return () => window.removeEventListener(NOTI_IMAGE_EVENT, callback);
}

// Ảnh đưa lên trang chủ của bài
export function useNotificationImage(notification) {
  const cover = postCoverPhoto(notification);
  const id = cover ? notification.id : null;
  const position = cover?.position ?? 0;
  const legacy = Boolean(cover?.legacy);
  useEffect(() => {
    if (id !== null) loadNotificationPhoto(id, position, legacy);
  }, [id, position, legacy]);
  return useSyncExternalStore(subscribe, () => (id === null ? null : getNotificationPhoto(id, position)));
}

// Tất cả ảnh của bài, theo thứ tự
export function useNotificationPhotos(notification) {
  const photos = postPhotos(notification);
  const id = notification?.id ?? null;
  const signature = photos.map((p) => `${p.position}${p.legacy ? 'L' : ''}`).join(',');
  useEffect(() => {
    if (id === null || !signature) return;
    signature.split(',').forEach((part) => loadNotificationPhoto(id, Number.parseInt(part, 10), part.endsWith('L')));
  }, [id, signature]);
  const cache = useSyncExternalStore(subscribe, getPhotoCache);
  return photos.map((p) => ({ ...p, src: id === null ? null : photoFromCache(cache, id, p.position) }));
}
