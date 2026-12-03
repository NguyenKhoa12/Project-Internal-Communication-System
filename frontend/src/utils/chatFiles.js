import { t } from '@/i18n';
import { fileExtension } from '@/services/chatService';

const MAX_IMAGE_SIDE = 2560;
const RESIZE_BYTES = 2 * 1024 * 1024;
const RESIZABLE = ['image/jpeg', 'image/png', 'image/webp'];
const EXTENSION_BY_TYPE = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

// Chữ xem trước của tin có tệp
export function attachmentPreview(attachment) {
  if (!attachment) return '';
  if (attachment.kind === 'image') return t('chat.sentImage');
  if (attachment.kind === 'audio' && attachment.voice) return t('chat.sentVoice');
  return t('chat.sentFile', { name: attachment.name });
}

// Thời lượng "1:05"
export function formatAudioTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// Khung hiện ảnh trong khung chat
export function fitImageBox(width, height, maxWidth, maxHeight) {
  if (!width || !height) return null;
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  return { width: Math.max(48, Math.round(width * scale)), height: Math.max(48, Math.round(height * scale)) };
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('image_decode'));
    };
    img.src = url;
  });
}

function toBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function renameExtension(name, ext) {
  const base = String(name || 'anh').replace(/\.[a-z0-9]{1,5}$/i, '');
  return `${base}.${ext}`;
}

// Thời lượng tệp âm thanh, không đọc được thì 0
function readAudioDuration(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const done = (value) => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(value) && value > 0 ? value : 0);
    };
    const timer = setTimeout(() => done(0), 4000);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => done(audio.duration);
    audio.onerror = () => done(0);
    audio.src = url;
  });
}

// Chuẩn bị một tệp người dùng chọn / dán / kéo vào
export async function prepareChatFile(file) {
  const type = file.type || '';
  const name = file.name || 'tep';
  if (type.startsWith('image/')) {
    let img;
    try {
      img = await loadImage(file);
    } catch {
      return { blob: file, name, kind: 'file' };
    }
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    const longest = Math.max(width, height);
    if (RESIZABLE.includes(type) && (longest > MAX_IMAGE_SIDE || file.size > RESIZE_BYTES)) {
      const scale = Math.min(1, MAX_IMAGE_SIDE / longest);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      const outType = type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
      const blob = await toBlob(canvas, outType, 0.85);
      if (blob && blob.size < file.size && EXTENSION_BY_TYPE[blob.type]) {
        return {
          blob,
          name: renameExtension(name, EXTENSION_BY_TYPE[blob.type]),
          kind: 'image',
          width: canvas.width,
          height: canvas.height,
        };
      }
    }
    return { blob: file, name, kind: 'image', width, height };
  }
  if (type.startsWith('audio/')) {
    return { blob: file, name, kind: 'audio', duration: await readAudioDuration(file) };
  }
  return { blob: file, name, kind: 'file' };
}

// Loại icon cho thẻ tệp theo đuôi tệp
export function fileIconKind(name) {
  const ext = fileExtension(name);
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return 'sheet';
  if (['ppt', 'pptx', 'odp'].includes(ext)) return 'slides';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'archive';
  if (['mp3', 'wav', 'm4a', 'ogg', 'aac', 'flac', 'webm'].includes(ext)) return 'audio';
  if (['mp4', 'mov', 'avi', 'mkv'].includes(ext)) return 'video';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'bmp'].includes(ext)) return 'image';
  return 'doc';
}
