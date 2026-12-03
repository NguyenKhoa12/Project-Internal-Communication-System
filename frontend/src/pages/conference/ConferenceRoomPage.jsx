import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Copy,
  Link2,
  Lock,
  Maximize,
  Mic,
  MicOff,
  Minimize,
  PhoneOff,
  Trash2,
  UserPlus,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import Avatar from '@/components/common/Avatar';
import { usePreferences } from '@/context/preferences';
import { t } from '@/i18n';
import { useActiveMeeting } from '@/context/ActiveMeeting';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { copyText } from '@/utils/clipboard';
import { formatClock, formatDate, formatDuration, weekdayName } from '@/utils/format';
import { loadStaff, STAFF_UPDATED_EVENT } from '@/services/staffService';
import { getChatId } from '@/services/chatService';

import {
  CONF_UPDATED_EVENT,
  GUEST_MAX_MINUTES,
  GUEST_MIN_MINUTES,
  addParticipants,
  createGuestLink,
  fetchRoomByCode,
  findRoomByCode,
  getRoomEndTime,
  getRoomStatus,
  indexRoomPeople,
  isInRoom,
  isMe,
  isNeverStarted,
  listGuestLinks,
  markInvitesSeen,
  revokeGuestLink,
} from '@/services/conferenceService';
import { getDepartmentName } from '@/utils/labels';
import './ConferencePage.css';

function StreamVideo({ stream, mirrored = false }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return <video ref={ref} className={`conf-video ${mirrored ? 'mirrored' : ''}`} autoPlay playsInline muted />;
}

function scheduleText(room) {
  if (isNeverStarted(room)) return t('conf.neverStarted', { time: formatClock(room.startTime) });
  const end = getRoomEndTime(room);
  const range = end
    ? `${formatClock(room.startTime)} – ${formatClock(end)}`
    : t('conf.startedAt', { time: formatClock(room.startTime) });
  const day = `${weekdayName(room.startTime)}, ${formatDate(room.startTime)}`;
  const status = getRoomStatus(room);
  if (status === 'live') return t('room.liveRange', { range });
  if (status === 'ended') return t('room.endedRange', { day, range });
  return `${day} · ${range}`;
}

const GUEST_HOURS = [0, 1, 2, 3, 4, 5];
const GUEST_MINUTES = [0, 5, 10, 15, 20, 30, 40, 45, 50];

