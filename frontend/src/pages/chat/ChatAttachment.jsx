import { useEffect, useRef, useState } from 'react';
import {
  Download,
  FileArchive,
  FileImage,
  FileMusic,
  FilePlay,
  FileSpreadsheet,
  FileText,
  ImageOff,
  LoaderCircle,
  Pause,
  Play,
  Presentation,
  X,
} from 'lucide-react';
import { t } from '@/i18n';
import { formatFileSize } from '@/utils/format';
import { fileIconKind, fitImageBox, formatAudioTime } from '@/utils/chatFiles';
import { downloadChatFile, getChatFileUrl } from '@/services/chatService';

const IMAGE_MAX_WIDTH = 280;
const IMAGE_MAX_HEIGHT = 320;
const AUDIO_PLAY_EVENT = 'chat-audio-play';

const FILE_ICONS = {
  sheet: FileSpreadsheet,
  slides: Presentation,
  archive: FileArchive,
  audio: FileMusic,
  video: FilePlay,
  image: FileImage,
  doc: FileText,
};

function errorKey(e) {
  return e?.status === 404 || e?.status === 410 ? 'chat.fileUnavailable' : 'chat.fileLoadFailed';
}

// Phần tử đã nằm trong màn hình chưa
function useInView(ref) {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (inView) return undefined;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setInView(true);
      },
      { rootMargin: '300px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, inView]);
  return inView;
}

// Địa chỉ của tệp
export function useChatFileUrl(fileId, active) {
  const [state, setState] = useState({ url: null, error: '' });
  useEffect(() => {
    if (!active || !fileId) return undefined;
    let alive = true;
    getChatFileUrl(fileId)
      .then((url) => alive && setState({ url, error: '' }))
      .catch((e) => alive && setState({ url: null, error: errorKey(e) }));
    return () => {
      alive = false;
    };
  }, [fileId, active]);
  return state;
}

export function ChatImage({ attachment, own, position = 'single', title, onOpen }) {
  const ref = useRef(null);
  const inView = useInView(ref);
  const { url, error } = useChatFileUrl(attachment.fileId, inView);
  const box = fitImageBox(attachment.width, attachment.height, IMAGE_MAX_WIDTH, IMAGE_MAX_HEIGHT);
  return (
    <button
      type="button"
      ref={ref}
      className={`ms-image ${own ? 'own' : 'other'} ${position} ${url ? 'loaded' : ''} ${box ? '' : 'auto'}`}
      style={box || undefined}
      onClick={() => url && onOpen?.(attachment)}
      title={title}
      aria-label={t('chat.viewImage')}
    >
      {url ? (
        <img src={url} alt={attachment.name} draggable={false} />
      ) : (
        <span className="ms-image-placeholder">
          {error && (
            <>
              <ImageOff size={18} aria-hidden="true" />
              <span>{t(error)}</span>
            </>
          )}
        </span>
      )}
    </button>
  );
}

export function ChatAudio({ attachment, own, title }) {
  const [active, setActive] = useState(false);
  const { url, error } = useChatFileUrl(attachment.fileId, active);
  const audioRef = useRef(null);
  const wantPlay = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(attachment.duration || 0);

  useEffect(() => {
    if (url && wantPlay.current && audioRef.current) {
      wantPlay.current = false;
      audioRef.current.play().catch(() => {});
    }
  }, [url]);

  useEffect(() => {
    const onOther = (e) => {
      if (e.detail !== audioRef.current) audioRef.current?.pause();
    };
    window.addEventListener(AUDIO_PLAY_EVENT, onOther);
    return () => window.removeEventListener(AUDIO_PLAY_EVENT, onOther);
  }, []);

  const toggle = () => {
    if (!url) {
      wantPlay.current = true;
      setActive(true);
      return;
    }
    const audio = audioRef.current;
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  };

  const seek = (e) => {
    const value = Number(e.target.value);
    if (audioRef.current) audioRef.current.currentTime = value;
    setTime(value);
  };

  const loading = active && !url && !error;
  const percent = duration ? Math.min(100, (time / duration) * 100) : 0;
  return (
    <div className={`ms-audio ${own ? 'own' : 'other'}`} title={title}>
      <button
        type="button"
        className="ms-audio-btn"
        onClick={toggle}
        disabled={Boolean(error)}
        aria-label={playing ? t('chat.pause') : t('chat.play')}
      >
        {loading ? <LoaderCircle size={16} className="ms-spin" /> : playing ? <Pause size={16} /> : <Play size={16} />}
      </button>
      <span className="ms-audio-body">
        {!attachment.voice && <span className="ms-audio-name">{attachment.name}</span>}
        <span className="ms-audio-track">
          <input
            type="range"
            className="ms-audio-seek"
            min={0}
            max={duration || 0}
            step={0.1}
            value={time}
            onChange={seek}
            disabled={!url || !duration}
            style={{ '--progress': `${percent}%` }}
            aria-label={t('chat.audioPosition')}
          />
          <span className="ms-audio-time">{error ? t(error) : formatAudioTime(playing || time ? time : duration)}</span>
        </span>
      </span>
      {url && (
        <audio
          ref={audioRef}
          src={url}
          preload="metadata"
          onPlay={(e) => {
            setPlaying(true);
            window.dispatchEvent(new CustomEvent(AUDIO_PLAY_EVENT, { detail: e.currentTarget }));
          }}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setTime(0);
          }}
          onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0)
              setDuration(e.currentTarget.duration);
          }}
        />
      )}
    </div>
  );
}

