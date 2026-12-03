import { getToken, isPasswordChangeRequired } from '@/api/client';
import { isRealtimeLive } from '@/api/realtime';
import { readJSON } from '@/utils/storage';
import { getSessionUser } from './authService';
import { refreshAssignments } from './assignmentService';
import { refreshFailedCalls } from './callService';
import { refreshChat } from './chatService';
import { refreshRooms } from './conferenceService';
import { refreshDepartments } from './departmentService';
import { refreshNotifications } from './notificationService';
import { loadProfilePhotos } from './photoService';
import { refreshPrefs, setPref } from './prefsService';
import { refreshPresence } from './presenceService';
import { refreshSchedule } from './scheduleService';
import { refreshStaff } from './staffService';
import { refreshSupport } from './supportService';
import { refreshSupportRequests } from './supportRequestService';

const ignore = () => {};

const LEGACY_SHARED_KEYS = [
  'chat_conversations',
  'chat_read_state',
  'system_notifications',
  'conference_rooms',
  'schedule_events',
  'assignment_board',
  'failed_calls',
  'staff_directory',
  'staff_directory_version',
];

const LEGACY_PREF_KEYS = {
  settings: { key: 'app_settings', remove: true },
  dialer: { key: 'dialer_prefs', remove: true },
  recentCalls: { key: 'dialer_recent', remove: true },
  theme: { key: 'app_theme', raw: true },
  language: { key: 'app_language', raw: true },
};
const LEGACY_SIP_KEY = 'sip_config';

function removeKeys(keys) {
  keys.forEach((key) => {
    try {
      localStorage.removeItem(key);
    } catch {}
  });
}

// Chuyển cài đặt riêng cũ
async function migrateLegacyPrefs(serverPrefs) {
  const account = getSessionUser().username;
  const uploads = [];
  const done = [];
  Object.entries(LEGACY_PREF_KEYS).forEach(([pref, { key, remove, raw }]) => {
    const stored = localStorage.getItem(key);
    if (stored === null) return;
    if (serverPrefs[pref] === undefined) uploads.push(setPref(pref, raw ? stored : readJSON(key, null)));
    if (remove) done.push(key);
  });

  const sip = readJSON(LEGACY_SIP_KEY, null);
  const mine = sip?.accounts?.[account];
  const secret = mine?.secret || sip?.secrets?.[account];
  if (sip && serverPrefs.sip === undefined && (mine || secret)) {
    uploads.push(
      setPref('sip', {
        wsServer: sip.wsServer || '',
        domain: sip.domain || '',
        sipExtension: mine?.sipExtension || '',
        secret: secret || '',
      })
    );
  }

  await Promise.all(uploads);
  removeKeys(done);
}

// Kiểm tra được đồng bộ không
function canSync() {
  return Boolean(getToken()) && !isPasswordChangeRequired();
}

// Dữ liệu thay đổi thường xuyên
export function refreshFrequent() {
  if (!canSync()) return;
  if (!isRealtimeLive()) {
    refreshChat().catch(ignore);
    refreshSupport().catch(ignore);
    refreshSupportRequests().catch(ignore);
    refreshAssignments().catch(ignore);
    refreshSchedule().catch(ignore);
  }
  refreshNotifications().catch(ignore);
  refreshRooms().catch(ignore);
}

// Dữ liệu ít thay đổi
export function refreshOccasional() {
  if (!canSync()) return;
  refreshStaff().catch(ignore);
  refreshDepartments().catch(ignore);
  loadProfilePhotos().catch(ignore);
  refreshSchedule().catch(ignore);
  refreshAssignments().catch(ignore);
  refreshFailedCalls().catch(ignore);
  refreshPrefs().catch(ignore);
  if (isRealtimeLive()) {
    refreshChat().catch(ignore);
    refreshSupport().catch(ignore);
    refreshSupportRequests().catch(ignore);
  }
}

// Tải toàn bộ dữ liệu
export async function loadAllData() {
  if (!canSync()) return;
  removeKeys(LEGACY_SHARED_KEYS);
  const prefs = await refreshPrefs().catch(() => null);
  if (prefs) await migrateLegacyPrefs(prefs).catch(ignore);
  refreshPresence().catch(ignore);
  refreshFrequent();
  refreshOccasional();
}
