import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ClipboardList, Clock, GraduationCap, MapPin, UserRound, Users, X } from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import { usePreferences } from '@/context/preferences';
import { getManagedDepartment, getSessionUser, hasPermission } from '@/services/authService';
import {
  ASSIGNMENTS_UPDATED_EVENT,
  canViewAllAssignments,
  getUnseenAssignments,
  loadAssignments,
  markAssignmentsSeen,
} from '@/services/assignmentService';
import { PREFS_UPDATED_EVENT } from '@/services/prefsService';
import { loadScheduleEvents, SCHEDULE_UPDATED_EVENT, setScheduleEvent } from '@/services/scheduleService';
import { formatAssignmentTime, formatDate, weekdayName } from '@/utils/format';
import './SchedulePage.css';

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const SHIFTS = ['morning', 'afternoon', 'night'];
const SHIFT_START = { morning: 5, afternoon: 13, night: 21 };
const SHIFT_HOURS = 8;
const SHIFT_MINUTES = SHIFT_HOURS * 60;
const DAY_MINUTES = 24 * 60;

// Buổi chứa một giờ 'HH:MM'
function shiftOf(time) {
  if (time < '05:00') return { shift: 'night', dayOffset: -1 };
  if (time < '13:00') return { shift: 'morning', dayOffset: 0 };
  if (time < '21:00') return { shift: 'afternoon', dayOffset: 0 };
  return { shift: 'night', dayOffset: 0 };
}