// Link khách
function GuestLinksModal({ room, onClose }) {
  const [links, setLinks] = useState([]);
  const [hours, setHours] = useState(1);
  const [minutes, setMinutes] = useState(0);
  const [label, setLabel] = useState('');
  const [created, setCreated] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const reload = () => listGuestLinks(room).then(setLinks, () => setError(t('guest.loadFailed')));
  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const total = hours * 60 + minutes;
  const valid = total >= GUEST_MIN_MINUTES && total <= GUEST_MAX_MINUTES;

  const create = async () => {
    if (!valid) {
      setError(t('guest.errorDuration'));
      return;
    }
    setBusy(true);
    setError('');
    setCopied(false);
    try {
      const { url } = await createGuestLink(room, { minutes: total, label: label.trim() });
      setCreated(url);
      setLabel('');
      reload();
    } catch (e) {
      setError(t(e?.code === 'rate_limited' ? 'common.rateLimited' : 'guest.createFailed'));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    const ok = await copyText(created);
    setCopied(ok);
    if (!ok) setError(t('common.copyFailed'));
  };

  const revoke = async (id) => {
    try {
      await revokeGuestLink(room, id);
      reload();
    } catch {
      setError(t('guest.revokeFailed'));
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="conf-modal" onClick={(e) => e.stopPropagation()}>
        <div className="conf-modal-header">
          <h3>{t('guest.title')}</h3>
          <button className="conf-icon-btn" onClick={onClose} title={t('common.close')}>
            <X size={18} />
          </button>
        </div>
        <p className="conf-hint">{t('guest.desc')}</p>

        <div className="conf-field-row">
          <label className="conf-field">
            <span>{t('guest.hours')}</span>
            <select value={hours} onChange={(e) => setHours(Number(e.target.value))}>
              {GUEST_HOURS.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          </label>
          <label className="conf-field">
            <span>{t('guest.minutes')}</span>
            <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
              {GUEST_MINUTES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="conf-field">
          <span>{t('guest.label')}</span>
          <input
            autoComplete="off"
            value={label}
            maxLength={100}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={t('guest.labelPlaceholder')}
          />
        </label>
        {!valid && <p className="conf-form-error">{t('guest.errorDuration')}</p>}

        {created && (
          <div className="conf-guest-created">
            <span>{t('guest.createdHint')}</span>
            <div className="conf-guest-url">
              <input autoComplete="off" readOnly value={created} onFocus={(e) => e.target.select()} />
              <button className="secondary-btn" onClick={copy}>
                {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? t('common.copied') : t('guest.copy')}
              </button>
            </div>
          </div>
        )}

        <div className="conf-field">
          <span>{t('guest.active', { count: links.length })}</span>
          <div className="conf-people-list">
            {links.length === 0 && <p className="conf-people-empty">{t('guest.none')}</p>}
            {links.map((l) => (
              <div key={l.id} className="conf-people-item conf-guest-item">
                <span className="conf-people-info">
                  <span className="conf-people-name">{l.label || t('guest.noLabel')}</span>
                  <span className="conf-people-sub">
                    {t('guest.expires', { time: `${formatClock(l.expiresAt)} ${formatDate(l.expiresAt)}` })}
                  </span>
                </span>
                <button className="conf-icon-btn danger" onClick={() => revoke(l.id)} title={t('guest.revoke')}>
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
        </div>

        {error && <p className="conf-form-error">{error}</p>}

        <div className="modal-actions">
          <button className="secondary-btn" onClick={onClose}>
            {t('common.close')}
          </button>
          <button className="primary-btn" onClick={create} disabled={busy || !valid}>
            {t('guest.create')}
          </button>
        </div>
      </div>
    </div>
  );
}

// Phòng họp video
function ConferenceRoom({ code }) {
  const navigate = useNavigate();
  usePreferences();
  const user = useCurrentUser();
  const [staff, setStaff] = useState(loadStaff);
  const [room, setRoom] = useState(() => findRoomByCode(code));
  const [checking, setChecking] = useState(() => !findRoomByCode(code));
  const [stage, setStage] = useState('prejoin');
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(false);
  const [camStream, setCamStream] = useState(null);
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [showGuest, setShowGuest] = useState(false);
  const [inviteSelected, setInviteSelected] = useState([]);
  const {
    active: activeMeeting,
    lastEnded,
    participantCount,
    start,
    leave,
    toggleFullscreen,
    setSlot,
  } = useActiveMeeting();
  const inCall = activeMeeting?.room.code === code;
  const initialEndedRef = useRef(lastEnded);

  useEffect(() => {
    if (lastEnded && lastEnded !== initialEndedRef.current && lastEnded.code === code) setStage('left');
  }, [lastEnded, code]);

  useEffect(() => {
    const refresh = () => setStaff(loadStaff());
    window.addEventListener(STAFF_UPDATED_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(STAFF_UPDATED_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  useEffect(() => {
    const refresh = () => setRoom(findRoomByCode(code));
    fetchRoomByCode(code)
      .then(refresh, () => {})
      .finally(() => setChecking(false));
    window.addEventListener(CONF_UPDATED_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(CONF_UPDATED_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [code]);

  const roomId = room?.id;
  useEffect(() => {
    if (roomId) markInvitesSeen([roomId]);
  }, [roomId]);

  useEffect(() => {
    if (!camOn) return undefined;
    let cancelled = false;
    let stream = null;
    navigator.mediaDevices
      .getUserMedia({ video: true, audio: false })
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = s;
        setCamStream(s);
      })
      .catch(() => {
        if (cancelled) return;
        setNotice(t('room.cameraError'));
        setCamOn(false);
      });
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [camOn]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const staffById = useMemo(() => indexRoomPeople(staff), [staff]);

  const others = useMemo(() => {
    if (!room) return [];
    const seen = new Set();
    return [room.hostExt, ...room.participants]
      .filter((ext) => ext && ext !== user.extension)
      .map((ext) => {
        const p = staffById[ext];
        if (p && isMe(p, user)) return null;
        return {
          id: p ? `p-${p.id}` : `p-${ext}`,
          extension: p?.extension || ext,
          name: p?.name || (ext === room.hostExt ? room.hostName : t('conf.extensionName', { ext })),
        };
      })
      .filter((p) => p && !seen.has(p.id) && seen.add(p.id));
  }, [room, staffById, user]);

  if (!room && checking) {
    return (
      <MainLayout>
        <div className="conf-notfound">
          <p>{t('room.loading')}</p>
        </div>
      </MainLayout>
    );
  }

  if (!room) {
    return (
      <MainLayout>
        <div className="conf-notfound">
          <span className="conf-state-icon">
            <VideoOff size={32} />
          </span>
          <h2>{t('room.notFound')}</h2>
          <p>{t('room.notFoundDesc', { code })}</p>
          <button className="primary-btn" onClick={() => navigate('/conference')}>
            {t('room.backToList')}
          </button>
        </div>
      </MainLayout>
    );
  }

  const activeCamStream = camOn ? camStream : null;
  const isHost = room.hostExt === user.extension;
  const canManage = isHost || user.isAdmin;
  const canInvite = !room.private || canManage;
  const inviteCandidates = staff.filter((p) => getChatId(p) && !isMe(p, user) && !isInRoom(room, p));

  const toggleMic = () => setMicOn((v) => !v);

  const toggleCam = () => {
    if (camOn) {
      setCamOn(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setNotice(t('room.cameraUnsupported'));
      return;
    }
    setCamStream(null);
    setCamOn(true);
  };

  const copyLink = async () => {
    const ok = await copyText(`${window.location.origin}/conference/${room.code}`);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      setNotice(t('common.copyFailed'));
    }
  };

  const join = () => {
    camStream?.getTracks().forEach((track) => track.stop());
    start(room, { name: user.name, audioMuted: !micOn, videoMuted: !camOn });
    setCamOn(false);
    setCamStream(null);
    setStage('prejoin');
  };

  const openInvite = () => {
    setInviteSelected([]);
    setShowInvite(true);
  };

  const toggleInvite = (ext) => {
    setInviteSelected((prev) => (prev.includes(ext) ? prev.filter((x) => x !== ext) : [...prev, ext]));
  };

  const confirmInvite = async () => {
    setShowInvite(false);
    try {
      await addParticipants(room, inviteSelected);
      setNotice(t('room.invited', { count: inviteSelected.length }));
    } catch (err) {
      if (err?.code === 'too_many_participants') setNotice(t('conf.tooManyParticipants'));
      else if (err?.code === 'rate_limited') setNotice(t('common.rateLimited'));
      else setNotice(t('conf.saveFailed'));
    }
  };

  const micButton = (
    <button
      type="button"
      className={`conf-preview-btn ${micOn ? '' : 'off'}`}
      onClick={toggleMic}
      aria-pressed={micOn}
      title={micOn ? t('room.micOff') : t('room.micOn')}
      aria-label={micOn ? t('room.micOff') : t('room.micOn')}
    >
      {micOn ? <Mic size={24} /> : <MicOff size={24} />}
    </button>
  );

  const camButton = (
    <button
      type="button"
      className={`conf-preview-btn ${camOn ? '' : 'off'}`}
      onClick={toggleCam}
      aria-pressed={camOn}
      title={camOn ? t('room.camOff') : t('room.camOn')}
      aria-label={camOn ? t('room.camOff') : t('room.camOn')}
    >
      {camOn ? <Video size={24} /> : <VideoOff size={24} />}
    </button>
  );

  if (!inCall && stage === 'left') {
    return (
      <MainLayout>
        <div className="conf-left">
          <h2>{t('room.left')}</h2>
          <p>{t('room.leftSummary', { title: room.title, duration: formatDuration(lastEnded?.duration || 0) })}</p>
          <div className="conf-left-actions">
            <button type="button" className="conf-pill-btn outline" onClick={() => setStage('prejoin')}>
              {t('room.rejoin')}
            </button>
            <button type="button" className="conf-pill-btn" onClick={() => navigate('/conference')}>
              {t('room.backToList')}
            </button>
          </div>
        </div>
      </MainLayout>
    );
  }

  if (!inCall) {
    return (
      <MainLayout>
        <button type="button" className="conf-back" onClick={() => navigate('/conference')}>
          <ArrowLeft size={16} /> {t('nav.conference')}
        </button>
        <div className="conf-prejoin">
          <div className="conf-preview">
            {activeCamStream ? (
              <StreamVideo stream={activeCamStream} mirrored />
            ) : (
              <span className="conf-preview-off">{camOn ? t('room.cameraStarting') : t('room.cameraOff')}</span>
            )}
            <span className="conf-preview-name">{user.name}</span>
            <div className="conf-preview-controls">
              {micButton}
              {camButton}
            </div>
          </div>

          <div className="conf-prejoin-info">
            <h1>{t('room.readyToJoin')}</h1>
            <p className="conf-prejoin-room">
              {room.title}
              {room.private && (
                <span className="conf-badge private">
                  <Lock size={12} /> {t('conf.privateBadge')}
                </span>
              )}
            </p>
            <p className="conf-prejoin-time">{scheduleText(room)}</p>
            {room.description && <p className="conf-prejoin-desc">{room.description}</p>}
            <div className="conf-prejoin-people">
              {others.length > 0 && (
                <div className="conf-avatar-stack">
                  {others.slice(0, 5).map((p) => (
                    <Avatar key={p.id} name={p.name} extension={p.extension} size={30} />
                  ))}
                  {others.length > 5 && <span className="conf-avatar-more">+{others.length - 5}</span>}
                </div>
              )}
              <span>
                {others.length === 0
                  ? t('room.noInvitees')
                  : t('room.hostAndCount', {
                      host: isHost ? t('common.you') : room.hostName,
                      count: others.length + 1,
                    })}
              </span>
            </div>
            <button type="button" className="conf-pill-btn conf-join-now" onClick={join}>
              {t('room.joinNow')}
            </button>
            <div className="conf-prejoin-links">
              <button
                type="button"
                className="conf-link-btn"
                onClick={copyLink}
                title={t('room.code', { code: room.code })}
              >
                {copied ? <Check size={18} /> : <Copy size={18} />}
                {copied ? t('room.linkCopied') : t('room.copyInvite')}
              </button>
              {canManage && (
                <button type="button" className="conf-link-btn" onClick={() => setShowGuest(true)}>
                  <Link2 size={18} /> {t('guest.open')}
                </button>
              )}
            </div>
            {notice && <p className="conf-notice">{notice}</p>}
          </div>
        </div>
        {showGuest && <GuestLinksModal room={room} onClose={() => setShowGuest(false)} />}
      </MainLayout>
    );
  }

  return (
    <MainLayout>
      <div className="conf-stage">
        <div className="conf-stage-main">
          <div className="conf-stage-top">
            <div className="conf-stage-heading">
              <span className="conf-stage-title">{room.title}</span>
              <span className="conf-stage-sub">{t('room.inRoom', { count: participantCount })}</span>
            </div>
            <div className="conf-top-actions">
              {canInvite && (
                <button className="conf-top-btn" onClick={openInvite} title={t('room.invite')}>
                  <UserPlus size={18} />
                </button>
              )}
              {canManage && (
                <button className="conf-top-btn" onClick={() => setShowGuest(true)} title={t('guest.open')}>
                  <Link2 size={18} />
                </button>
              )}
              <button className="conf-top-btn" onClick={copyLink} title={t('room.copyInvite')}>
                {copied ? <Check size={18} /> : <Copy size={18} />}
              </button>
              <button
                className="conf-top-btn"
                onClick={toggleFullscreen}
                title={isFullscreen ? t('room.exitFullscreen') : t('room.fullscreen')}
              >
                {isFullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
              </button>
              <button className="conf-top-btn danger" onClick={leave} title={t('meeting.leave')}>
                <PhoneOff size={18} />
              </button>
            </div>
          </div>

          <div ref={setSlot} className="conf-jitsi-wrap conf-jitsi-slot" />
        </div>

        {notice && <div className="conf-notice-toast">{notice}</div>}
      </div>

      {showInvite && (
        <div className="modal-overlay" onClick={() => setShowInvite(false)}>
          <div className="conf-modal" onClick={(e) => e.stopPropagation()}>
            <div className="conf-modal-header">
              <h3>{t('room.inviteTitle')}</h3>
              <button className="conf-icon-btn" onClick={() => setShowInvite(false)} title={t('common.close')}>
                <X size={18} />
              </button>
            </div>
            <div className="conf-people-list tall">
              {inviteCandidates.length === 0 && <p className="conf-people-empty">{t('room.inviteEmpty')}</p>}
              {inviteCandidates.map((p) => {
                const checked = inviteSelected.includes(getChatId(p));
                return (
                  <label key={p.id} className={`conf-people-item ${checked ? 'checked' : ''}`}>
                    <input type="checkbox" checked={checked} onChange={() => toggleInvite(getChatId(p))} />
                    <Avatar name={p.name} extension={p.extension} size={30} />
                    <span className="conf-people-info">
                      <span className="conf-people-name">{p.name}</span>
                      <span className="conf-people-sub">
                        {getDepartmentName(p.department)} · {p.extension}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="modal-actions">
              <button className="secondary-btn" onClick={() => setShowInvite(false)}>
                {t('common.cancel')}
              </button>
              <button className="primary-btn" onClick={confirmInvite} disabled={inviteSelected.length === 0}>
                {t('room.inviteSubmit')}
                {inviteSelected.length > 0 ? ` (${inviteSelected.length})` : ''}
              </button>
            </div>
          </div>
        </div>
      )}
      {showGuest && <GuestLinksModal room={room} onClose={() => setShowGuest(false)} />}
    </MainLayout>
  );
}

// Trang phòng họp
function ConferenceRoomPage() {
  const { code } = useParams();
  return <ConferenceRoom key={code} code={code} />;
}

export default ConferenceRoomPage;
