import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  CircleDot,
  CircleStop,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Pause,
  PhoneForwarded,
  PhoneOff,
  Play,
  X,
} from 'lucide-react';
import Avatar from '@/components/common/Avatar';
import { usePreferences } from '@/context/preferences';
import { useSoftphoneContext } from '@/context/softphone';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useDepartments } from '@/hooks/useDepartments';
import { usePresence } from '@/hooks/usePresence';
import { formatDuration } from '@/utils/format';
import { getDepartmentGroupLabel, getDepartmentName, getPositionLabel } from '@/utils/labels';
import { getCallPeer } from '@/utils/phone';
import { softphoneErrorText } from '@/services/callService';
import { DEPARTMENT_GROUPS } from '@/services/departmentService';
import { loadStaff, STAFF_CACHE_KEY, STAFF_UPDATED_EVENT } from '@/services/staffService';
import './CallScreen.css';

// Danh bạ nhân viên, tự cập nhật khi danh bạ đổi
function subscribeStaff(callback) {
  const onStorage = (e) => {
    if (e.key === STAFF_CACHE_KEY) callback();
  };
  window.addEventListener(STAFF_UPDATED_EVENT, callback);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(STAFF_UPDATED_EVENT, callback);
    window.removeEventListener('storage', onStorage);
  };
}

function StreamVideo({ stream, className }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !stream) return undefined;
    el.srcObject = stream;
    const play = () => el.play().catch(() => {});
    stream.addEventListener('addtrack', play);
    return () => stream.removeEventListener('addtrack', play);
  }, [stream]);
  return <video ref={ref} className={className} autoPlay playsInline muted />;
}

