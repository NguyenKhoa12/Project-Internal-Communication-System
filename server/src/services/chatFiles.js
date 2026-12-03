import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../config/db.js';

const SERVER_ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const FILES_DIR = path.resolve(process.env.CHAT_FILES_DIR || path.join(SERVER_ROOT, 'uploads', 'chat'));
export const MAX_FILE_BYTES = Math.max(1, Number(process.env.CHAT_FILE_MAX_MB) || 20) * 1024 * 1024;
const MAX_DURATION = 60 * 60;
const ORPHAN_AFTER_MS = 60 * 60 * 1000;
const SWEEP_INTERVAL_MS = 6 * 60 * 60 * 1000;

const BLOCKED_EXTENSIONS = new Set([
  'exe',
  'msi',
  'msp',
  'msix',
  'appx',
  'bat',
  'cmd',
  'com',
  'scr',
  'pif',
  'cpl',
  'dll',
  'sys',
  'drv',
  'ps1',
  'psm1',
  'psd1',
  'vbs',
  'vbe',
  'js',
  'jse',
  'mjs',
  'wsf',
  'wsh',
  'hta',
  'lnk',
  'reg',
  'inf',
  'jar',
  'apk',
  'sh',
  'bash',
  'run',
  'app',
  'dmg',
  'pkg',
  'deb',
  'rpm',
  'html',
  'htm',
  'xhtml',
  'shtml',
  'svg',
  'svgz',
  'mht',
  'mhtml',
  'xml',
  'xsl',
  'url',
  'website',
  'iso',
  'img',
  'vhd',
  'vhdx',
  'chm',
  'library-ms',
  'settingcontent-ms',
]);

const FILE_TYPES = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  csv: 'text/csv',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  mp4: 'video/mp4',
};

// Đuôi tệp
export function extensionOf(name) {
  const match = /\.([a-z0-9-]{1,20})$/i.exec(String(name || ''));
  return match ? match[1].toLowerCase() : '';
}

export function isBlockedName(name) {
  return BLOCKED_EXTENSIONS.has(extensionOf(name));
}

// Tên tệp an toàn để lưu và hiện
export function cleanFileName(value) {
  const base = String(value || '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .split(/[\\/]/)
    .pop()
    .trim();
  if (!base) return 'tep';
  if (base.length <= 200) return base;
  const ext = extensionOf(base);
  return ext ? `${base.slice(0, 199 - ext.length)}.${ext}` : base.slice(0, 200);
}

// Nhận dạng ảnh
function detectImage(data) {
  if (data.length >= 8 && data.readUInt32BE(0) === 0x89504e47 && data.readUInt32BE(4) === 0x0d0a1a0a)
    return 'image/png';
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.length >= 12 && data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP')
    return 'image/webp';
  if (data.length >= 6 && /^GIF8[79]a$/.test(data.toString('latin1', 0, 6))) return 'image/gif';
  return null;
}

// Nhận dạng âm thanh
function detectAudio(data, audioHint) {
  if (data.length >= 12 && data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WAVE')
    return 'audio/wav';
  if (data.length >= 3 && data.toString('latin1', 0, 3) === 'ID3') return 'audio/mpeg';
  if (!audioHint) return null;
  if (data.length >= 2 && data[0] === 0xff && (data[1] & 0xe0) === 0xe0 && (data[1] & 0x06) !== 0) return 'audio/mpeg';
  if (data.length >= 4 && data.readUInt32BE(0) === 0x1a45dfa3) return 'audio/webm';
  if (data.length >= 4 && data.toString('latin1', 0, 4) === 'OggS') return 'audio/ogg';
  if (data.length >= 8 && data.toString('latin1', 4, 8) === 'ftyp') return 'audio/mp4';
  return null;
}

function smallInt(value, max) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n > 0 && n <= max ? n : null;
}

// Phân loại tệp vừa tải lên
export function classifyUpload(data, { name, kind: hintKind, voice, width, height, duration } = {}) {
  const clean = cleanFileName(name);
  if (isBlockedName(clean)) return { error: 'blocked_type' };
  const image = detectImage(data);
  if (image) {
    const w = smallInt(width, 20000);
    const h = smallInt(height, 20000);
    return { kind: 'image', mime: image, name: clean, extra: w && h ? { width: w, height: h } : {} };
  }
  const audio = detectAudio(data, hintKind === 'audio');
  if (audio) {
    const seconds = Number(duration);
    const extra = {};
    if (Number.isFinite(seconds) && seconds > 0 && seconds <= MAX_DURATION)
      extra.duration = Math.round(seconds * 10) / 10;
    if (voice) extra.voice = true;
    return { kind: 'audio', mime: audio, name: clean, extra };
  }
  if (hintKind === 'audio' && voice) return { error: 'invalid_audio' };
  return { kind: 'file', mime: FILE_TYPES[extensionOf(clean)] || 'application/octet-stream', name: clean, extra: {} };
}

// Đường dẫn thật của tệp trong thư mục lưu
export function storagePath(relative) {
  const full = path.resolve(FILES_DIR, relative);
  if (!full.startsWith(FILES_DIR + path.sep)) throw new Error('invalid_storage_path');
  return full;
}

// Ghi tệp vào thư mục lưu
export async function writeStoredFile(data) {
  const relative = `${new Date().toISOString().slice(0, 7)}/${crypto.randomBytes(16).toString('hex')}`;
  const full = storagePath(relative);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, data, { flag: 'wx' });
  return relative;
}

export async function removeStoredFile(relative) {
  if (!relative) return;
  await fs.unlink(storagePath(relative)).catch((e) => {
    if (e.code !== 'ENOENT') throw e;
  });
}

// Xóa các tệp không còn tin nào trỏ tới
export async function releaseUnusedFiles(ids = null) {
  const params = [];
  let where = 'NOT EXISTS (SELECT 1 FROM chat_messages m WHERE m.file_id = f.id)';
  if (ids) {
    const list = ids.filter(Boolean);
    if (!list.length) return 0;
    where += ' AND f.id IN (?)';
    params.push(list);
  } else {
    where += ' AND f.created_at < ?';
    params.push(new Date(Date.now() - ORPHAN_AFTER_MS));
  }
  const [rows] = await pool.query(`SELECT f.id, f.storage_path FROM chat_files f WHERE ${where} LIMIT 500`, params);
  for (const row of rows) {
    await pool.query('DELETE FROM chat_files WHERE id = ?', [row.id]);
    await removeStoredFile(row.storage_path).catch((e) => console.error('Không xóa được tệp chat:', e.message));
  }
  return rows.length;
}

// Dọn tệp mồ côi định kỳ
export function startChatFileSweep() {
  const run = () =>
    releaseUnusedFiles().catch((e) => {
      if (e.code !== 'ER_NO_SUCH_TABLE') console.error('Không dọn được tệp chat:', e.message);
    });
  setTimeout(run, 60 * 1000).unref();
  setInterval(run, SWEEP_INTERVAL_MS).unref();
}

// Tên tệp cho header Content-Disposition
export function contentDisposition(type, name) {
  const ascii = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\]/g, '_');
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
