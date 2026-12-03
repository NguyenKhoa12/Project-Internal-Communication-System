import { useEffect, useRef, useState } from 'react';
import { Lock, VideoOff } from 'lucide-react';
import { getLanguage, t } from '@/i18n';
import './ConferencePage.css';

const JITSI_DOMAIN = String(import.meta.env.VITE_JITSI_DOMAIN || 'server-jitsi.duckdns.org')
  .trim()
  .replace(/^https?:\/\//, '')
  .replace(/\/+$/, '');
const TAILNET_ONLY = JITSI_DOMAIN.endsWith('.ts.net');

const SCRIPT_TIMEOUT_MS = 15000;
const SLOW_HINT_MS = 20000;

let scriptPromise = null;

// Tải external_api.js từ máy chủ Jitsi
function loadJitsiScript(domain) {
  if (window.JitsiMeetExternalAPI) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    let timer = null;

    const fail = () => {
      clearTimeout(timer);
      script.remove();
      scriptPromise = null;
      reject(new Error('jitsi-script'));
    };

    script.src = `https://${domain}/external_api.js`;
    script.async = true;
    script.onload = () => {
      clearTimeout(timer);
      if (window.JitsiMeetExternalAPI) resolve();
      else fail();
    };
    script.onerror = fail;
    timer = setTimeout(fail, SCRIPT_TIMEOUT_MS);
    document.head.appendChild(script);
  });

  return scriptPromise;
}

// Khung họp video của Jitsi
export default function JitsiMeeting({
  room,
  user,
  audioMuted,
  videoMuted,
  getToken,
  onJoined,
  onParticipants,
  onClose,
  onBack,
}) {
  const containerRef = useRef(null);
  const onJoinedRef = useRef(onJoined);
  const onParticipantsRef = useRef(onParticipants);
  const onCloseRef = useRef(onClose);
  const getTokenRef = useRef(getToken);
  const [status, setStatus] = useState('loading');
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    onJoinedRef.current = onJoined;
    onParticipantsRef.current = onParticipants;
    onCloseRef.current = onClose;
    getTokenRef.current = getToken;
  });

  const [options] = useState(() => ({
    roomName: room.code,
    subject: room.title,
    displayName: user.name,
    audioMuted,
    videoMuted,
  }));

  useEffect(() => {
    let cancelled = false;
    let api = null;
    setStatus('loading');
    setSlow(false);
    const slowTimer = setTimeout(() => setSlow(true), SLOW_HINT_MS);

    const reportCount = () => {
      try {
        onParticipantsRef.current?.(api.getNumberOfParticipants());
      } catch {}
    };

    Promise.all([loadJitsiScript(JITSI_DOMAIN), getTokenRef.current ? getTokenRef.current() : null])
      .then(([, jwt]) => {
        if (cancelled || !containerRef.current) return;
        const lang = getLanguage() === 'en' ? 'en' : 'vi';
        api = new window.JitsiMeetExternalAPI(JITSI_DOMAIN, {
          roomName: options.roomName,
          ...(jwt && { jwt }),
          parentNode: containerRef.current,
          width: '100%',
          height: '100%',
          lang,
          userInfo: { displayName: options.displayName },
          configOverwrite: {
            subject: options.subject,
            defaultLanguage: lang,
            prejoinConfig: { enabled: false },
            startWithAudioMuted: options.audioMuted,
            startWithVideoMuted: options.videoMuted,
            disableDeepLinking: true,
            disableThirdPartyRequests: true,
            disableInviteFunctions: true,
            enableWelcomePage: false,
          },
        });
        api.addListener('videoConferenceJoined', () => {
          if (cancelled) return;
          setStatus('ready');
          onJoinedRef.current?.();
          reportCount();
        });
        api.addListener('participantJoined', reportCount);
        api.addListener('participantLeft', reportCount);
        api.addListener('readyToClose', () => onCloseRef.current?.());
      })
      .catch((err) => {
        if (!cancelled) setStatus([403, 404].includes(err?.status) ? 'denied' : 'error');
      });

    return () => {
      cancelled = true;
      clearTimeout(slowTimer);
      if (api) {
        try {
          api.dispose();
        } catch {}
      }
    };
  }, [options, attempt]);

  return (
    <div className="conf-jitsi-wrap">
      <div ref={containerRef} className="conf-jitsi-frame" />
      {status !== 'ready' && (
        <div className="conf-jitsi-overlay">
          {status === 'denied' && (
            <>
              <span className="conf-state-icon">
                <Lock size={32} />
              </span>
              <h2>{t('room.deniedTitle')}</h2>
              <p>{t('room.deniedDesc')}</p>
              <div className="conf-jitsi-actions">
                <button className="secondary-btn" onClick={onBack}>
                  {t('room.backToList')}
                </button>
              </div>
            </>
          )}
          {status === 'denied' ? null : status === 'error' ? (
            <>
              <span className="conf-state-icon">
                <VideoOff size={32} />
              </span>
              <h2>{t('room.jitsiError')}</h2>
              <p>{t(TAILNET_ONLY ? 'room.jitsiErrorDesc' : 'room.jitsiErrorDescPublic')}</p>
              <div className="conf-jitsi-actions">
                <button className="primary-btn" onClick={() => setAttempt((n) => n + 1)}>
                  {t('room.retry')}
                </button>
                <button className="secondary-btn" onClick={onBack}>
                  {t('room.backToList')}
                </button>
              </div>
            </>
          ) : (
            <>
              <span className="conf-jitsi-spinner" />
              <p>{t('room.jitsiLoading')}</p>
              {slow && (
                <>
                  <p>{t(TAILNET_ONLY ? 'room.jitsiSlow' : 'room.jitsiSlowPublic')}</p>
                  <div className="conf-jitsi-actions">
                    <button className="secondary-btn" onClick={() => setAttempt((n) => n + 1)}>
                      {t('room.retry')}
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
