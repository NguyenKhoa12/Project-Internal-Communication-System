import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  PhoneOff,
  ArrowUpLeft,
  ChevronDown,
  CircleAlert,
  Delete,
  Grid3x3,
  History,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Search,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import Avatar from '@/components/common/Avatar';
import { usePreferences } from '@/context/preferences';
import { formatClock, formatSeparator, isSameDay } from '@/utils/format';
import { loadStaff, STAFF_UPDATED_EVENT } from '@/services/staffService';
import {
  clearRecentCalls,
  isExternalNumber,
  loadRecentCalls,
  removeRecentCall,
  removeRecentCalls,
  softphoneErrorText,
  withOutboundPrefix,
} from '@/services/callService';
import { loadDialerPrefs, saveDialerPrefs } from '@/services/settingsService';
import { PREFS_UPDATED_EVENT } from '@/services/prefsService';
import { useSoftphoneContext } from '@/context/softphone';
import { usePresence } from '@/hooks/usePresence';
import { getDepartmentName } from '@/utils/labels';
import { getOwnNumbers } from '@/utils/currentUser';
import './DialerPage.css';

const RECENT_TYPES = {
  out: { Icon: PhoneOutgoing, labelKey: 'dialer.recentOut', tone: 'out' },
  failed: { Icon: PhoneOutgoing, labelKey: 'dialer.recentFailed', tone: 'bad' },
  in: { Icon: PhoneIncoming, labelKey: 'dialer.recentIn', tone: 'in' },
  missed: { Icon: PhoneMissed, labelKey: 'dialer.recentMissed', tone: 'bad' },
};
const recentType = (r) => RECENT_TYPES[r.direction] || RECENT_TYPES.out;

const RECENT_SECTIONS = { today: 'dialer.today', yesterday: 'dialer.yesterday', older: 'dialer.older' };

function sectionOf(time, now = new Date()) {
  if (isSameDay(time, now)) return 'today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  return isSameDay(time, yesterday) ? 'yesterday' : 'older';
}

// Giờ gọi
const callTime = (time, section) => (section === 'older' ? formatSeparator(time) : formatClock(time));

// Gộp các cuộc gọi liên tiếp
function groupRecent(recent) {
  const now = new Date();
  const groups = [];
  recent.forEach((r) => {
    const section = sectionOf(r.time, now);
    const last = groups[groups.length - 1];
    if (last && last.number === r.number && last.section === section) last.calls.push(r);
    else groups.push({ number: r.number, section, calls: [r] });
  });
  return groups.map((g) => ({
    ...g,
    key: g.calls[0].id,
    latest: g.calls[0],
    name: g.calls.find((c) => c.name && c.name !== g.number)?.name || '',
  }));
}

const ACTIVE_CALL = ['calling', 'incall'];

const KEYS = [
  { digit: '1', letters: '' },
  { digit: '2', letters: 'ABC' },
  { digit: '3', letters: 'DEF' },
  { digit: '4', letters: 'GHI' },
  { digit: '5', letters: 'JKL' },
  { digit: '6', letters: 'MNO' },
  { digit: '7', letters: 'PQRS' },
  { digit: '8', letters: 'TUV' },
  { digit: '9', letters: 'WXYZ' },
  { digit: '*', letters: '' },
  { digit: '0', letters: '+' },
  { digit: '#', letters: '' },
];

const DTMF = {
  1: [697, 1209],
  2: [697, 1336],
  3: [697, 1477],
  4: [770, 1209],
  5: [770, 1336],
  6: [770, 1477],
  7: [852, 1209],
  8: [852, 1336],
  9: [852, 1477],
  '*': [941, 1209],
  0: [941, 1336],
  '#': [941, 1477],
};

const MAX_LENGTH = 20;