export function ChatFileCard({ attachment, own, title }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const legacy = !attachment.fileId;
  const Icon = FILE_ICONS[fileIconKind(attachment.name)] || FileText;

  const download = async () => {
    if (legacy || busy) return;
    setBusy(true);
    setError('');
    try {
      await downloadChatFile(attachment);
    } catch (e) {
      setError(errorKey(e));
    } finally {
      setBusy(false);
    }
  };

  let sub = formatFileSize(attachment.size || 0);
  if (legacy) sub = `${sub} · ${t('chat.legacyFile')}`;
  else if (error) sub = t(error);
  else if (busy) sub = t('chat.downloading');

  return (
    <button
      type="button"
      className={`ms-file ${own ? 'own' : ''} ${legacy ? 'legacy' : ''}`}
      onClick={download}
      disabled={legacy}
      title={title}
      aria-label={legacy ? attachment.name : `${t('chat.download')}: ${attachment.name}`}
    >
      <span className="ms-file-icon">
        <Icon size={18} aria-hidden="true" />
      </span>
      <span className="ms-file-info">
        <span className="ms-file-name">{attachment.name}</span>
        <span className="ms-file-size">{sub}</span>
      </span>
      {!legacy && (
        <span className="ms-file-dl" aria-hidden="true">
          {busy ? <LoaderCircle size={16} className="ms-spin" /> : <Download size={16} />}
        </span>
      )}
    </button>
  );
}

// Ảnh nhỏ trong bảng thông tin
export function ChatThumb({ attachment, onOpen }) {
  const ref = useRef(null);
  const inView = useInView(ref);
  const { url } = useChatFileUrl(attachment.fileId, inView);
  return (
    <button
      type="button"
      ref={ref}
      className="ms-media-thumb"
      onClick={() => url && onOpen(attachment)}
      title={attachment.name}
    >
      {url && <img src={url} alt={attachment.name} draggable={false} />}
    </button>
  );
}

// Xem ảnh cỡ lớn
export function ImageViewer({ attachment, onClose }) {
  const { url, error } = useChatFileUrl(attachment?.fileId, Boolean(attachment));
  useEffect(() => {
    if (!attachment) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [attachment, onClose]);
  if (!attachment) return null;
  return (
    <div className="ms-viewer" role="dialog" aria-label={attachment.name} onClick={onClose}>
      <header className="ms-viewer-bar" onClick={(e) => e.stopPropagation()}>
        <span className="ms-viewer-name">{attachment.name}</span>
        <button
          type="button"
          className="ms-viewer-btn"
          onClick={() => downloadChatFile(attachment).catch(() => {})}
          title={t('chat.download')}
          aria-label={t('chat.download')}
        >
          <Download size={20} />
        </button>
        <button
          type="button"
          className="ms-viewer-btn"
          onClick={onClose}
          title={t('common.close')}
          aria-label={t('common.close')}
        >
          <X size={22} />
        </button>
      </header>
      <div className="ms-viewer-stage">
        {url && <img src={url} alt={attachment.name} onClick={(e) => e.stopPropagation()} />}
        {!url && error && <span className="ms-viewer-error">{t(error)}</span>}
        {!url && !error && <LoaderCircle size={28} className="ms-spin" />}
      </div>
    </div>
  );
}
