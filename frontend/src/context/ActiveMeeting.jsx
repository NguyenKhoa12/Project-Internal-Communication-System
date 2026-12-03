import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Maximize2, PhoneOff, Users } from 'lucide-react';
import { onResetStores } from '@/utils/storage';
import { endRoom, getJitsiToken, reopenRoom } from '@/services/conferenceService';
import { usePreferences } from './preferences';
import JitsiMeeting from '@/pages/conference/JitsiMeeting';

const ActiveMeetingContext = createContext(null);

// Báo kết thúc khi người cuối rời phòng
function finishIfLast(presence, options) {
  if (presence.joined && presence.count <= 1 && presence.room !== null) {
    endRoom(presence.room, options).catch(() => {});
  }
  presence.joined = false;
}

let leaveOnReset = null;
onResetStores(() => leaveOnReset?.());

export function useActiveMeeting() {
  return useContext(ActiveMeetingContext);
}

export function ActiveMeetingProvider({ children }) {
  const [active, setActive] = useState(null);
  const [participantCount, setParticipantCount] = useState(1);
  const [lastEnded, setLastEnded] = useState(null);
  const [slot, setSlot] = useState(null);
  const [container, setContainer] = useState(null);
  const activeRef = useRef(null);
  const presenceRef = useRef({ room: null, joined: false, count: 1 });

  useEffect(() => {
    activeRef.current = active;
  });

  const leave = useCallback(() => {
    const current = activeRef.current;
    if (!current) return;
    finishIfLast(presenceRef.current);
    if (document.fullscreenElement) document.exitFullscreen?.();
    setLastEnded({
      code: current.room.code,
      title: current.room.title,
      duration: (Date.now() - current.joinedAt) / 1000,
    });
    activeRef.current = null;
    setActive(null);
  }, []);

  // Vào họp
  const start = useCallback((room, { name, audioMuted, videoMuted }) => {
    if (activeRef.current) finishIfLast(presenceRef.current);
    presenceRef.current = { room: null, joined: false, count: 1 };
    setParticipantCount(1);
    setLastEnded(null);
    const next = { room, name, audioMuted, videoMuted, joinedAt: Date.now(), key: Date.now() };
    activeRef.current = next;
    setActive(next);
  }, []);

  useEffect(() => {
    const onPageHide = () => finishIfLast(presenceRef.current, { keepalive: true });
    window.addEventListener('pagehide', onPageHide);
    leaveOnReset = leave;
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      leaveOnReset = null;
    };
  }, [leave]);

  // Đã vào được phòng
  const handleJoined = useCallback(() => {
    const current = activeRef.current;
    if (!current) return;
    presenceRef.current.room = { id: current.room.id, code: current.room.code };
    presenceRef.current.joined = true;
    reopenRoom(current.room).catch(() => {});
  }, []);

  const handleParticipants = useCallback((count) => {
    presenceRef.current.count = count;
    setParticipantCount(count);
  }, []);

  // Toàn màn hình
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.();
      return;
    }
    container?.requestFullscreen?.()?.catch(() => {});
  }, [container]);

  const value = useMemo(
    () => ({
      active,
      participantCount,
      lastEnded,
      start,
      leave,
      setSlot,
      toggleFullscreen,
      handleJoined,
      handleParticipants,
      slot,
      setContainer,
    }),
    [active, participantCount, lastEnded, start, leave, toggleFullscreen, handleJoined, handleParticipants, slot]
  );

  return <ActiveMeetingContext.Provider value={value}>{children}</ActiveMeetingContext.Provider>;
}

// Khung họp
export function ActiveMeetingHost() {
  const { t } = usePreferences();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const meeting = useActiveMeeting();
  const { active, slot, participantCount, leave, handleJoined, handleParticipants, setContainer } = meeting;
  const [rect, setRect] = useState(null);
  const full = Boolean(active && slot && pathname === `/conference/${active.room.code}`);

  useLayoutEffect(() => {
    if (!full) return undefined;
    const measure = () => {
      const r = slot.getBoundingClientRect();
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(slot);
    observer.observe(document.body);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [full, slot]);

  if (!active) return null;
  const style = full
    ? rect
      ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
      : { visibility: 'hidden' }
    : undefined;
  const backToRoom = () => navigate(`/conference/${active.room.code}`);

  return (
    <div ref={setContainer} className={`meeting-host ${full ? 'full' : 'mini'}`} style={style}>
      {!full && (
        <div className="meeting-mini-bar">
          <button type="button" className="meeting-mini-title" onClick={backToRoom} title={t('meeting.backToRoom')}>
            <span className="meeting-mini-name">{active.room.title}</span>
            <span className="meeting-mini-count">
              <Users size={12} /> {participantCount}
            </span>
          </button>
          <button type="button" className="meeting-mini-btn" onClick={backToRoom} title={t('meeting.backToRoom')}>
            <Maximize2 size={15} />
          </button>
          <button type="button" className="meeting-mini-btn danger" onClick={leave} title={t('meeting.leave')}>
            <PhoneOff size={15} />
          </button>
        </div>
      )}
      <div className="meeting-host-frame">
        <JitsiMeeting
          key={active.key}
          room={active.room}
          user={{ name: active.name }}
          audioMuted={active.audioMuted}
          videoMuted={active.videoMuted}
          getToken={() => getJitsiToken(active.room)}
          onJoined={handleJoined}
          onParticipants={handleParticipants}
          onClose={leave}
          onBack={() => {
            leave();
            navigate('/conference');
          }}
        />
      </div>
    </div>
  );
}