// Thanh đo mức âm thanh lúc đang ghi âm
function LevelMeter({ getLevel, label }) {
  const fillRef = useRef(null);
  useEffect(() => {
    let frame = 0;
    let shown = 0;
    const draw = () => {
      const level = Math.min(1, Math.max(0, Number(getLevel?.()) || 0));
      shown = level >= shown ? level : shown * 0.85 + level * 0.15;
      if (fillRef.current) fillRef.current.style.clipPath = `inset(0 ${((1 - shown) * 100).toFixed(1)}% 0 0)`;
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [getLevel]);
  return (
    <div className="call-level" role="img" aria-label={label} title={label}>
      <div className="call-level-fill" ref={fillRef} />
    </div>
  );
}

function ActiveCall({ phone }) {
  const { t } = usePreferences();
  const [minimized, setMinimized] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [transferring, setTransferring] = useState(false);
  const [transferGroup, setTransferGroup] = useState(DEPARTMENT_GROUPS[0]?.id || '');
  const [transferDept, setTransferDept] = useState('');
  const [transferTarget, setTransferTarget] = useState('');
  const connected = phone.status === 'incall';
  const peer = getCallPeer(phone.peer);
  const me = useCurrentUser();
  const online = usePresence();
  const departments = useDepartments();
  const staff = useSyncExternalStore(subscribeStaff, loadStaff);
  const peerNumber = String(phone.peer?.number || '');

  const transferCandidates = useMemo(
    () =>
      staff.filter((p) => {
        const ext = String(p.extension || '');
        return (
          /^\d+$/.test(ext) &&
          online.has(ext) &&
          String(p.id) !== String(me?.staffId ?? '') &&
          ext !== peerNumber &&
          ext !== me?.sipExtension
        );
      }),
    [staff, online, me?.staffId, me?.sipExtension, peerNumber]
  );
  const onlineByDept = useMemo(() => {
    const counts = new Map();
    transferCandidates.forEach((p) => counts.set(p.department, (counts.get(p.department) || 0) + 1));
    return counts;
  }, [transferCandidates]);
  const transferPeople = useMemo(
    () =>
      transferCandidates
        .filter((p) => p.department === transferDept)
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi')),
    [transferCandidates, transferDept]
  );
  const groupDepartments = departments.filter((d) => d.group === transferGroup);
  const name = peer.name || t('call.unknown');
  const transferOpen = transferring && connected && !minimized;
  const callNotice = phone.cameraError || phone.holdError || phone.transferError || phone.recordingError;
  const recording = phone.recordingStartedAt !== null && phone.recordingStartedAt !== undefined;
  const vmGreeting = phone.voicemail?.phase === 'greeting';
  const vmRecording = phone.voicemail?.phase === 'recording';
  const changedPeer = phone.peerChanged ? getCallPeer(phone.peerChanged) : null;
  const peerChangedText = changedPeer
    ? t('call.peerChanged', {
        name:
          changedPeer.name && changedPeer.name !== changedPeer.number
            ? `${changedPeer.name} (${changedPeer.number})`
            : changedPeer.number,
      })
    : '';

  useEffect(() => {
    if (!phone.answeredAt) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [phone.answeredAt]);

  const closeTransfer = () => {
    setTransferring(false);
    setTransferTarget('');
  };

  // Chuyển cuộc gọi
  const transferTo = (extension) => {
    if (phone.transferPending) return;
    setTransferTarget(extension);
    phone.transfer(extension);
  };

  const elapsed = phone.answeredAt ? Math.max(0, (now - phone.answeredAt) / 1000) : 0;
  const duration = formatDuration(elapsed);
  const connectedText = phone.held ? `${t('call.onHold')} · ${duration}` : duration;
  const vmMax = phone.voicemail?.maxSeconds || 60;
  const vmElapsed = vmRecording ? Math.min(vmMax, Math.max(0, (now - phone.voicemail.startedAt) / 1000)) : 0;
  let statusText = connected ? connectedText : t('call.calling');
  if (phone.callBusy) statusText = t('call.busy');
  else if (vmGreeting) statusText = phone.calleeOffline ? t('call.offline') : '';
  else if (vmRecording)
    statusText = t('call.voicemailRecording', { time: formatDuration(vmElapsed), max: formatDuration(vmMax) });
  let recordingText = '';
  if (recording) {
    recordingText = t('call.recordingTime', {
      time: formatDuration(Math.max(0, (now - phone.recordingStartedAt) / 1000)),
    });
  } else if (vmRecording) {
    recordingText = t('call.recordingTime', { time: formatDuration(vmElapsed) });
  }
  let recordTitle = t('call.record');
  if (vmGreeting || vmRecording) recordTitle = t('call.voicemailRecordingHint');
  else if (!phone.recordingSupported) recordTitle = t('call.recordUnsupported');
  else if (recording) recordTitle = t('call.recordStop');

  const micButton = (
    <button
      className={`call-ctrl ${phone.muted ? 'off' : ''}`}
      onClick={phone.toggleMute}
      disabled={!connected}
      title={phone.muted ? t('room.micOn') : t('room.micOff')}
    >
      {phone.muted ? <MicOff size={22} /> : <Mic size={22} />}
    </button>
  );

  const hangupButton = (
    <button className="call-ctrl hangup" onClick={phone.hangup} title={t('call.hangup')}>
      <PhoneOff size={22} />
    </button>
  );

  if (minimized) {
    return (
      <div className="call-mini" role="status">
        <Avatar name={name} extension={peer.extension} size={38} />
        <button className="call-mini-text" onClick={() => setMinimized(false)} title={t('call.expand')}>
          <strong>{name}</strong>
          <span>{recording && !vmGreeting && !vmRecording ? `${statusText} · ${recordingText}` : statusText}</span>
        </button>
        {micButton}
        <button className="call-ctrl" onClick={() => setMinimized(false)} title={t('call.expand')}>
          <Maximize2 size={20} />
        </button>
        {hangupButton}
      </div>
    );
  }

  return (
    <div className="call-screen" role="dialog" aria-modal="true" aria-label={name}>
      {phone.remoteVideo && <StreamVideo stream={phone.remoteStream} className="call-remote-video" />}

      <div className="call-top">
        {phone.remoteVideo && (
          <div className="call-top-info">
            <strong>{name}</strong>
            <span>{statusText}</span>
          </div>
        )}
        {(recording || vmRecording) && (
          <span className="call-rec-badge" role="status">
            <span className="call-rec-dot" aria-hidden="true" />
            {recordingText}
          </span>
        )}
        <button className="call-top-btn" onClick={() => setMinimized(true)} title={t('call.minimize')}>
          <Minimize2 size={18} />
        </button>
      </div>

      {transferOpen && (
        <div
          className="call-transfer"
          role="group"
          aria-labelledby="call-transfer-title"
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !phone.transferPending) {
              e.preventDefault();
              closeTransfer();
            }
          }}
        >
          <div id="call-transfer-title" className="call-transfer-label">
            {t('call.transferTo')}
          </div>

          <div className="call-transfer-selects">
            <label className="call-transfer-field">
              <span>{t('call.transferGroup')}</span>
              <select
                className="call-transfer-select"
                value={transferGroup}
                autoFocus
                disabled={phone.transferPending}
                onChange={(e) => {
                  setTransferGroup(e.target.value);
                  setTransferDept('');
                }}
              >
                {DEPARTMENT_GROUPS.map((group) => (
                  <option key={group.id} value={group.id}>
                    {getDepartmentGroupLabel(group.id)}
                  </option>
                ))}
              </select>
            </label>
            <label className="call-transfer-field">
              <span>{t('call.transferDept')}</span>
              <select
                className="call-transfer-select"
                value={transferDept}
                disabled={phone.transferPending}
                onChange={(e) => setTransferDept(e.target.value)}
              >
                <option value="">{t('call.transferChooseDept')}</option>
                {groupDepartments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {`${getDepartmentName(d.id)} (${onlineByDept.get(d.id) || 0})`}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {transferDept && (
            <ul className="call-transfer-list" aria-label={getDepartmentName(transferDept)}>
              {transferPeople.length === 0 && <li className="call-transfer-empty">{t('call.transferNoOnline')}</li>}
              {transferPeople.map((p) => {
                const sending = phone.transferPending && transferTarget === p.extension;
                const position = getPositionLabel(p.position);
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="call-transfer-person"
                      onClick={() => transferTo(p.extension)}
                      disabled={phone.transferPending}
                      aria-label={`${t('call.transfer')}: ${p.name} (${p.extension})`}
                    >
                      <Avatar name={p.name} extension={p.extension} size={36} online />
                      <span className="call-transfer-person-text">
                        <strong>{p.name}</strong>
                        <span>{position ? `${position} · ${p.extension}` : p.extension}</span>
                      </span>
                      <span className="call-transfer-person-action">
                        {sending ? t('call.transferring') : <PhoneForwarded size={18} />}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="call-transfer-actions">
            <button
              type="button"
              className="call-transfer-btn"
              onClick={closeTransfer}
              disabled={phone.transferPending}
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}

      {!transferOpen && !phone.remoteVideo && (
        <div className="call-center">
          <span className={`call-avatar ${connected || phone.callBusy ? '' : 'ringing'}`}>
            <Avatar name={name} extension={peer.extension} size={132} />
          </span>
          <h2 className="call-name">{name}</h2>
          {peer.number && peer.number !== name && <span className="call-number">{peer.number}</span>}
          <span className="call-status">{statusText}</span>
        </div>
      )}

      {phone.cameraOn && <StreamVideo stream={phone.localStream} className="call-local-video" />}

      <div className="call-bottom">
        {(recording || vmRecording) && <LevelMeter getLevel={phone.getRecordingLevel} label={t('call.recordLevel')} />}
        {callNotice && (
          <div className="call-notice" role="alert">
            {softphoneErrorText(t, callNotice)}
          </div>
        )}
        {peerChangedText && !callNotice && (
          <div className="call-notice" role="status">
            {peerChangedText}
          </div>
        )}
        {phone.muted && !callNotice && !peerChangedText && <div className="call-notice">{t('call.micMuted')}</div>}
        <div className="call-controls">
          {micButton}
          <button
            className={`call-ctrl ${phone.held ? 'off' : ''}`}
            onClick={phone.toggleHold}
            disabled={!connected || phone.holdPending}
            aria-pressed={Boolean(phone.held)}
            title={phone.held ? t('call.resume') : t('call.hold')}
          >
            {phone.held ? <Play size={22} /> : <Pause size={22} />}
          </button>
          <button
            className={`call-ctrl ${recording || vmRecording ? 'recording' : ''}`}
            onClick={phone.toggleRecording}
            disabled={!connected || !phone.recordingSupported || vmGreeting || vmRecording}
            aria-pressed={recording || vmRecording}
            aria-label={recordTitle}
            title={recordTitle}
          >
            {recording || vmRecording ? <CircleStop size={22} /> : <CircleDot size={22} />}
          </button>
          <button
            className={`call-ctrl ${transferOpen ? 'off' : ''}`}
            onClick={() => {
              if (transferOpen) {
                closeTransfer();
                return;
              }
              setTransferring(true);
            }}
            disabled={!connected || phone.holdPending || phone.transferPending}
            aria-pressed={transferOpen}
            title={t('call.transfer')}
          >
            <PhoneForwarded size={22} />
          </button>
          {hangupButton}
        </div>
      </div>
    </div>
  );
}

// Thông báo lưu bản ghi âm vào Hộp thư thoại
function RecordingSaveNotice({ phone }) {
  const { t } = usePreferences();
  const save = phone.recordingSave;
  const failed = save?.state === 'failed';
  const [confirmFor, setConfirmFor] = useState(null);
  const confirmDiscard = failed && confirmFor === save;

  if (!save) return null;

  let text = '';
  if (save.state === 'saving') text = t('voicemail.saving');
  else if (save.state === 'saved') text = t('voicemail.saved', { name: save.name });
  else if (save.state === 'empty') text = t('voicemail.empty');
  else if (failed) text = t('voicemail.saveFailed', { count: save.count, reason: t(save.reasonKey) });

  return (
    <div className={`call-rec-toast ${failed ? 'failed' : ''}`} role={failed ? 'alert' : 'status'}>
      <span className="call-rec-toast-text">{text}</span>
      {failed && (
        <span className="call-rec-toast-actions">
          <button type="button" className="call-rec-toast-btn primary" onClick={phone.retryRecordingSave}>
            {t('voicemail.retry')}
          </button>
          <button
            type="button"
            className="call-rec-toast-btn"
            onClick={() => (confirmDiscard ? phone.dismissRecordingSave() : setConfirmFor(save))}
          >
            {confirmDiscard ? t('voicemail.discardConfirm') : t('voicemail.discard')}
          </button>
        </span>
      )}
      {(save.state === 'saved' || save.state === 'empty') && (
        <button
          type="button"
          className="call-rec-toast-close"
          onClick={phone.dismissRecordingSave}
          aria-label={t('common.close')}
          title={t('common.close')}
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
}

// Màn hình cuộc gọi
function CallScreen() {
  const phone = useSoftphoneContext();
  const inCall = phone.status === 'calling' || phone.status === 'incall';
  return (
    <>
      {inCall && <ActiveCall phone={phone} />}
      <RecordingSaveNotice phone={phone} />
    </>
  );
}

export default CallScreen;
