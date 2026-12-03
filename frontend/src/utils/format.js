import { getLocale, t, tp } from '@/i18n';

// Tên gọi
export function firstName(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/);
  return parts[parts.length - 1] || '';
}

export function isSameDay(a, b) {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

export function formatClock(value) {
  return new Date(value).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' });
}

export function formatDate(value) {
  return new Date(value).toLocaleDateString(getLocale(), { day: '2-digit', month: '2-digit', year: 'numeric' });
}

// Ngày đăng của thông báo trên bảng tin
export function formatPostedAt(value) {
  return `${formatClock(value)} · ${formatDate(value)}`;
}

export function formatDateTime(value) {
  return `${formatClock(value)} ${formatDate(value)}`;
}

// Ngày đầy đủ
export function formatLongDate(value, timeZone) {
  return new Date(value).toLocaleDateString(getLocale(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone,
  });
}

// Ngày kèm thứ, không ghi năm nếu là năm nay
export function formatDayTitle(value) {
  const d = new Date(value);
  return d.toLocaleDateString(getLocale(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }),
  });
}

export const VN_TIME_ZONE = 'Asia/Ho_Chi_Minh';

// Giờ:phút:giây kiểu 24 giờ theo một múi giờ
export function formatClockSeconds(value, timeZone = VN_TIME_ZONE) {
  return new Date(value).toLocaleTimeString(getLocale(), {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZone,
  });
}

export function weekdayName(value) {
  return t(`weekday.${new Date(value).getDay()}`);
}

export function weekdayShort(value) {
  return t(`weekdayShort.${new Date(value).getDay()}`);
}

// Ngày giờ và địa điểm của một phân công
export function formatAssignmentTime(a) {
  const day = `${a.date}T00:00:00`;
  const place = a.location ? ` · ${a.location}` : '';
  return `${weekdayName(day)} ${formatDate(day)} · ${a.startTime} – ${a.endTime}${place}`;
}

// Tháng rút gọn
export function monthShort(value) {
  return t(`monthShort.${new Date(value).getMonth()}`);
}

// Thời gian tương đối
export function timeAgo(value) {
  const min = Math.floor((Date.now() - new Date(value).getTime()) / 60000);
  if (min < 1) return t('time.justNow');
  if (min < 60) return tp('time.minutesAgo', min);
  const hour = Math.floor(min / 60);
  if (hour < 24) return tp('time.hoursAgo', hour);
  const day = Math.floor(hour / 24);
  if (day < 7) return tp('time.daysAgo', day);
  return formatDate(value);
}

// Thời gian rút gọn
export function shortAgo(value) {
  const min = Math.floor((Date.now() - new Date(value).getTime()) / 60000);
  if (min < 1) return t('time.now');
  if (min < 60) return t('time.minutesShort', { count: min });
  const hour = Math.floor(min / 60);
  if (hour < 24) return t('time.hoursShort', { count: hour });
  const day = Math.floor(hour / 24);
  if (day < 7) return t('time.daysShort', { count: day });
  return t('time.weeksShort', { count: Math.floor(day / 7) });
}

// Mốc thời gian tin nhắn
export function formatSeparator(value) {
  const now = new Date();
  const d = new Date(value);
  if (isSameDay(d, now)) return formatClock(value);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (isSameDay(d, yesterday)) return t('time.yesterdayAt', { time: formatClock(value) });
  const diffDays = (now - d) / 86400000;
  if (diffDays > 0 && diffDays < 7) return `${weekdayName(value)} ${formatClock(value)}`;
  return `${formatDate(value)} ${formatClock(value)}`;
}

// Ngày sinh
export function formatBirthDate(isoDate) {
  const locale = getLocale();
  const options = locale.startsWith('vi')
    ? { day: '2-digit', month: '2-digit', year: 'numeric' }
    : { day: 'numeric', month: 'long', year: 'numeric' };
  return new Date(`${isoDate}T00:00:00`).toLocaleDateString(locale, options);
}

// Tính tuổi
export function ageFrom(isoDate, today = new Date()) {
  const birth = new Date(`${isoDate}T00:00:00`);
  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) age -= 1;
  return age;
}

// Thời lượng
export function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