const pad2 = (n) => String(n).padStart(2, '0');
const timeOf = (date) => `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;

function addDays(date, count) {
  const d = new Date(date);
  d.setDate(d.getDate() + count);
  return d;
}

// Vị trí của một thời điểm trên lịch
function shiftPosition(date) {
  const { shift, dayOffset } = shiftOf(timeOf(date));
  const minutes = date.getHours() * 60 + date.getMinutes() + (dayOffset ? DAY_MINUTES : 0);
  return {
    shift,
    rowKey: formatDateKey(addDays(date, dayOffset)),
    ratio: (minutes - SHIFT_START[shift] * 60) / SHIFT_MINUTES,
  };
}

const BAR_HEIGHT = 42;
const BAR_GAP = 6;
const TRACK_PADDING = 9;

const CARD_WIDTH = 300;
const CARD_ROOM = 200;
const CARD_MARGIN = 12;

const KIND_ICONS = { teaching: GraduationCap, meeting: Users, other: ClipboardList };

// Thứ trong tuần
const weekdayIndex = (i) => (i + 1) % 7;

const BAR_PALETTE = ['#FF8A3D', '#2D9CDB', '#27AE60', '#9B6BDE', '#EB5757', '#219EBC', '#F2994A', '#5AC8A8'];

function colorForTitle(title) {
  let hash = 0;
  for (let i = 0; i < title.length; i++) hash = title.charCodeAt(i) + ((hash << 5) - hash);
  return BAR_PALETTE[Math.abs(hash) % BAR_PALETTE.length];
}

const STATE_DATE = /^\d{4}-\d{2}-\d{2}$/;

function startOfWeek(date) {
  const d = new Date(date);
  const day = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - day);
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDateShort(date) {
  return `${date.getDate()}/${date.getMonth() + 1}`;
}

// 'HH:MM' -> số phút tính từ đầu ngày
function toMinutes(time) {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

// Xếp các mục trùng giờ
function layoutLanes(items) {
  const laneEnds = [];
  const placed = [...items]
    .sort((a, b) => a.start - b.start || a.end - b.end)
    .map((item) => {
      let lane = laneEnds.findIndex((end) => end <= item.start);
      if (lane === -1) lane = laneEnds.length;
      laneEnds[lane] = item.end;
      return { ...item, lane };
    });
  return { items: placed, lanes: Math.max(1, laneEnds.length) };
}

// Mô tả một phân công cho trình đọc màn hình
function assignmentSummary(a) {
  return `${a.task} · ${a.startTime} – ${a.endTime}${a.location ? ` · ${a.location}` : ''} · ${a.staffName}`;
}

// Tuần và buổi cần mở theo một ngày giờ
function viewFor(date, time) {
  const { shift, dayOffset } = shiftOf(time);
  return { week: startOfWeek(addDays(date, dayOffset)), shift };
}

// Chế độ xem ban đầu
function initialView(state) {
  const now = new Date();
  const date =
    typeof state?.date === 'string' && STATE_DATE.test(state.date) ? new Date(`${state.date}T00:00:00`) : null;
  if (!date || Number.isNaN(date.getTime())) return viewFor(now, timeOf(now));
  if (typeof state.startTime === 'string') return viewFor(date, state.startTime);
  return { week: startOfWeek(date), shift: shiftOf(timeOf(now)).shift };
}

// Biểu tượng buổi sáng
function SunriseIcon() {
  const clip = useId();
  return (
    <svg className="shift-icon shift-icon-morning" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={clip}>
          <rect x="0" y="0" width="24" height="16.5" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <g className="shift-rise">
          <g className="shift-rays">
            <line x1="12" y1="5" x2="12" y2="7.5" />
            <line x1="5.6" y1="9.6" x2="7.4" y2="11.1" />
            <line x1="18.4" y1="9.6" x2="16.6" y2="11.1" />
          </g>
          <circle className="shift-body" cx="12" cy="16.5" r="5" />
        </g>
      </g>
      <line className="shift-horizon" x1="3" y1="16.5" x2="21" y2="16.5" />
      <line className="shift-horizon soft" x1="7" y1="20" x2="17" y2="20" />
    </svg>
  );
}

// Biểu tượng buổi trưa
function SunIcon() {
  return (
    <svg className="shift-icon shift-icon-afternoon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <g className="shift-rays spin">
        {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
          <line key={deg} x1="12" y1="2.2" x2="12" y2="4.6" transform={`rotate(${deg} 12 12)`} />
        ))}
      </g>
      <circle className="shift-body glow" cx="12" cy="12" r="4.6" />
    </svg>
  );
}

// Biểu tượng buổi tối
function MoonIcon() {
  return (
    <svg className="shift-icon shift-icon-night" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path className="shift-body shift-moon sway" d="M11.5 3.5a6.5 6.5 0 0 0 8.4 9.6A8.5 8.5 0 1 1 11.5 3.5z" />
      <path className="shift-star one" d="M18.5 2.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" />
      <circle className="shift-star two" cx="21.2" cy="9" r="1.1" />
    </svg>
  );
}

const SHIFT_ICONS = { morning: SunriseIcon, afternoon: SunIcon, night: MoonIcon };

function formatDayOf(dateKey) {
  const day = `${dateKey}T00:00:00`;
  return `${weekdayName(day)} ${formatDate(day)}`;
}

function SchedulePage() {
  const { t } = usePreferences();
  const location = useLocation();
  const navigate = useNavigate();
  const [myStaffId] = useState(() => getSessionUser().staffId);
  const [initial] = useState(() => initialView(location.state));
  const [weekStart, setWeekStart] = useState(initial.week);
  const [shift, setShift] = useState(initial.shift);
  const [events, setEvents] = useState(loadScheduleEvents);
  const [assignments, setAssignments] = useState(loadAssignments);
  const [activeCell, setActiveCell] = useState(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [saveFailed, setSaveFailed] = useState(false);
  const canManage = hasPermission('schedule.manage') && getManagedDepartment() === null;
  const [canViewAll] = useState(canViewAllAssignments);
  const [scopeChoice, setScope] = useState(canViewAll ? 'all' : 'mine');
  const scope = canViewAll || !myStaffId ? scopeChoice : 'mine';
  const [seenLocation, setSeenLocation] = useState(location.key);
  if (seenLocation !== location.key) {
    setSeenLocation(location.key);
    const date = location.state?.date;
    const target = typeof date === 'string' && STATE_DATE.test(date) ? new Date(`${date}T00:00:00`) : null;
    if (target && !Number.isNaN(target.getTime())) {
      if (typeof location.state.startTime === 'string') {
        const view = viewFor(target, location.state.startTime);
        setWeekStart(view.week);
        setShift(view.shift);
      } else {
        setWeekStart(startOfWeek(target));
      }
    }
  }
  const [fresh, setFresh] = useState(() => getUnseenAssignments(myStaffId));
  const [hoverCard, setHoverCard] = useState(null);
  const timelineRef = useRef(null);

  useEffect(() => {
    const refreshEvents = () => setEvents(loadScheduleEvents());
    const refreshAssignments = () => setAssignments(loadAssignments());
    // Lấy phân công mới
    const collectFresh = () => {
      const unseen = getUnseenAssignments(myStaffId);
      if (!unseen.length) return;
      setFresh((prev) => [...prev.filter((a) => !unseen.some((u) => u.id === a.id)), ...unseen]);
      markAssignmentsSeen(myStaffId);
    };
    markAssignmentsSeen(myStaffId);
    window.addEventListener(SCHEDULE_UPDATED_EVENT, refreshEvents);
    window.addEventListener(ASSIGNMENTS_UPDATED_EVENT, refreshAssignments);
    window.addEventListener(ASSIGNMENTS_UPDATED_EVENT, collectFresh);
    window.addEventListener(PREFS_UPDATED_EVENT, collectFresh);
    return () => {
      window.removeEventListener(SCHEDULE_UPDATED_EVENT, refreshEvents);
      window.removeEventListener(ASSIGNMENTS_UPDATED_EVENT, refreshAssignments);
      window.removeEventListener(ASSIGNMENTS_UPDATED_EVENT, collectFresh);
      window.removeEventListener(PREFS_UPDATED_EVENT, collectFresh);
    };
  }, [myStaffId]);

  const currentShift = shiftOf(timeOf(new Date())).shift;
  const ShiftIcon = SHIFT_ICONS[shift];

  const hours = useMemo(() => Array.from({ length: SHIFT_HOURS }, (_, i) => (SHIFT_START[shift] + i) % 24), [shift]);

  const days = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(weekStart);
      d.setDate(d.getDate() + i);
      return d;
    });
  }, [weekStart]);

  useEffect(() => {
    const el = timelineRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    const track = el.querySelector('.timeline-hours-track');
    if (!track) return;
    const pos = shiftPosition(new Date());
    const inWeek = Array.from({ length: 7 }, (_, i) => formatDateKey(addDays(weekStart, i))).includes(pos.rowKey);
    const ratio = pos.shift === shift && inWeek ? pos.ratio : 0;
    el.scrollLeft = Math.max(0, track.offsetWidth * (ratio - 0.25));
  }, [shift, weekStart]);

  const today = formatDateKey(new Date());

  const shownAssignments = useMemo(
    () =>
      assignments
        .filter((a) => a.startTime && a.endTime)
        .filter((a) => scope === 'all' || a.staffIds.includes(myStaffId))
        .map((a) => ({ ...a, start: toMinutes(a.startTime), end: toMinutes(a.endTime) })),
    [assignments, scope, myStaffId]
  );

  const freshItems = fresh.map((f) => assignments.find((a) => a.id === f.id)).filter(Boolean);
  const freshIds = new Set(freshItems.map((a) => a.id));

  // Hiện thẻ chi tiết
  const showCard = (e, detail) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const left = Math.max(CARD_MARGIN, Math.min(rect.left, window.innerWidth - CARD_WIDTH - CARD_MARGIN));
    const style =
      rect.bottom + CARD_ROOM < window.innerHeight
        ? { left, top: rect.bottom + 8 }
        : { left, bottom: window.innerHeight - rect.top + 8 };
    setHoverCard({ ...detail, style });
  };

  const hideCard = () => setHoverCard(null);

  // Sự kiện hiện thẻ chi tiết
  const cardHandlers = (detail) => ({
    onMouseEnter: (e) => showCard(e, detail),
    onMouseLeave: hideCard,
    onFocus: (e) => showCard(e, detail),
    onBlur: hideCard,
  });

  const openCell = (date, hour) => {
    if (!canManage) return;
    hideCard();
    setSaveFailed(false);
    const key = `${formatDateKey(date)}_${hour}`;
    setActiveCell({ key, date, hour });
    setDraftTitle(events[key]?.title || '');
  };

  const closeModal = () => {
    setActiveCell(null);
    setDraftTitle('');
  };

  // Lưu sự kiện
  const writeEvent = async (title) => {
    if (!activeCell) return;
    try {
      await setScheduleEvent(activeCell.key, title);
      closeModal();
    } catch {
      setSaveFailed(true);
    }
  };

  const saveEvent = () => writeEvent(draftTitle);

  const deleteEvent = () => writeEvent('');

  const goPrevWeek = () => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() - 7);
    setWeekStart(d);
  };

  const goNextWeek = () => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + 7);
    setWeekStart(d);
  };

  // Về tuần và buổi hiện tại
  const goToday = () => {
    const view = initialView(null);
    setWeekStart(view.week);
    setShift(view.shift);
  };

  // Chuyển tới tuần và buổi có phân công đó
  const goToAssignment = (a) => {
    const view = viewFor(new Date(`${a.date}T00:00:00`), a.startTime);
    setWeekStart(view.week);
    setShift(view.shift);
  };

  // Mở chi tiết phân công
  const openAssignment = (a) => navigate('/assignments', { state: { date: a.date } });

  const dayItems = useMemo(() => {
    return [...days, addDays(days[6], 1)].map((d) => {
      const dateKey = formatDateKey(d);
      const items = [];
      let current = null;
      HOURS.forEach((h) => {
        const key = `${dateKey}_${h}`;
        const ev = events[key];
        if (ev && current && current.title === ev.title) {
          current.end += 60;
        } else {
          if (current) items.push(current);
          current = ev ? { key, day: d, hour: h, title: ev.title, start: h * 60, end: (h + 1) * 60 } : null;
        }
      });
      if (current) items.push(current);
      shownAssignments
        .filter((a) => a.date === dateKey)
        .forEach((a) =>
          items.push({ key: `assignment-${a.id}`, assignment: a, title: a.task, start: a.start, end: a.end })
        );
      return items.map((item) => ({ ...item, dateKey, full: { start: item.start, end: item.end } }));
    });
  }, [days, events, shownAssignments]);

  const shiftRows = useMemo(() => {
    const inShift = (i, s) => {
      const from = SHIFT_START[s] * 60;
      const to = from + SHIFT_MINUTES;
      const nextDay = dayItems[i + 1].map((item) => ({
        ...item,
        start: item.start + DAY_MINUTES,
        end: item.end + DAY_MINUTES,
      }));
      return [...dayItems[i], ...nextDay]
        .filter((item) => item.start < to && item.end > from)
        .map((item) => ({
          ...item,
          start: Math.max(item.start, from) - from,
          end: Math.min(item.end, to) - from,
          cutStart: item.start < from,
          cutEnd: item.end > to,
        }));
    };
    return Object.fromEntries(SHIFTS.map((s) => [s, days.map((_, i) => inShift(i, s))]));
  }, [days, dayItems]);

  const dayRows = useMemo(() => shiftRows[shift].map(layoutLanes), [shiftRows, shift]);

  const shiftCounts = useMemo(
    () => Object.fromEntries(SHIFTS.map((s) => [s, shiftRows[s].reduce((sum, row) => sum + row.length, 0)])),
    [shiftRows]
  );

  return (
    <MainLayout>
      <div className="schedule-header">
        <h1 className="visually-hidden">{t('schedule.title')}</h1>
        <div className="schedule-controls">
          <button className="schedule-btn" onClick={goPrevWeek}>
            ‹
          </button>
          <button className="schedule-btn schedule-today" onClick={goToday}>
            {t('schedule.today')}
          </button>
          <button className="schedule-btn" onClick={goNextWeek}>
            ›
          </button>
          <span className="schedule-range">
            {formatDateShort(days[0])} - {formatDateShort(days[6])}
          </span>
          <div className="schedule-filters">
            <div className="schedule-view-tabs" role="group" aria-label={t('schedule.half')}>
              {SHIFTS.map((value) => {
                const Icon = SHIFT_ICONS[value];
                return (
                  <button
                    key={value}
                    className={`schedule-view-tab shift-tab shift-${value} ${shift === value ? 'active' : ''}`}
                    aria-pressed={shift === value}
                    onClick={() => setShift(value)}
                    title={currentShift === value ? t('schedule.shiftNow') : undefined}
                  >
                    <Icon />
                    {t(`schedule.shift.${value}`)}
                    <span className="schedule-half-range">
                      {SHIFT_START[value]}–{(SHIFT_START[value] + SHIFT_HOURS) % 24}h
                    </span>
                    {shiftCounts[value] > 0 && <span className="schedule-half-count">{shiftCounts[value]}</span>}
                  </button>
                );
              })}
            </div>
            {myStaffId && canViewAll && (
              <div className="schedule-view-tabs" role="group" aria-label={t('schedule.scope')}>
                {['mine', 'all'].map((value) => (
                  <button
                    key={value}
                    className={`schedule-view-tab ${scope === value ? 'active' : ''}`}
                    aria-pressed={scope === value}
                    onClick={() => setScope(value)}
                  >
                    {t(`schedule.scope.${value}`)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {freshItems.length > 0 && (
        <div className="schedule-new" role="status">
          <div className="schedule-new-head">
            <span>{t('schedule.newAssignments', { count: freshItems.length })}</span>
            <button className="schedule-new-close" onClick={() => setFresh([])} title={t('common.close')}>
              <X size={16} />
            </button>
          </div>
          {freshItems.map((a) => (
            <button key={a.id} className="schedule-new-item" onClick={() => goToAssignment(a)}>
              <span className={`schedule-kind-dot kind-${a.kind}`} />
              <span className="schedule-new-task">{a.task}</span>
              <span className="schedule-new-when">{formatAssignmentTime(a)}</span>
            </button>
          ))}
        </div>
      )}

      <div className="timeline-wrapper" ref={timelineRef}>
        <div className={`timeline-hours-header shift-${shift}`}>
          <div
            className="timeline-day-col-spacer timeline-corner"
            title={currentShift === shift ? t('schedule.shiftNow') : t(`schedule.shift.${shift}`)}
          >
            <ShiftIcon />
            <span className="timeline-corner-label">{t(`schedule.shift.${shift}`)}</span>
          </div>
          <div className="timeline-hours-track">
            {hours.map((h) => (
              <div key={h} className="timeline-hour-label">
                {h}:00
              </div>
            ))}
          </div>
        </div>

        <div className="timeline-body">
          {days.map((d, i) => {
            const isToday = formatDateKey(d) === today;
            const { items, lanes } = dayRows[i];
            return (
              <div key={i} className={`timeline-row ${isToday ? 'timeline-row-today' : ''}`}>
                <div className="timeline-day-col">
                  <span className="timeline-day-name">{t(`weekday.${weekdayIndex(i)}`)}</span>
                  <span className="timeline-day-date">{formatDateShort(d)}</span>
                </div>
                <div
                  className="timeline-track"
                  style={{ minHeight: TRACK_PADDING * 2 + lanes * BAR_HEIGHT + (lanes - 1) * BAR_GAP }}
                >
                  {hours.map((h, idx) => (
                    <div
                      key={h}
                      className="timeline-grid-cell"
                      onClick={() => openCell(SHIFT_START[shift] + idx >= 24 ? addDays(d, 1) : d, h)}
                    />
                  ))}
                  {items.map((item) => {
                    const a = item.assignment;
                    const Icon = a && KIND_ICONS[a.kind];
                    const place = {
                      left: `calc(${(item.start / SHIFT_MINUTES) * 100}% + 2px)`,
                      width: `calc(${((item.end - item.start) / SHIFT_MINUTES) * 100}% - 4px)`,
                      top: TRACK_PADDING + item.lane * (BAR_HEIGHT + BAR_GAP),
                    };
                    const cut = `${item.cutStart ? 'cut-start' : ''} ${item.cutEnd ? 'cut-end' : ''}`;
                    return a ? (
                      <button
                        key={item.key}
                        className={`timeline-bar is-assignment kind-${a.kind} ${cut} ${freshIds.has(a.id) ? 'is-new' : ''}`}
                        style={place}
                        onClick={() => openAssignment(a)}
                        aria-label={assignmentSummary(a)}
                        {...cardHandlers({ assignment: a })}
                      >
                        <span className="timeline-bar-avatar">
                          <Icon size={13} />
                        </span>
                        <span className="timeline-bar-title">{a.task}</span>
                      </button>
                    ) : (
                      <button
                        key={item.key}
                        className={`timeline-bar ${cut}`}
                        style={{ ...place, backgroundColor: colorForTitle(item.title) }}
                        onClick={() => openCell(item.day, item.hour)}
                        {...cardHandlers({ event: { title: item.title, date: item.dateKey, ...item.full } })}
                      >
                        <span className="timeline-bar-avatar">{item.title.trim().charAt(0).toUpperCase()}</span>
                        <span className="timeline-bar-title">{item.title}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {hoverCard?.assignment && (
        <div className={`schedule-card kind-${hoverCard.assignment.kind}`} style={hoverCard.style} role="tooltip">
          <span className="schedule-card-kind">
            <span className="schedule-kind-dot" />
            {t(`assign.kind.${hoverCard.assignment.kind}`)}
          </span>
          <strong className="schedule-card-title">{hoverCard.assignment.task}</strong>
          <span className="schedule-card-row">
            <Clock size={15} />
            {formatDayOf(hoverCard.assignment.date)} · {hoverCard.assignment.startTime} – {hoverCard.assignment.endTime}
          </span>
          {hoverCard.assignment.location && (
            <span className="schedule-card-row">
              <MapPin size={15} />
              {hoverCard.assignment.location}
            </span>
          )}
          <span className="schedule-card-row">
            <UserRound size={15} />
            {hoverCard.assignment.staffName}
          </span>
        </div>
      )}

      {hoverCard?.event && (
        <div className="schedule-card" style={hoverCard.style} role="tooltip">
          <strong className="schedule-card-title">{hoverCard.event.title}</strong>
          <span className="schedule-card-row">
            <Clock size={15} />
            {formatDayOf(hoverCard.event.date)} · {hoverCard.event.start / 60}:00 – {hoverCard.event.end / 60}:00
          </span>
        </div>
      )}

      {activeCell && (
        <div className="schedule-modal-overlay" onClick={closeModal}>
          <div className="schedule-modal" onClick={(e) => e.stopPropagation()}>
            <h3>
              {t(`weekdayShort.${activeCell.date.getDay()}`)} {formatDateShort(activeCell.date)} · {activeCell.hour}:00
            </h3>
            <input
              autoComplete="off"
              type="text"
              autoFocus
              placeholder={t('schedule.placeholder')}
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && saveEvent()}
            />
            {saveFailed && <p className="schedule-error">{t('common.saveFailed')}</p>}
            <div className="schedule-modal-actions">
              {events[activeCell.key] && (
                <button className="schedule-btn danger" onClick={deleteEvent}>
                  {t('common.delete')}
                </button>
              )}
              <button className="schedule-btn" onClick={closeModal}>
                {t('common.cancel')}
              </button>
              <button className="schedule-btn primary" onClick={saveEvent}>
                {t('common.save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </MainLayout>
  );
}

export default SchedulePage;
