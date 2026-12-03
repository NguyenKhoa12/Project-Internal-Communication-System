import { applyPref, getPref, setPref } from './prefsService';

const DEFAULT_SETTINGS = {
  notificationSound: true,
  notificationPopup: true,
  callVolume: 100,
  ringVolume: 100,
};

const ignore = () => {};

// Cài đặt chung
export function loadSettings() {
  return { ...DEFAULT_SETTINGS, ...getPref('settings', {}) };
}

export function saveSettings(settings) {
  setPref('settings', settings).catch(ignore);
}

// Xem trước cài đặt
export function previewSettings(settings) {
  applyPref('settings', settings);
}

// Âm lượng dạng 0..1 cho thẻ audio / Web Audio
function volumeOf(key) {
  const value = Number(loadSettings()[key]);
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) / 100 : 1;
}

export const getCallVolume = () => volumeOf('callVolume');
export const getRingVolume = () => volumeOf('ringVolume');

// Tùy chọn bàn phím quay số
export function loadDialerPrefs() {
  return { sound: true, prefix: true, ...getPref('dialer', {}) };
}

export function saveDialerPrefs(prefs) {
  setPref('dialer', prefs).catch(ignore);
}

const LEGACY_FREEPBX_HOST = 'freepbx.local';
export const FREEPBX_HOST =
  String(import.meta.env.VITE_FREEPBX_HOST || '')
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/\/+$/, '') || LEGACY_FREEPBX_HOST;
const DEFAULT_WS_SERVER = `wss://${FREEPBX_HOST}:8089/ws`;
const LEGACY_WS_SERVER = `wss://${LEGACY_FREEPBX_HOST}:8089/ws`;

// Giá trị cài đặt SIP
function sipValue(value, legacy, fallback) {
  const text = String(value || '').trim();
  return !text || text === legacy ? fallback : value;
}

// Cấu hình SIP
export function loadSipConfig(account, fixedExtension = '') {
  const sip = getPref('sip', {});
  return {
    wsServer: sipValue(sip.wsServer, LEGACY_WS_SERVER, DEFAULT_WS_SERVER),
    domain: sipValue(sip.domain, LEGACY_FREEPBX_HOST, FREEPBX_HOST),
    sipExtension: fixedExtension || sip.sipExtension || (/^\d+$/.test(account) ? account : ''),
    secret: sip.secret || '',
  };
}
