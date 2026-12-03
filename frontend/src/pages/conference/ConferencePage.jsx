import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Keyboard,
  Lock,
  Search,
  Trash2,
  UserRound,
  Video,
  X,
} from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import Avatar from '@/components/common/Avatar';
import Toast from '@/components/common/Toast';
import { useToast } from '@/hooks/useToast';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { usePreferences } from '@/context/preferences';
import { getCurrentUser } from '@/utils/currentUser';
import { copyText } from '@/utils/clipboard';
import { formatClock, formatDate, formatDayTitle, weekdayShort } from '@/utils/format';
import { loadStaff, STAFF_UPDATED_EVENT } from '@/services/staffService';
import { hasPermission } from '@/services/authService';
import { getChatId } from '@/services/chatService';

import {
  CONF_UPDATED_EVENT,
  createRoom,
  deleteRoom,
  fetchRoomByCode,
  getRoomEndTime,
  getRoomStatus,
  getRoomsForUser,
  getUnseenInvites,
  indexRoomPeople,
  isMe,
  isNeverStarted,
  markInvitesSeen,
} from '@/services/conferenceService';
import { getDepartmentName } from '@/utils/labels';
import { useDepartments } from '@/hooks/useDepartments';
import './ConferencePage.css';

const DURATIONS = [15, 30, 45, 60, 90, 120];

function pad(n) {
  return String(n).padStart(2, '0');
}

