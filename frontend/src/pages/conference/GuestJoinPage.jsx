import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Link2Off, PhoneOff, Video } from 'lucide-react';
import { usePreferences } from '@/context/preferences';
import { formatClock, formatDate } from '@/utils/format';
import { fetchGuestLink, joinAsGuest } from '@/services/conferenceService';
import JitsiMeeting from './JitsiMeeting';
import './ConferencePage.css';

const MAX_NAME = 60;

// Trang khách vào phòng họp bằng link
function GuestJoinPage() {
  const { t } = usePreferences();
  const { key } = useParams();
  const [stage, setStage] = useState('loading');
  const [info, setInfo] = useState(null);
  const [name, setName] = useState('');
  const [joined, setJoined] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchGuestLink(key).then(
      (data) => {
        setInfo(data);
        setStage('form');
      },
      (e) => setStage(e?.status === 404 ? 'invalid' : 'error')
    );
  }, [key]);

  const join = async (e) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      setJoined(await joinAsGuest(key, name.trim()));
      setStage('call');
    } catch (err) {
      if (err?.status === 404) setStage('invalid');
      else setError(t(err?.code === 'rate_limited' ? 'common.rateLimited' : 'guestPage.joinFailed'));
    } finally {
      setBusy(false);
    }
  };

  if (stage === 'call' && joined) {
    return (
      <div className="guest-call">
        <JitsiMeeting
          room={{ code: joined.code, title: joined.title }}
          user={{ name: joined.name }}
          audioMuted={false}
          videoMuted
          getToken={() => Promise.resolve(joined.jwt)}
          onClose={() => setStage('left')}
          onBack={() => setStage('left')}
        />
      </div>
    );
  }

  let body;
  if (stage === 'loading') {
    body = <p>{t('room.loading')}</p>;
  } else if (stage === 'invalid' || stage === 'error') {
    body = (
      <>
        <span className="conf-state-icon">
          <Link2Off size={30} />
        </span>
        <h2>{t(stage === 'invalid' ? 'guestPage.invalidTitle' : 'guestPage.errorTitle')}</h2>
        <p>{t(stage === 'invalid' ? 'guestPage.invalidDesc' : 'guestPage.errorDesc')}</p>
      </>
    );
  } else if (stage === 'left') {
    body = (
      <>
        <span className="conf-state-icon">
          <PhoneOff size={30} />
        </span>
        <h2>{t('room.left')}</h2>
        <button className="secondary-btn" onClick={() => setStage('form')}>
          {t('room.rejoin')}
        </button>
      </>
    );
  } else {
    body = (
      <form className="guest-form" onSubmit={join}>
        <p className="guest-kicker">{t('guestPage.kicker')}</p>
        <h1>{info.title}</h1>
        <p className="guest-meta">{t('conf.host', { name: info.hostName })}</p>
        <p className="guest-meta">
          {t('guestPage.validUntil', { time: `${formatClock(info.expiresAt)} ${formatDate(info.expiresAt)}` })}
        </p>
        <label className="conf-field">
          <span>{t('guestPage.name')}</span>
          <input
            autoComplete="off"
            value={name}
            maxLength={MAX_NAME}
            autoFocus
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {error && <p className="conf-form-error">{error}</p>}
        <button type="submit" className="primary-btn" disabled={!name.trim() || busy}>
          <Video size={18} /> {t('room.joinNow')}
        </button>
      </form>
    );
  }

  return <div className="guest-page">{body}</div>;
}

export default GuestJoinPage;
