import { api } from '@/api/client';
import { onRealtime } from '@/api/realtime';
import { createStore, notifyChange, onResetStores } from '@/utils/storage';

export { NOTI_CATEGORIES } from '@/data/notifications';
export const NOTI_UPDATED_EVENT = 'notifications-updated';
export const NOTI_IMAGE_EVENT = 'notification-image-loaded';

const store = createStore(NOTI_UPDATED_EVENT, []);

let images = {};
const loadingImages = new Set();
onResetStores(() => {
  images = {};
});

export const MAX_POST_PHOTOS = 10;
export const PHOTO_LAYOUTS = ['grid', 'featured', 'banner', 'carousel'];

// Khóa bộ nhớ đệm của ảnh
const photoKey = (id, position) => `${id}:${position}`;

function cacheImage(key, dataUrl) {
  images = { ...images, [key]: dataUrl };
  notifyChange(NOTI_IMAGE_EVENT);
}

export function getNotificationPhoto(id, position) {
  return images[photoKey(id, position)] || null;
}

// Toàn bộ ảnh đã tải
export function getPhotoCache() {
  return images;
}

export function photoFromCache(cache, id, position) {
  return cache[photoKey(id, position)] || null;
}

// Tải một ảnh trong bài
export function loadNotificationPhoto(id, position, legacy = false) {
  const key = photoKey(id, position);
  if (images[key] || loadingImages.has(key)) return;
  loadingImages.add(key);
  api(legacy ? `/notifications/${id}/image` : `/notifications/${id}/photos/${position}`)
    .then(({ data }) => cacheImage(key, data))
    .catch(() => {})
    .finally(() => loadingImages.delete(key));
}

// Ảnh của bài theo thứ tự
export function postPhotos(n) {
  if (Array.isArray(n?.photos)) return n.photos;
  return n?.hasImage ? [{ position: 0, caption: '', legacy: true }] : [];
}

// Ảnh đưa lên trang chủ
export function postCoverPhoto(n) {
  const photos = postPhotos(n);
  return photos.find((p) => p.position === n?.coverPhoto) || photos[0] || null;
}

export function loadNotifications() {
  return store.get();
}

// Đã tải danh sách thông báo từ server lần đầu chưa
export function isNotificationsLoaded() {
  return store.isLoaded();
}

export async function refreshNotifications() {
  const { data } = await api('/notifications');
  store.sync(data);
}

// Thông báo đã gửi
export async function fetchSentNotifications() {
  const { data } = await api('/notifications/sent');
  return data;
}

// Gửi thông báo
export async function addNotification({
  title,
  message,
  senderName,
  category = 'general',
  pinned = false,
  targetType,
  targetValue,
  photos = [],
  photoLayout = 'grid',
  coverPhoto = 0,
}) {
  const { data } = await api('/notifications', {
    method: 'POST',
    body: {
      title,
      message,
      senderName,
      category,
      pinned,
      targetType,
      targetValue,
      ...(photos.length && {
        photos: photos.map(({ image, caption }) => ({ image, caption })),
        photoLayout,
        coverPhoto,
      }),
    },
  });
  postPhotos(data).forEach((p) => {
    if (photos[p.position]) cacheImage(photoKey(data.id, p.position), photos[p.position].image);
  });
  store.set([data, ...store.get()]);
  return data;
}

// Cập nhật thông báo
export async function updateNotification(id, { pinned }) {
  const { data } = await api(`/notifications/${id}`, { method: 'PATCH', body: { pinned } });
  store.set(store.get().map((n) => (n.id === id ? data : n)));
}

export async function deleteNotification(id) {
  await api(`/notifications/${id}`, { method: 'DELETE' });
  store.set(store.get().filter((n) => n.id !== id));
}

// Thích / bỏ thích
export async function setNotificationLiked(id, liked) {
  const before = store.get().find((n) => n.id === id);
  if (!before || Boolean(before.liked) === liked) return;
  const patch = (fields) => store.set(store.get().map((n) => (n.id === id ? { ...n, ...fields } : n)));
  patch({ liked, likes: Math.max(0, (before.likes || 0) + (liked ? 1 : -1)) });
  try {
    const { data } = await api(`/notifications/${id}/like`, { method: 'PUT', body: { liked } });
    patch({ liked: data.liked, likes: data.likes });
  } catch (err) {
    patch({ liked: Boolean(before.liked), likes: before.likes || 0 });
    throw err;
  }
}

onRealtime('notifications:like', ({ id, likes }) => {
  const current = store.get().find((n) => n.id === id);
  if (!current) {
    notifyChange(NOTI_UPDATED_EVENT);
    return;
  }
  if (current.likes === likes) return;
  store.set(store.get().map((n) => (n.id === id ? { ...n, likes } : n)));
});

// Đánh dấu đã đọc
function markRead(ids, extension) {
  if (!ids.length) return;
  const idSet = new Set(ids);
  store.set(store.get().map((n) => (idSet.has(n.id) ? { ...n, readBy: [...n.readBy, extension] } : n)));
  api('/notifications/read', { method: 'POST', body: { ids } }).catch(() => {});
}

export function markAsRead(id, extension) {
  if (!extension) return;
  const target = store.get().find((n) => n.id === id);
  if (!target || target.readBy.includes(extension)) return;
  markRead([id], extension);
}

// Đánh dấu tất cả đã đọc
export function markAllAsRead(user) {
  if (!user || !user.extension) return;
  const ids = getNotificationsForUser(user)
    .filter((n) => !n.readBy.includes(user.extension))
    .map((n) => n.id);
  markRead(ids, user.extension);
}

// Thông báo có gửi tới người dùng không
export function notificationMatchesUser(noti, user) {
  if (!user) return false;
  if (user.isAdmin) return true;
  switch (noti.targetType) {
    case 'all':
      return true;
    case 'department':
      return !!user.department && user.department === noti.targetValue;
    case 'staff':
      return !!user.staffId && user.staffId === noti.targetValue;
    case 'group':
      return !!user.staffId && Array.isArray(noti.targetValue) && noti.targetValue.includes(user.staffId);
    default:
      return false;
  }
}

// Thông báo của người dùng
export function getNotificationsForUser(user) {
  return loadNotifications()
    .filter((n) => notificationMatchesUser(n, user))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}