function startOfDay(value) {
  const d = new Date(value);
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDays(date, count) {
  const d = new Date(date);
  d.setDate(d.getDate() + count);
  return d;
}

// Khóa ngày dạng YYYY-MM-DD
function dayKey(value) {
  const d = new Date(value);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Các ngày trong tuần đang xem
function weekOf(date) {
  const monday = addDays(startOfDay(date), -((new Date(date).getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

// Nút "Cuộc họp mới"
function VideoPlusIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2" y="6" width="14" height="12" rx="2" />
      <path d="m16 10.5 5.2-3a.5.5 0 0 1 .8.4v8.2a.5.5 0 0 1-.8.4L16 13.5" />
      <path d="M9 9.5v5M6.5 12h5" />
    </svg>
  );
}

function NewMeetingMenu({ onInstant, onSchedule, canSchedule, creating, centered = false }) {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = (action) => () => {
    setOpen(false);
    action();
  };

  return (
    <div className={`conf-new ${centered ? 'centered' : ''}`} ref={wrapRef}>
      <button
        type="button"
        className="conf-new-btn"
        onClick={() => setOpen((v) => !v)}
        disabled={creating}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <VideoPlusIcon /> {t('conf.newMeeting')}
      </button>
      {open && (
        <div className="conf-new-menu" role="menu">
          <button type="button" role="menuitem" onClick={pick(onInstant)}>
            <Video size={20} /> {t('conf.startInstant')}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={pick(onSchedule)}
            disabled={!canSchedule}
            title={canSchedule ? undefined : t('conf.noSchedulePermission')}
          >
            <CalendarPlus size={20} /> {t('conf.schedule')}
          </button>
        </div>
      )}
    </div>
  );
}

// Hình minh họa ngày trống
function EmptyDayArt() {
  return (
    <svg className="conf-empty-art" viewBox="0 0 320 190" aria-hidden="true" focusable="false">
      <g className="art-line">
        <rect className="art-fill-plum" x="34" y="40" width="88" height="104" rx="8" />
        <path className="art-fill-ochre" d="M34 64V48a8 8 0 0 1 8-8h72a8 8 0 0 1 8 8v16z" />
        <path d="M58 32v16M98 32v16" />
        {[0, 1, 2].map((r) =>
          [0, 1, 2].map((c) => (
            <rect
              key={`${r}-${c}`}
              className={r === 1 && c === 2 ? 'art-fill-green' : 'art-fill-paper'}
              x={48 + c * 22}
              y={78 + r * 20}
              width="14"
              height="12"
              rx="2"
            />
          ))
        )}
        <rect className="art-fill-green-soft" x="146" y="30" width="122" height="88" rx="10" />
        <circle className="art-fill-paper" cx="207" cy="64" r="13" />
        <path className="art-fill-paper" d="M184 104c2-13 11-20 23-20s21 7 23 20" />
        <path d="M207 118v40M182 160h50" />
        <path className="art-fill-paper" d="M246 140h34v26a10 10 0 0 1-10 10h-14a10 10 0 0 1-10-10z" />
        <path d="M280 146h5a7 7 0 0 1 0 14h-5" />
        <path d="M256 128c-4-6 4-8 0-14M268 128c-4-6 4-8 0-14" />
        <path d="M14 176h292" />
      </g>
      <circle className="art-dot" cx="292" cy="34" r="8" />
    </svg>
  );
}

// Giờ lên lịch mặc định
function defaultScheduleForm() {
  const start = new Date(Date.now() + 60 * 60000);
  start.setMinutes(start.getMinutes() < 30 ? 30 : 60, 0, 0);
  return {
    title: '',
    date: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
    time: `${pad(start.getHours())}:${pad(start.getMinutes())}`,
    durationMin: 60,
    description: '',
    participants: [],
    isPrivate: false,
    departments: [],
  };
}

function StatusBadge({ status, startTime, now }) {
  const { t } = usePreferences();
  if (status === 'live') {
    return (
      <span className="conf-badge live">
        <span className="conf-live-dot" /> {t('conf.status.live')}
      </span>
    );
  }
  if (status === 'ended') return <span className="conf-badge ended">{t('conf.status.ended')}</span>;
  const minutes = Math.ceil((new Date(startTime).getTime() - now) / 60000);
  if (minutes <= 15) {
    return <span className="conf-badge soon">{t('conf.status.startsIn', { count: minutes })}</span>;
  }
  return <span className="conf-badge upcoming">{t('conf.status.upcoming')}</span>;
}

// Khóa i18n của lỗi tạo / vào phòng
function roomErrorKey(err, forbiddenKey) {
  if (err?.code === 'forbidden') return forbiddenKey;
  if (err?.code === 'too_many_participants') return 'conf.tooManyParticipants';
  if (err?.code === 'rate_limited') return 'common.rateLimited';
  return 'conf.saveFailed';
}

function ConferencePage() {
  const navigate = useNavigate();
  const { t } = usePreferences();
  const [user] = useState(getCurrentUser);
  const canSchedule = hasPermission('conference.create');
  const [staff, setStaff] = useState(loadStaff);
  const departments = useDepartments();
  const [rooms, setRooms] = useState(() => getRoomsForUser(getCurrentUser()));
  const [now, setNow] = useState(() => Date.now());
  const [day, setDay] = useState(() => startOfDay(Date.now()));
  const datePickerRef = useRef(null);
  const [joinCode, setJoinCode] = useState('');
  const [joinErrorKey, setJoinErrorKey] = useState('');
  const [showSchedule, setShowSchedule] = useState(false);
  const [form, setForm] = useState(defaultScheduleForm);
  const [formErrorKey, setFormErrorKey] = useState('');
  const [peopleSearch, setPeopleSearch] = useState('');
  const [copiedCode, setCopiedCode] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [toast, showToast] = useToast();
  const [creating, runCreate] = useSubmitLock();

  useEffect(() => {
    const refreshRooms = () => setRooms(getRoomsForUser(getCurrentUser()));
    const refreshStaff = () => setStaff(loadStaff());
    const refreshAll = () => {
      refreshRooms();
      refreshStaff();
    };
    const timer = setInterval(() => setNow(Date.now()), 30000);
    window.addEventListener(CONF_UPDATED_EVENT, refreshRooms);
    window.addEventListener(STAFF_UPDATED_EVENT, refreshStaff);
    window.addEventListener('storage', refreshAll);
    return () => {
      clearInterval(timer);
      window.removeEventListener(CONF_UPDATED_EVENT, refreshRooms);
      window.removeEventListener(STAFF_UPDATED_EVENT, refreshStaff);
      window.removeEventListener('storage', refreshAll);
    };
  }, []);

  useEffect(() => {
    markInvitesSeen(getUnseenInvites(getCurrentUser()).map((r) => r.id));
  }, [rooms]);

  const staffById = useMemo(() => indexRoomPeople(staff), [staff]);

  const roomList = useMemo(() => rooms.map((r) => ({ ...r, status: getRoomStatus(r, now) })), [rooms, now]);
  const todayKey = dayKey(now);
  const selectedKey = dayKey(day);
  const isToday = selectedKey === todayKey;
  const week = useMemo(() => weekOf(day), [day]);
  const busyDays = useMemo(() => new Set(roomList.map((r) => dayKey(r.startTime))), [roomList]);
  const dayRooms = roomList
    .filter((r) => dayKey(r.startTime) === selectedKey || (isToday && r.status === 'live'))
    .sort((a, b) => new Date(a.startTime) - new Date(b.startTime));
  const nextRoom = roomList
    .filter((r) => r.status !== 'ended' && startOfDay(r.startTime) > day)
    .sort((a, b) => new Date(a.startTime) - new Date(b.startTime))[0];

  const candidates = useMemo(() => {
    const keyword = peopleSearch.trim().toLowerCase();
    return staff
      .filter((p) => getChatId(p) && !isMe(p, user))
      .filter(
        (p) => !keyword || `${p.name} ${p.extension} ${getDepartmentName(p.department)}`.toLowerCase().includes(keyword)
      );
  }, [staff, peopleSearch, user]);

  // Chủ phòng và người được mời
  const peopleOf = (room) => {
    const seen = new Set();
    return [room.hostExt, ...room.participants]
      .map(
        (ext) =>
          staffById[ext] || {
            id: `ext-${ext}`,
            extension: ext,
            name: ext === room.hostExt ? room.hostName : t('conf.extensionName', { ext }),
          }
      )
      .filter((p) => !seen.has(p.id) && seen.add(p.id));
  };

  const startInstant = () =>
    runCreate(async () => {
      try {
        const room = await createRoom({
          title: t('conf.instantTitle', { name: user.name }),
          hostName: user.name,
          instant: true,
        });
        navigate(`/conference/${room.code}`);
      } catch (err) {
        showToast(t(roomErrorKey(err, 'conf.noJoinPermission')));
      }
    });

  // Vào phòng bằng mã
  const handleJoin = async (e) => {
    e.preventDefault();
    const code = joinCode.trim().replace(/\/+$/, '').split('/').pop();
    let room = null;
    try {
      room = await fetchRoomByCode(code);
    } catch (err) {
      setJoinErrorKey(roomErrorKey(err, 'conf.noJoinPermission'));
      return;
    }
    if (!room) {
      setJoinErrorKey('conf.joinNotFound');
      return;
    }
    navigate(`/conference/${room.code}`);
  };

  const copyLink = async (code) => {
    const ok = await copyText(`${window.location.origin}/conference/${code}`);
    if (ok) {
      setCopiedCode(code);
      setTimeout(() => setCopiedCode((c) => (c === code ? null : c)), 2000);
    } else {
      showToast(t('common.copyFailed'));
    }
  };

  // Biểu tượng lịch cạnh ngày
  const openDatePicker = () => {
    const input = datePickerRef.current;
    if (!input) return;
    try {
      input.showPicker();
    } catch {
      input.focus();
      input.click();
    }
  };

  const openSchedule = () => {
    setForm(defaultScheduleForm());
    setFormErrorKey('');
    setPeopleSearch('');
    setShowSchedule(true);
  };

  const toggleParticipant = (ext) => {
    setForm((f) => ({
      ...f,
      participants: f.participants.includes(ext) ? f.participants.filter((x) => x !== ext) : [...f.participants, ext],
    }));
  };

  const toggleDepartment = (id) => {
    setForm((f) => ({
      ...f,
      departments: f.departments.includes(id) ? f.departments.filter((x) => x !== id) : [...f.departments, id],
    }));
  };

  const handleSchedule = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) {
      setFormErrorKey('conf.errorTitle');
      return;
    }
    const start = new Date(`${form.date}T${form.time}`);
    if (Number.isNaN(start.getTime())) {
      setFormErrorKey('conf.errorTime');
      return;
    }
    if (start.getTime() < Date.now() - 60000) {
      setFormErrorKey('conf.errorPast');
      return;
    }
    const saved = await runCreate(async () => {
      try {
        await createRoom({
          title: form.title,
          description: form.description.trim(),
          hostName: user.name,
          participants: form.participants,
          startTime: start.toISOString(),
          durationMin: Number(form.durationMin),
          isPrivate: form.isPrivate,
          departments: form.departments,
        });
        return true;
      } catch (err) {
        setFormErrorKey(roomErrorKey(err, 'conf.noSchedulePermission'));
        return false;
      }
    });
    if (!saved) return;
    setShowSchedule(false);
    setDay(startOfDay(start));
    showToast(t('conf.scheduledToast'));
  };

  const handleDelete = async (room) => {
    setConfirmDeleteId(null);
    try {
      await deleteRoom(room.id);
      showToast(t('conf.deletedToast', { title: room.title }));
    } catch {
      showToast(t('conf.saveFailed'));
    }
  };

  return (
    <MainLayout>
      <h1 className="visually-hidden">{t('conf.title')}</h1>

      <div className="conf-topbar">
        <form className="conf-join" onSubmit={handleJoin}>
          <label className="conf-join-input">
            <Keyboard size={20} aria-hidden="true" />
            <input
              autoComplete="off"
              value={joinCode}
              onChange={(e) => {
                setJoinCode(e.target.value);
                setJoinErrorKey('');
              }}
              placeholder={t('conf.joinPlaceholder')}
              aria-label={t('conf.joinPlaceholder')}
            />
            <button type="submit" className="conf-join-btn" disabled={!joinCode.trim()}>
              {t('common.join')}
            </button>
          </label>
        </form>
        <NewMeetingMenu
          onInstant={startInstant}
          onSchedule={openSchedule}
          canSchedule={canSchedule}
          creating={creating}
        />
      </div>
      {joinErrorKey && <p className="conf-join-error">{t(joinErrorKey)}</p>}

      <div className="conf-dayhead">
        <div className="conf-dayhead-title">
          <h2>{formatDayTitle(day)}</h2>
          <button
            type="button"
            className="conf-round-btn"
            onClick={openDatePicker}
            title={t('conf.pickDay')}
            aria-label={t('conf.pickDay')}
          >
            <CalendarDays size={20} />
          </button>
          <input
            ref={datePickerRef}
            type="date"
            className="conf-date-input"
            value={dayKey(day)}
            onChange={(e) => e.target.value && setDay(startOfDay(`${e.target.value}T00:00:00`))}
            tabIndex={-1}
            aria-hidden="true"
          />
        </div>
        <div className="conf-week">
          {!isToday && (
            <button type="button" className="conf-today-btn" onClick={() => setDay(startOfDay(now))}>
              {t('conf.today')}
            </button>
          )}
          <button
            type="button"
            className="conf-round-btn"
            onClick={() => setDay(addDays(day, -7))}
            title={t('conf.prevWeek')}
            aria-label={t('conf.prevWeek')}
          >
            <ChevronLeft size={20} />
          </button>
          {week.map((d) => {
            const key = dayKey(d);
            const selected = key === selectedKey;
            return (
              <button
                key={key}
                type="button"
                className={`conf-week-day ${selected ? 'selected' : ''} ${key === todayKey ? 'today' : ''}`}
                onClick={() => setDay(d)}
                aria-pressed={selected}
                aria-label={formatDayTitle(d)}
              >
                <span className="conf-week-name">{weekdayShort(d)}</span>
                <span className="conf-week-num">{d.getDate()}</span>
                {busyDays.has(key) && <span className="conf-week-dot" />}
              </button>
            );
          })}
          <button
            type="button"
            className="conf-round-btn"
            onClick={() => setDay(addDays(day, 7))}
            title={t('conf.nextWeek')}
            aria-label={t('conf.nextWeek')}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      </div>

      {dayRooms.length === 0 ? (
        <div className="conf-empty-day">
          <EmptyDayArt />
          <h3>{t(isToday ? 'conf.emptyToday' : 'conf.emptyDay')}</h3>
          <p>{t(canSchedule ? 'conf.emptyDayHint' : 'conf.emptyDayHintNoSchedule')}</p>
          <NewMeetingMenu
            onInstant={startInstant}
            onSchedule={openSchedule}
            canSchedule={canSchedule}
            creating={creating}
            centered
          />
          {nextRoom && (
            <button type="button" className="conf-next-link" onClick={() => setDay(startOfDay(nextRoom.startTime))}>
              {t('conf.nextMeeting', {
                when: `${weekdayShort(nextRoom.startTime)} ${formatDate(nextRoom.startTime)} · ${formatClock(nextRoom.startTime)}`,
                title: nextRoom.title,
              })}
              <ChevronRight size={16} />
            </button>
          )}
        </div>
      ) : (
        <div className="conf-room-list">
          {dayRooms.map((room) => {
            const people = peopleOf(room);
            const start = new Date(room.startTime);
            const end = new Date(start.getTime() + room.durationMin * 60000);
            const canDelete = user.isAdmin || room.hostExt === user.extension;
            const canEnter = room.status !== 'ended' || now < end.getTime();
            const closedAt = getRoomEndTime(room);
            let timeText = t('conf.startedAt', { time: formatClock(start) });
            if (isNeverStarted(room)) {
              timeText = t('conf.neverStarted', { time: formatClock(start) });
            } else if (closedAt) {
              const minutes = Math.max(1, Math.round((closedAt - start) / 60000));
              timeText = `${formatClock(start)} – ${formatClock(closedAt)} · ${t('common.minutes', { count: minutes })}`;
            }
            const otherDay = dayKey(start) !== selectedKey;
            return (
              <article key={room.id} className={`conf-room ${room.status}`}>
                <div className="conf-room-time">
                  <span className="conf-room-start">{formatClock(start)}</span>
                  {otherDay ? (
                    <span className="conf-room-end">{formatDate(start)}</span>
                  ) : (
                    !room.instant && <span className="conf-room-end">{formatClock(end)}</span>
                  )}
                </div>

                <div className="conf-room-main">
                  <div className="conf-room-title-row">
                    <h3 className="conf-room-title">{room.title}</h3>
                    <StatusBadge status={room.status} startTime={room.startTime} now={now} />
                    {room.private && (
                      <span
                        className="conf-badge private"
                        title={
                          room.departments?.length
                            ? t('conf.privateDepartments', { list: room.departments.map(getDepartmentName).join(', ') })
                            : t('conf.privateInvitedOnly')
                        }
                      >
                        <Lock size={12} /> {t('conf.privateBadge')}
                      </span>
                    )}
                  </div>
                  <div className="conf-room-meta">
                    <span>
                      <Clock size={14} /> {timeText}
                    </span>
                    <span>
                      <UserRound size={14} />{' '}
                      {t('conf.host', { name: room.hostExt === user.extension ? t('common.you') : room.hostName })}
                    </span>
                  </div>
                  {room.description && <p className="conf-room-desc">{room.description}</p>}
                  <div className="conf-room-footer">
                    <div className="conf-avatar-stack" title={people.map((p) => p.name).join(', ')}>
                      {people.slice(0, 5).map((p) => (
                        <Avatar key={p.id} name={p.name} extension={p.extension} size={28} />
                      ))}
                      {people.length > 5 && <span className="conf-avatar-more">+{people.length - 5}</span>}
                    </div>
                    <span className="conf-room-count">{t('common.people', { count: people.length })}</span>
                    <button className="conf-code" onClick={() => copyLink(room.code)} title={t('conf.copyLink')}>
                      {copiedCode === room.code ? <Check size={14} /> : <Copy size={14} />}
                      {copiedCode === room.code ? t('common.copied') : room.code}
                    </button>
                  </div>
                </div>

                <div className="conf-room-actions">
                  {canEnter && (
                    <button
                      className={`${room.status === 'live' ? 'primary-btn' : 'secondary-btn'} conf-join-room`}
                      onClick={() => navigate(`/conference/${room.code}`)}
                    >
                      <Video size={16} /> {room.status === 'live' ? t('common.join') : t('conf.enterRoom')}
                    </button>
                  )}
                  {canDelete && confirmDeleteId === room.id && (
                    <div className="conf-confirm">
                      <button className="link-btn danger" onClick={() => handleDelete(room)}>
                        {t('common.confirmDelete')}
                      </button>
                      <button className="link-btn" onClick={() => setConfirmDeleteId(null)}>
                        {t('common.cancel')}
                      </button>
                    </div>
                  )}
                  {canDelete && confirmDeleteId !== room.id && (
                    <button
                      className="conf-icon-btn danger"
                      onClick={() => setConfirmDeleteId(room.id)}
                      title={t('conf.delete')}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {showSchedule && (
        <div className="modal-overlay" onClick={() => setShowSchedule(false)}>
          <form className="conf-modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSchedule}>
            <div className="conf-modal-header">
              <h3>{t('conf.scheduleTitle')}</h3>
              <button
                type="button"
                className="conf-icon-btn"
                onClick={() => setShowSchedule(false)}
                title={t('common.close')}
              >
                <X size={18} />
              </button>
            </div>

            <label className="conf-field">
              <span>{t('conf.field.title')}</span>
              <input
                autoComplete="off"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                autoFocus
              />
            </label>

            <div className="conf-field-row">
              <label className="conf-field">
                <span>{t('conf.field.date')}</span>
                <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
              </label>
              <label className="conf-field">
                <span>{t('conf.field.start')}</span>
                <input type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} />
              </label>
              <label className="conf-field">
                <span>{t('conf.field.duration')}</span>
                <select
                  value={form.durationMin}
                  onChange={(e) => setForm({ ...form, durationMin: Number(e.target.value) })}
                >
                  {DURATIONS.map((d) => (
                    <option key={d} value={d}>
                      {t('common.minutes', { count: d })}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="conf-field">
              <span>{t('conf.field.description')}</span>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </label>

            <div className="conf-field">
              <span>{t('conf.field.participants', { count: form.participants.length })}</span>
              <label className="conf-people-search">
                <Search size={15} />
                <input
                  autoComplete="off"
                  value={peopleSearch}
                  onChange={(e) => setPeopleSearch(e.target.value)}
                  placeholder={t('common.search')}
                />
              </label>
              <div className="conf-people-list">
                {candidates.length === 0 && <p className="conf-people-empty">{t('notiAdmin.noStaffFound')}</p>}
                {candidates.map((p) => {
                  const checked = form.participants.includes(getChatId(p));
                  return (
                    <label key={p.id} className={`conf-people-item ${checked ? 'checked' : ''}`}>
                      <input type="checkbox" checked={checked} onChange={() => toggleParticipant(getChatId(p))} />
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
            </div>

            <div className="conf-field">
              <span>{t('conf.access.title')}</span>
              <label className="conf-option">
                <input type="radio" checked={!form.isPrivate} onChange={() => setForm({ ...form, isPrivate: false })} />
                <span>
                  <strong>{t('conf.access.open')}</strong>
                  <small>{t('conf.access.openDesc')}</small>
                </span>
              </label>
              <label className="conf-option">
                <input type="radio" checked={form.isPrivate} onChange={() => setForm({ ...form, isPrivate: true })} />
                <span>
                  <strong>
                    <Lock size={13} /> {t('conf.access.private')}
                  </strong>
                  <small>{t('conf.access.privateDesc')}</small>
                </span>
              </label>
              {form.isPrivate && (
                <div className="conf-people-list conf-dept-list">
                  {departments.map((d) => {
                    const checked = form.departments.includes(d.id);
                    return (
                      <label key={d.id} className={`conf-people-item ${checked ? 'checked' : ''}`}>
                        <input type="checkbox" checked={checked} onChange={() => toggleDepartment(d.id)} />
                        <span className="conf-people-name">{d.name}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {formErrorKey && <p className="conf-form-error">{t(formErrorKey)}</p>}

            <div className="modal-actions">
              <button type="button" className="secondary-btn" onClick={() => setShowSchedule(false)}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="primary-btn" disabled={creating}>
                {t('conf.scheduleSubmit')}
              </button>
            </div>
          </form>
        </div>
      )}

      <Toast message={toast} />
    </MainLayout>
  );
}

export default ConferencePage;