function cleanNumber(value) {
  return String(value).replace(/[^\d*#+]/g, '');
}

function DialerPage() {
  const navigate = useNavigate();
  const { t } = usePreferences();
  const online = usePresence();
  const [staff, setStaff] = useState(loadStaff);
  const [number, setNumber] = useState('');
  const [recent, setRecent] = useState(loadRecentCalls);
  const [prefs, setPrefs] = useState(loadDialerPrefs);
  const [tab, setTab] = useState('keypad');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState(null);
  const [blocked, setBlocked] = useState(false);
  const inputRef = useRef(null);
  const audioRef = useRef(null);

  const phone = useSoftphoneContext();
  const sipReady = phone.ready;
  const inCall = phone.status === 'calling' || phone.status === 'incall';
  const standby = phone.standby;
  const disconnected = sipReady && !standby && phone.status === 'offline';

  const [seenPhoneStatus, setSeenPhoneStatus] = useState(phone.status);
  if (seenPhoneStatus !== phone.status) {
    setSeenPhoneStatus(phone.status);
    if (ACTIVE_CALL.includes(seenPhoneStatus) && !ACTIVE_CALL.includes(phone.status)) setStatus(null);
  }

  useEffect(() => {
    const refresh = () => setStaff(loadStaff());
    const refreshPrefs = () => {
      setRecent(loadRecentCalls());
      setPrefs(loadDialerPrefs());
    };
    window.addEventListener(STAFF_UPDATED_EVENT, refresh);
    window.addEventListener(PREFS_UPDATED_EVENT, refreshPrefs);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(STAFF_UPDATED_EVENT, refresh);
      window.removeEventListener(PREFS_UPDATED_EVENT, refreshPrefs);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  useEffect(() => () => audioRef.current?.close(), []);

  const ownNumbers = useMemo(() => getOwnNumbers(undefined, staff), [staff]);
  const [selfCall, setSelfCall] = useState(false);

  const contacts = useMemo(
    () => staff.filter((p) => /^\d+$/.test(p.extension) && !ownNumbers.has(p.extension)),
    [staff, ownNumbers]
  );

  const filteredContacts = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return contacts.filter(
      (p) => !keyword || `${p.name} ${p.extension} ${getDepartmentName(p.department)}`.toLowerCase().includes(keyword)
    );
  }, [contacts, search]);

  const clean = cleanNumber(number);
  const exact = contacts.find((p) => p.extension === clean) || null;
  const dialed = withOutboundPrefix(clean, prefs.prefix);

  const suggestions = useMemo(() => {
    if (!clean) return [];
    const now = new Date();
    const list = [];
    contacts.forEach((p) => {
      if (p.extension.startsWith(clean)) {
        list.push({ key: `c-${p.id}`, number: p.extension, name: p.name, person: p });
      }
    });
    const seen = new Set(list.map((s) => s.number));
    recent.forEach((c) => {
      if (!c.number.startsWith(clean) || seen.has(c.number) || ownNumbers.has(c.number)) return;
      seen.add(c.number);
      const name = c.name && c.name !== c.number ? c.name : '';
      list.push({ key: `r-${c.id}`, number: c.number, name, call: c, section: sectionOf(c.time, now) });
    });
    return list.slice(0, 50);
  }, [clean, contacts, recent, ownNumbers]);

  // Đưa số lên bàn phím
  const fill = (value) => {
    setNumber(value);
    setBlocked(false);
    setSelfCall(false);
    setTab('keypad');
  };

  const updatePrefs = (patch) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    saveDialerPrefs(next);
  };

  const playTone = (key) => {
    if (!prefs.sound || !DTMF[key]) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioRef.current) audioRef.current = new AudioCtx();
      const ctx = audioRef.current;
      const start = ctx.currentTime;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.07, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
      gain.connect(ctx.destination);
      DTMF[key].forEach((freq) => {
        const osc = ctx.createOscillator();
        osc.frequency.value = freq;
        osc.connect(gain);
        osc.start(start);
        osc.stop(start + 0.17);
      });
    } catch {}
  };

  const press = (key) => {
    if (inCall) return;
    playTone(key);
    setNumber((prev) => (prev + key).slice(0, MAX_LENGTH));
    setBlocked(false);
    setSelfCall(false);
  };

  const backspace = () => {
    setNumber((prev) => prev.slice(0, -1));
    setSelfCall(false);
  };

  const call = (raw, name) => {
    const target = cleanNumber(raw);
    if (!target) return;
    if (ownNumbers.has(target)) {
      setSelfCall(true);
      return;
    }
    setSelfCall(false);
    if (!sipReady) {
      setBlocked(true);
      return;
    }
    if (standby) return;
    if (inCall || phone.status === 'ringing') return;
    const finalNumber = withOutboundPrefix(target, prefs.prefix);
    const time = new Date().toISOString();
    const entry = {
      id: `${time}-${target}`,
      number: target,
      dialed: finalNumber,
      name: name || contacts.find((p) => p.extension === target)?.name || '',
      time,
      direction: 'out',
    };
    setStatus(entry);
    phone.call(finalNumber, entry.name);
  };

  const clearHistory = () => setRecent(clearRecentCalls());

  const removeRecent = (id) => setRecent(removeRecentCall(recent, id));
  // Xóa cả dòng
  const removeCalls = (calls) =>
    setRecent(
      removeRecentCalls(
        recent,
        calls.map((c) => c.id)
      )
    );

  const [expanded, setExpanded] = useState(null);
  const recentGroups = useMemo(() => groupRecent(recent), [recent]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.defaultPrevented) return;
      const target = e.target;
      const typing =
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^[0-9*#]$/.test(e.key)) {
        e.preventDefault();
        setTab('keypad');
        press(e.key);
      } else if (tab !== 'keypad') {
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        backspace();
      } else if (e.key === 'Enter' && clean) {
        e.preventDefault();
        call(clean);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const onInputKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      call(clean);
    } else if (DTMF[e.key]) {
      playTone(e.key);
    }
  };

  let matchInfo = <span className="dial-match-hint">{t('dialer.hint')}</span>;
  if (clean && ownNumbers.has(clean)) {
    matchInfo = <span className="dial-match-hint">{t('dialer.ownNumber')}</span>;
  } else if (exact) {
    matchInfo = (
      <span className="dial-match-contact">
        <Avatar name={exact.name} extension={exact.extension} size={28} />
        <span>
          <strong>{exact.name}</strong> · {getDepartmentName(exact.department)}
        </span>
      </span>
    );
  } else if (isExternalNumber(clean)) {
    matchInfo = <span className="dial-match-hint">{t('dialer.external')}</span>;
  } else if (clean && !suggestions.some((s) => s.person)) {
    matchInfo = <span className="dial-match-hint">{t('dialer.unknownNumber')}</span>;
  }

  // Tô đậm phần số khớp
  const highlight = (num) => (
    <>
      <mark className="dial-hl">{num.slice(0, clean.length)}</mark>
      {num.slice(clean.length)}
    </>
  );

  const TABS = [
    { key: 'keypad', Icon: Grid3x3, label: t('dialer.keypad') },
    { key: 'recent', Icon: History, label: t('dialer.tabRecent') },
    { key: 'contacts', Icon: Users, label: t('dialer.tabContacts') },
  ];

  return (
    <MainLayout>
      <div className="dial-page">
        <h1 className="visually-hidden">{t('dialer.title')}</h1>

        <div className="dial-topbar" role="tablist">
          {TABS.map(({ key, Icon, label }) => (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              className={`dial-topbar-tab ${tab === key ? 'active' : ''}`}
              onClick={() => setTab(key)}
            >
              <Icon size={17} /> {label}
            </button>
          ))}
        </div>

        {(selfCall || blocked || !sipReady || (sipReady && phone.callError && !inCall) || status) && (
          <div className="dial-notices">
            {selfCall && (
              <div className="dial-warning" role="alert">
                <CircleAlert size={18} />
                <span>{t('softphone.selfCall')}</span>
              </div>
            )}

            {(blocked || !sipReady) && (
              <div className="dial-warning">
                <CircleAlert size={18} />
                <span>{t('dialer.disabled')}</span>
                <button className="link-btn" onClick={() => navigate('/settings#calls')}>
                  {t('dialer.openSettings')}
                </button>
              </div>
            )}

            {sipReady && phone.callError && !inCall && (
              <div className="dial-warning" role="alert">
                <CircleAlert size={18} />
                <span>{t('dialer.callFailed', { reason: softphoneErrorText(t, phone.callError) })}</span>
              </div>
            )}

            {status && (
              <div className="dial-status" role="status">
                <span className="dial-status-icon">
                  <PhoneOutgoing size={18} />
                </span>
                <span className="dial-status-text">
                  <strong>{t('dialer.callingTo', { target: status.name || status.number })}</strong>
                  <span>{t('dialer.handedOff', { number: status.dialed, time: formatClock(status.time) })}</span>
                </span>
                <button className="dial-icon-btn" onClick={() => setStatus(null)} title={t('common.close')}>
                  <X size={16} />
                </button>
              </div>
            )}
          </div>
        )}

        {tab === 'keypad' && (
          <div className="dial-layout">
            <section className="dial-card">
              <div className="dial-card-head">
                <span className="dial-card-title">{t('dialer.keypad')}</span>
                <button
                  className="dial-icon-btn"
                  onClick={() => updatePrefs({ sound: !prefs.sound })}
                  title={prefs.sound ? t('dialer.soundOff') : t('dialer.soundOn')}
                >
                  {prefs.sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
                </button>
              </div>

              <div className="dial-display">
                <input
                  ref={inputRef}
                  className="dial-number"
                  value={number}
                  onChange={(e) => {
                    setNumber(cleanNumber(e.target.value).slice(0, MAX_LENGTH));
                    setBlocked(false);
                  }}
                  onKeyDown={onInputKeyDown}
                  placeholder={t('dialer.placeholder')}
                  inputMode="tel"
                  autoComplete="off"
                  aria-label={t('dialer.placeholder')}
                />
                {number && (
                  <button className="dial-icon-btn" onClick={backspace} title={t('dialer.backspace')}>
                    <Delete size={22} />
                  </button>
                )}
              </div>

              <div className="dial-match">{matchInfo}</div>

              <div className="dial-pad">
                {KEYS.map((k) => (
                  <button key={k.digit} className="dial-key" onClick={() => press(k.digit)} disabled={inCall}>
                    <span className="dial-digit">{k.digit}</span>
                    <span className="dial-letters">{k.letters || ' '}</span>
                  </button>
                ))}
              </div>

              <div className="dial-actions">
                {inCall ? (
                  <button
                    className="dial-call"
                    style={{ background: '#dc2626' }}
                    onClick={phone.hangup}
                    title={t('call.hangup')}
                  >
                    <PhoneOff size={26} />
                  </button>
                ) : (
                  <button
                    className={`dial-call ${disconnected || standby ? 'offline' : ''}`}
                    onClick={() => call(clean)}
                    disabled={!clean || disconnected || standby}
                    title={standby ? t('softphone.standby') : disconnected ? t('dialer.offline') : t('dialer.call')}
                  >
                    <Phone size={26} />
                  </button>
                )}
              </div>

              {disconnected && (
                <div className="dial-offline" title={softphoneErrorText(t, phone.error) || undefined}>
                  {t('dialer.offline')}
                </div>
              )}

              {standby && <div className="dial-offline">{t('softphone.standby')}</div>}

              {sipReady && !disconnected && !standby && (
                <div className="dial-match">
                  <span className={`dial-state ${phone.status}`}>
                    {
                      {
                        registered: t('dialer.statusRegistered'),
                        calling: t('dialer.statusCalling'),
                        incall: t('dialer.statusIncall'),
                        ringing: t('dialer.statusRinging'),
                      }[phone.status]
                    }
                  </span>
                </div>
              )}

              <label className="dial-option">
                <span className="dial-option-text">
                  <span className="dial-option-label">{t('dialer.prefix')}</span>
                  <span className="dial-option-hint">
                    {clean && dialed !== clean ? t('dialer.willDial', { number: dialed }) : t('dialer.prefixHint')}
                  </span>
                </span>
                <span className="dial-toggle">
                  <input
                    type="checkbox"
                    checked={prefs.prefix}
                    onChange={(e) => updatePrefs({ prefix: e.target.checked })}
                  />
                  <span className="dial-toggle-track" />
                </span>
              </label>
            </section>

            <section className="dial-side">
              <div className="dial-side-head">
                <span className="dial-card-title">{t('dialer.suggestions')}</span>
                {suggestions.length > 0 && <span className="dial-side-count">{suggestions.length}</span>}
              </div>

              <div className="dial-list">
                {suggestions.length === 0 && (
                  <div className="dial-empty">
                    <Search size={34} />
                    <span>{clean ? t('dialer.noSuggestions') : t('dialer.suggestHint')}</span>
                  </div>
                )}

                {suggestions.map((s) => (
                  <div key={s.key} className={`dial-row ${s.number === clean ? 'selected' : ''}`}>
                    {s.person ? (
                      <Avatar
                        name={s.person.name}
                        extension={s.person.extension}
                        size={36}
                        online={online.has(s.person.extension)}
                      />
                    ) : (
                      <span
                        className={`dial-row-icon tone-${recentType(s.call).tone}`}
                        title={t(recentType(s.call).labelKey)}
                      >
                        <History size={16} />
                      </span>
                    )}
                    <button className="dial-row-main" onClick={() => fill(s.number)} title={t('dialer.fill')}>
                      <span className="dial-row-name">{s.name || highlight(s.number)}</span>
                      <span className="dial-row-sub">
                        {s.name && <>{highlight(s.number)} · </>}
                        {s.person
                          ? getDepartmentName(s.person.department)
                          : `${t('dialer.tabRecent')} · ${callTime(s.call.time, s.section)}`}
                      </span>
                    </button>
                    <button
                      className="dial-call-mini"
                      onClick={() => call(s.number, s.name)}
                      title={t('call.callTo', { target: s.name || s.number })}
                    >
                      <Phone size={16} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {tab === 'recent' && (
          <section className="dial-side dial-panel">
            <div className="dial-side-head">
              <span className="dial-card-title">{t('dialer.tabRecent')}</span>
              {recent.length > 0 && (
                <button className="link-btn danger" onClick={clearHistory}>
                  {t('dialer.clearHistory')}
                </button>
              )}
            </div>

            <div className="dial-list">
              {recent.length === 0 && (
                <div className="dial-empty">
                  <History size={34} />
                  <span>{t('dialer.emptyRecent')}</span>
                </div>
              )}

              {recentGroups.map((g, index) => {
                const type = recentType(g.latest);
                const count = g.calls.length;
                const open = expanded === g.key;
                const newSection = index === 0 || recentGroups[index - 1].section !== g.section;
                return (
                  <Fragment key={g.key}>
                    {newSection && <div className="dial-section">{t(RECENT_SECTIONS[g.section])}</div>}
                    <div className={`dial-recent ${open ? 'open' : ''}`}>
                      <div className="dial-row">
                        <span
                          className={`dial-row-icon tone-${type.tone}`}
                          title={t(type.labelKey)}
                          aria-label={t(type.labelKey)}
                        >
                          <type.Icon size={16} />
                        </span>
                        <button
                          className="dial-row-main"
                          onClick={() => setExpanded(open ? null : g.key)}
                          title={open ? t('dialer.hideCalls') : t('dialer.showCalls')}
                          aria-expanded={open}
                        >
                          <span className="dial-row-name">
                            <span className="dial-row-title">{g.name || g.number}</span>
                            {count > 1 && <span className="dial-row-count">×{count}</span>}
                          </span>
                          <span className="dial-row-sub">
                            {g.name ? `${g.number} · ` : ''}
                            {callTime(g.latest.time, g.section)}
                          </span>
                        </button>
                        <button
                          className="dial-icon-btn"
                          onClick={() => setExpanded(open ? null : g.key)}
                          title={open ? t('dialer.hideCalls') : t('dialer.showCalls')}
                          aria-expanded={open}
                        >
                          <ChevronDown size={16} className={`dial-chevron ${open ? 'open' : ''}`} />
                        </button>
                        <button className="dial-icon-btn" onClick={() => fill(g.number)} title={t('dialer.fill')}>
                          <ArrowUpLeft size={16} />
                        </button>
                        <button
                          className="dial-icon-btn danger"
                          onClick={() => removeCalls(g.calls)}
                          title={t('common.delete')}
                        >
                          <Trash2 size={16} />
                        </button>
                        <button
                          className="dial-call-mini"
                          onClick={() => call(g.number, g.name)}
                          title={t('dialer.callAgain')}
                        >
                          <Phone size={16} />
                        </button>
                      </div>
                      {open && (
                        <ul className="dial-recent-calls">
                          {g.calls.map((c) => {
                            const ct = recentType(c);
                            return (
                              <li key={c.id} className="dial-recent-call">
                                <span className={`dial-recent-call-icon tone-${ct.tone}`}>
                                  <ct.Icon size={14} />
                                </span>
                                <span className="dial-recent-call-label">{t(ct.labelKey)}</span>
                                <span className="dial-recent-call-time">{callTime(c.time, g.section)}</span>
                                <button
                                  className="dial-icon-btn danger"
                                  onClick={() => removeRecent(c.id)}
                                  title={t('common.delete')}
                                >
                                  <X size={14} />
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </Fragment>
                );
              })}
            </div>
          </section>
        )}

        {tab === 'contacts' && (
          <section className="dial-side dial-panel">
            <div className="dial-side-head">
              <span className="dial-card-title">{t('dialer.tabContacts')}</span>
              <label className="dial-search">
                <Search size={15} />
                <input
                  autoComplete="off"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('common.search')}
                />
              </label>
            </div>

            <div className="dial-list">
              {filteredContacts.length === 0 && (
                <div className="dial-empty">
                  <Users size={34} />
                  <span>{t('notiAdmin.noStaffFound')}</span>
                </div>
              )}

              {filteredContacts.map((p) => (
                <div key={p.id} className="dial-row">
                  <Avatar name={p.name} extension={p.extension} size={36} online={online.has(p.extension)} />
                  <button className="dial-row-main" onClick={() => fill(p.extension)} title={t('dialer.fill')}>
                    <span className="dial-row-name">{p.name}</span>
                    <span className="dial-row-sub">
                      {getDepartmentName(p.department)} · {p.extension}
                    </span>
                  </button>
                  <button
                    className="dial-call-mini"
                    onClick={() => call(p.extension, p.name)}
                    title={t('call.callTo', { target: p.name })}
                  >
                    <Phone size={16} />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </MainLayout>
  );
}

export default DialerPage;
