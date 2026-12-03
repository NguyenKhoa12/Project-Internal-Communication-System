import { useEffect, useRef, useState, useCallback } from 'react';
import { Grammar, SessionState, Subscriber, SubscriptionState, UserAgent, Web } from 'sip.js';
import {
  canCallOutside,
  describeSipFailure,
  failedCallReason,
  isExternalNumber,
  isOutsideNumber,
  logFailedCall,
} from '@/services/callService';
import { getSessionUser } from '@/services/authService';
import {
  fetchVoicemailSettings,
  formatVoicemailName,
  MAX_VOICEMAIL_BYTES,
  MAX_VOICEMAIL_SECONDS,
  uploadVoicemail,
} from '@/services/voicemailService';
import { getCallVolume, getRingVolume } from '@/services/settingsService';
import { PREFS_UPDATED_EVENT } from '@/services/prefsService';
import { analyserLevel } from '@/utils/audioLevel';
import { isOwnNumber } from '@/utils/currentUser';

// Tạo lỗi softphone
const softphoneError = (key, params) => ({ key, params });
const rawError = (text) => softphoneError('softphone.raw', { text });

// Lỗi kết nối FreePBX
function describeConnectError(e, wsServer) {
  let certUrl = '';
  try {
    const url = new URL(wsServer);
    certUrl = `https://${url.host}/httpstatus`;
  } catch {}
  const params = { server: wsServer, detail: e?.message || '', certUrl };
  return softphoneError(certUrl ? 'softphone.connectFailedCert' : 'softphone.connectFailed', params);
}

// Lỗi cuộc gọi
function describeCallError(e) {
  if (e?.name === 'NotAllowedError') return softphoneError('softphone.micDenied');
  if (e?.name === 'NotFoundError') return softphoneError('softphone.micNotFound');
  if (!navigator.mediaDevices) return softphoneError('softphone.micBlocked');
  return e?.message ? rawError(e.message) : softphoneError('softphone.callFailed');
}

function describeCameraError(e) {
  if (e?.name === 'NotAllowedError') return softphoneError('softphone.camDenied');
  if (e?.name === 'NotFoundError') return softphoneError('softphone.camNotFound');
  if (!navigator.mediaDevices) return softphoneError('softphone.camBlocked');
  return e?.message ? rawError(e.message) : softphoneError('softphone.camFailed');
}

// Ghi log phản hồi SIP của cuộc gọi đi
function logSipResponse(message, startedAt) {
  const peer = message.getHeader('P-Asserted-Identity') || message.getHeader('Remote-Party-ID') || '(không có)';
  const reason = message.getHeader('Reason');
  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.info(
    `[SIP] ${message.statusCode} ${message.reasonPhrase} sau ${seconds}s, ${message.body ? 'có SDP' : 'không SDP'}, ` +
      `người đầu dây: ${peer}${reason ? `, Reason: ${reason}` : ''}`
  );
}

// Người đầu dây tổng đài báo trong re-INVITE
function assertedPeer(message) {
  for (const header of ['P-Asserted-Identity', 'Remote-Party-ID']) {
    const raw = message?.getHeader?.(header);
    if (!raw) continue;
    const parsed = Grammar.nameAddrHeaderParse(raw);
    const number = String(parsed?.uri?.user || '');
    if (!number || /^anonymous$/i.test(number)) continue;
    return { number, name: parsed?.displayName || '' };
  }
  return null;
}

const watchedSessions = new WeakSet();

// Phiên đang đàm thoại
function activeCall(user) {
  const session = user?.session;
  if (!session || session.state !== SessionState.Established) return null;
  const pc = session.sessionDescriptionHandler?.peerConnection;
  return pc ? { session, pc } : null;
}

// Bật / tắt micro và camera theo trạng thái
function applySenderState(user, muted, held) {
  const pc = activeCall(user)?.pc;
  if (!pc) return;
  pc.getSenders().forEach(({ track }) => {
    if (track?.kind === 'audio') track.enabled = !muted && !held;
    else if (track?.kind === 'video') track.enabled = !held;
  });
}

const TRANSFER_TARGET = /^[0-9*#]{1,20}$/;
const TRANSFER_HANGUP_MS = 2000;
const TRANSFER_TIMEOUT_MS = 30000;

const UNREACHABLE_CODES = new Set([480, 503]);
const RING_TIMEOUT_MS = 30000;

const BUSY_CODES = new Set([486, 600]);
const BUSY_NOTICE_MS = 4000;
const BUSY_CHECK_MS = 2000;
const BUSY_SUBSCRIBE_EXPIRES = 120;
const BUSY_DIALOG_STATES = new Set(['early', 'confirmed']);
const BUSY_TONE_ON_S = 0.5;
const BUSY_TONE_PERIOD_S = 1;

// Kiểm tra máy nhánh có đang bận không
function checkExtensionBusy(userAgent, number, domain) {
  return new Promise((resolve) => {
    const target = UserAgent.makeURI(`sip:${number}@${domain}`);
    if (!userAgent || !target) {
      resolve(null);
      return;
    }
    let done = false;
    let timer = null;
    const subscriber = new Subscriber(userAgent, target, 'dialog', {
      expires: BUSY_SUBSCRIBE_EXPIRES,
      extraHeaders: ['Accept: application/dialog-info+xml'],
    });
    const finish = (result, note) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      console.info(`[máy bận] ${number}: ${note}`);
      setTimeout(() => subscriber.dispose().catch(() => {}), 0);
      resolve(result);
    };
    timer = setTimeout(
      () => finish(null, `tổng đài không trả lời sau ${BUSY_CHECK_MS}ms, gọi như thường`),
      BUSY_CHECK_MS
    );
    subscriber.delegate = {
      onNotify: (notification) => {
        notification.accept().catch(() => {});
        const body = String(notification.request.body || '');
        if (!body.trim()) {
          finish(null, 'tổng đài không gửi trạng thái, gọi như thường');
          return;
        }
        const state = body.match(/<state[^>]*>\s*([a-z-]+)\s*<\/state>/i)?.[1]?.toLowerCase() || '';
        const busy = BUSY_DIALOG_STATES.has(state);
        finish(busy, `trạng thái "${state || 'rảnh'}" => ${busy ? 'đang bận' : 'gọi'}`);
      },
    };
    subscriber.stateChange.addListener((state) => {
      if (state === SubscriptionState.Terminated) finish(null, 'tổng đài từ chối theo dõi trạng thái, gọi như thường');
    });
    subscriber.subscribe().catch(() => finish(null, 'không gửi được yêu cầu theo dõi, gọi như thường'));
  });
}

// Mã trạng thái trong NOTIFY khi chuyển cuộc gọi
function sipfragStatus(notification) {
  const match = String(notification?.request?.body || '').match(/^SIP\/2\.0\s+(\d{3})\s*(.*)$/m);
  return match ? { code: Number(match[1]), reason: match[2].trim() } : null;
}

function isSending(pc, sender) {
  const transceiver = pc.getTransceivers().find((t) => t.sender === sender);
  return /send/.test(transceiver?.currentDirection || '');
}

const RECORD_MIME_TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'];
const RECORD_BITRATE = 24000;
const RECORD_TIMESLICE_MS = 1000;
const RECORD_SAFE_BYTES = MAX_VOICEMAIL_BYTES - 512 * 1024;
const RECORD_MAX_MS = (MAX_VOICEMAIL_SECONDS - 5) * 1000;
const RECORD_MIN_MS = 700;
const RECORD_SAVED_NOTICE_MS = 5000;

const VOICEMAIL_FAST_ANSWER_MS = 2500;
const VOICEMAIL_RING_MARGIN_MS = 200;
const VOICEMAIL_BEEP_MS = 500;
const VOICEMAIL_DEFAULT_GREETING_MS = 10000;
const VOICEMAIL_DEFAULT_MAX_SECONDS = 60;
const VOICEMAIL_MARKER = 'Voicemail';
const isVoicemailMarker = (identity) => identity?.name === VOICEMAIL_MARKER;
// Tên hộp thư nhà mạng báo khi gọi ra số ngoài
const isCarrierVoicemail = (identity) => /voice\s*-?\s*mail|h[ộo]p\s*th[ưu]/i.test(identity?.name || '');
const RINGBACK_HZ = 425;
const RINGBACK_ON_S = 1;
const RINGBACK_PERIOD_S = 5;
const RINGBACK_GAIN = 0.5;
const RINGBACK_FADE_S = 0.02;
const RINGBACK_MAX_S = 300;

// Phát tiếng chuông chờ
function startRingback(seconds, onSeconds = RINGBACK_ON_S, periodSeconds = RINGBACK_PERIOD_S) {
  const AudioContextClass = getAudioContextClass();
  if (!AudioContextClass) return null;
  let ctx = null;
  try {
    ctx = new AudioContextClass();
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const osc = ctx.createOscillator();
    osc.frequency.value = RINGBACK_HZ;
    osc.connect(gain).connect(ctx.destination);
    const start = ctx.currentTime + 0.05;
    const level = RINGBACK_GAIN * getRingVolume();
    for (let t = 0; t < seconds; t += periodSeconds) {
      const on = start + t;
      const off = on + onSeconds;
      gain.gain.setValueAtTime(0, on);
      gain.gain.linearRampToValueAtTime(level, on + RINGBACK_FADE_S);
      gain.gain.setValueAtTime(level, off - RINGBACK_FADE_S);
      gain.gain.linearRampToValueAtTime(0, off);
    }
    osc.start(start);
    ctx.resume().catch(() => {});
    return () => ctx.close().catch(() => {});
  } catch {
    ctx?.close().catch(() => {});
    return null;
  }
}

// Kiểm tra số nội bộ
const isInternalNumber = (number) => /^\d{1,7}$/.test(String(number || '')) && !isExternalNumber(String(number));

const getAudioContextClass = () =>
  typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : undefined;

// Định dạng ghi âm trình duyệt hỗ trợ
function pickRecordMimeType() {
  if (typeof MediaRecorder === 'undefined' || !getAudioContextClass()) return null;
  if (typeof MediaRecorder.isTypeSupported !== 'function') return '';
  return RECORD_MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
}
const RECORD_MIME_TYPE = pickRecordMimeType();
const RECORDING_SUPPORTED = RECORD_MIME_TYPE !== null;

// Lỗi lưu bản ghi ra khóa i18n
function recordSaveErrorKey(e) {
  if (e?.code === 'network') return 'voicemail.errNetwork';
  if (e?.status === 413) return 'voicemail.errTooLarge';
  if (e?.status === 401 || e?.status === 403) return 'voicemail.errAuth';
  return 'voicemail.errServer';
}

const ICE_GATHERING_TIMEOUT_MS = 3000;

// Dò mạng trước khi gọi
function warmUpIce() {
  if (typeof RTCPeerConnection === 'undefined') return;
  let pc = null;
  let timer = null;
  const close = () => {
    clearTimeout(timer);
    if (pc && pc.signalingState !== 'closed') pc.close();
  };
  try {
    pc = new RTCPeerConnection({ iceServers: [] });
    pc.createDataChannel('warmup');
    pc.onicegatheringstatechange = () => {
      if (pc.iceGatheringState === 'complete') close();
    };
    timer = setTimeout(close, 10000);
    pc.createOffer()
      .then((offer) => pc.setLocalDescription(offer))
      .catch(close);
  } catch {
    close();
  }
}

// Xin quyền micro
async function ensureMicPermission() {
  try {
    const status = await navigator.permissions?.query({ name: 'microphone' });
    if (status?.state === 'granted') return null;
  } catch {}
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    return null;
  }
}

const stopStream = (stream) => stream?.getTracks().forEach((track) => track.stop());

// Thương lượng lại media
function renegotiate(session) {
  return new Promise((resolve, reject) => {
    session
      .invite({
        requestDelegate: {
          onAccept: () => resolve(),
          onReject: (response) => {
            const { statusCode, reasonPhrase } = response.message;
            reject(new Error(`${statusCode} ${reasonPhrase}`));
          },
        },
      })
      .catch(reject);
  });
}

export function useSoftphone({ wsServer, domain, extension, password }) {
  const userRef = useRef(null);
  const registeredRef = useRef(false);
  const hangingUpRef = useRef(false);
  const cameraRef = useRef(null);
  const cameraBusyRef = useRef(false);
  const mutedRef = useRef(false);
  const heldRef = useRef(false);
  const holdPendingRef = useRef(null);
  const transferPendingRef = useRef(false);
  const transferTimerRef = useRef(null);
  const outgoingRingingRef = useRef(false);
  const callStartRef = useRef(0);
  const callNumberRef = useRef('');
  const inviteSentRef = useRef(0);
  const ringingSeenRef = useRef(false);
  const pendingMicRef = useRef(null);
  const unreachableRef = useRef(null);
  const unreachableTimerRef = useRef(null);
  const peerRef = useRef(null);
  const [status, setStatus] = useState('offline');
  const [error, setError] = useState('');
  const [callError, setCallError] = useState('');
  const [callBusy, setCallBusy] = useState(false);
  const [calleeOffline, setCalleeOffline] = useState(false);
  const calleeOfflineRef = useRef(false);
  const [peer, setPeer] = useState(null);
  const [answeredAt, setAnsweredAt] = useState(null);
  const [muted, setMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [remoteVideo, setRemoteVideo] = useState(false);
  const [held, setHeld] = useState(false);
  const [holdPending, setHoldPending] = useState(false);
  const [holdError, setHoldError] = useState('');
  const [transferPending, setTransferPending] = useState(false);
  const [transferError, setTransferError] = useState('');
  const [peerChanged, setPeerChanged] = useState(null);
  const recordRef = useRef(null);
  const unsavedRecordsRef = useRef([]);
  const saveQueueRef = useRef(Promise.resolve());
  const lastSaveErrorKeyRef = useRef('voicemail.errServer');
  const [recordingStartedAt, setRecordingStartedAt] = useState(null);
  const [recordingError, setRecordingError] = useState('');
  const [recordingSave, setRecordingSave] = useState(null);
  const vmRef = useRef(null);
  const vmSettingsRef = useRef(null);
  const dialWaitRef = useRef(null);
  const forceVoicemailRef = useRef(false);
  const [voicemail, setVoicemail] = useState(null);

  useEffect(() => {
    peerRef.current = peer;
  }, [peer]);

  const remoteAudioRef = useRef(null);
  const ringbackRef = useRef(null);
  const startLocalRingback = useCallback((busyTone = false) => {
    if (ringbackRef.current) return;
    const stop = busyTone
      ? startRingback(BUSY_NOTICE_MS / 1000, BUSY_TONE_ON_S, BUSY_TONE_PERIOD_S)
      : startRingback(RINGBACK_MAX_S);
    if (!stop) return;
    ringbackRef.current = stop;
    if (remoteAudioRef.current) remoteAudioRef.current.muted = true;
  }, []);
  const stopLocalRingback = useCallback(() => {
    ringbackRef.current?.();
    ringbackRef.current = null;
    if (remoteAudioRef.current) remoteAudioRef.current.muted = false;
  }, []);

  useEffect(() => {
    const applyVolume = () => {
      if (remoteAudioRef.current) remoteAudioRef.current.volume = getCallVolume();
    };
    window.addEventListener(PREFS_UPDATED_EVENT, applyVolume);
    return () => window.removeEventListener(PREFS_UPDATED_EVENT, applyVolume);
  }, []);

  const releaseCamera = useCallback(() => {
    cameraRef.current?.track?.stop();
    cameraRef.current = null;
    setCameraOn(false);
    setLocalStream(null);
  }, []);

  // Hủy cuộc gọi đi chưa gửi tới tổng đài
  const cancelDialWait = useCallback((resetStatus = true) => {
    const wait = dialWaitRef.current;
    if (!wait) return false;
    dialWaitRef.current = null;
    wait.cancelled = true;
    clearTimeout(wait.timer);
    wait.stopTone?.();
    wait.resolve?.();
    outgoingRingingRef.current = false;
    if (resetStatus) {
      setPeer(null);
      setStatus(registeredRef.current ? 'registered' : 'offline');
    }
    return true;
  }, []);

  // Thôi theo dõi hộp thư thoại
  const stopVoicemail = useCallback(() => {
    const vm = vmRef.current;
    if (!vm) return;
    vmRef.current = null;
    clearTimeout(vm.timer);
    vm.ctx?.close().catch(() => {});
  }, []);

  // Bắt đầu theo dõi hộp thư thoại
  const startVoicemail = useCallback(
    (user, settings, startedAt = Date.now()) => {
      stopVoicemail();
      const vm = { timer: null, ctx: null, mic: null };
      vmRef.current = vm;
      setVoicemail({ phase: 'greeting' });
      const offlineMs = calleeOfflineRef.current ? settings?.offlineGreetingMs : 0;
      const greetingMs =
        offlineMs > 0 ? offlineMs : settings?.greetingMs > 0 ? settings.greetingMs : VOICEMAIL_DEFAULT_GREETING_MS;
      const maxSeconds = settings?.maxSeconds > 0 ? settings.maxSeconds : VOICEMAIL_DEFAULT_MAX_SECONDS;
      vm.timer = setTimeout(
        () => {
          if (vmRef.current !== vm) return;
          const micTrack = activeCall(user)
            ?.pc.getSenders()
            .map((sender) => sender.track)
            .find((track) => track?.kind === 'audio' && track.readyState === 'live');
          const AudioContextClass = getAudioContextClass();
          if (micTrack && AudioContextClass) {
            try {
              vm.ctx = new AudioContextClass();
              const mic = vm.ctx.createAnalyser();
              mic.fftSize = 1024;
              vm.ctx.createMediaStreamSource(new MediaStream([micTrack])).connect(mic);
              vm.mic = mic;
              vm.ctx.resume().catch(() => {});
            } catch {
              vm.ctx?.close().catch(() => {});
              vm.ctx = null;
            }
          }
          setVoicemail({ phase: 'recording', startedAt: Date.now(), maxSeconds });
        },
        Math.max(0, greetingMs + VOICEMAIL_BEEP_MS - (Date.now() - startedAt))
      );
    },
    [stopVoicemail]
  );

  // Tổng đài báo hộp thư thoại vừa nhấc máy
  const voicemailSignalled = useCallback(
    (user) => {
      if (vmRef.current || !activeCall(user)) return;
      if (!isInternalNumber(callNumberRef.current)) {
        if (peerRef.current?.incoming) {
          console.info(`[hộp thư] bỏ qua tín hiệu hộp thư: cuộc gọi đến từ số ngoài ${callNumberRef.current}`);
          return;
        }
        console.info(`[hộp thư] số ngoài ${callNumberRef.current} chuyển vào hộp thư nhà mạng: cúp máy`);
        setCallError(softphoneError('softphone.externalVoicemail'));
        hangingUpRef.current = true;
        user.hangup().catch(() => {});
        return;
      }
      const session = user.session;
      const signalledAt = Date.now();
      const begin = (settings) => {
        if (vmRef.current || activeCall(user)?.session !== session) return;
        console.info(`[hộp thư] tổng đài báo hộp thư đã nhấc máy`);
        startVoicemail(user, settings, signalledAt);
      };
      if (vmSettingsRef.current) {
        begin(vmSettingsRef.current);
        return;
      }
      fetchVoicemailSettings().then(
        (settings) => {
          vmSettingsRef.current = settings;
          begin(settings);
        },
        () => begin(null)
      );
    },
    [startVoicemail]
  );

  // Lưu các bản ghi lên server
  const saveRecordings = useCallback((items) => {
    if (!items.length) return;
    setRecordingSave({ state: 'saving' });
    saveQueueRef.current = saveQueueRef.current.then(async () => {
      let lastSaved = null;
      let lastError = null;
      for (const item of items) {
        try {
          lastSaved = await uploadVoicemail(item.blob, item.meta);
        } catch (e) {
          lastError = e;
          unsavedRecordsRef.current.push(item);
        }
      }
      if (lastError) lastSaveErrorKeyRef.current = recordSaveErrorKey(lastError);
      if (unsavedRecordsRef.current.length) {
        setRecordingSave({
          state: 'failed',
          count: unsavedRecordsRef.current.length,
          reasonKey: lastSaveErrorKeyRef.current,
        });
      } else {
        setRecordingSave({ state: 'saved', name: lastSaved?.name || items[items.length - 1].meta.name });
      }
    });
  }, []);

  // Hoàn tất bản ghi
  const finishRecording = useCallback(
    (rec) => {
      if (rec.finished) return;
      rec.finished = true;
      rec.ctx.close().catch(() => {});
      const blob = new Blob(rec.chunks, { type: rec.recorder.mimeType || RECORD_MIME_TYPE || 'audio/webm' });
      rec.chunks = [];
      if (!blob.size) {
        setRecordingSave({ state: 'empty' });
        return;
      }
      const stoppedAt = rec.stoppedAt || Date.now();
      saveRecordings([
        {
          blob,
          meta: {
            name: formatVoicemailName(new Date(stoppedAt)),
            duration: (stoppedAt - rec.startedAt) / 1000,
            peerNumber: String(rec.peer?.number || ''),
            peerName: String(rec.peer?.name || ''),
          },
        },
      ]);
    },
    [saveRecordings]
  );

  // Dừng ghi âm
  const stopRecording = useCallback(() => {
    const rec = recordRef.current;
    if (!rec) return;
    recordRef.current = null;
    clearTimeout(rec.timer);
    rec.cleanup();
    rec.stoppedAt = Date.now();
    rec.peer = peerRef.current;
    setRecordingStartedAt(null);
    if (rec.recorder.state !== 'inactive') {
      try {
        rec.recorder.stop();
        return;
      } catch {}
    }
    finishRecording(rec);
  }, [finishRecording]);

  // Kết thúc cuộc gọi tới máy không trực tuyến
  const finishUnreachable = useCallback(
    (resetStatus = true) => {
      const pending = unreachableRef.current;
      setCallBusy(false);
      stopLocalRingback();
      clearTimeout(unreachableTimerRef.current);
      unreachableTimerRef.current = null;
      unreachableRef.current = null;
      if (!pending) return;
      setCallError(pending.error);
      logFailedCall({ caller: pending.caller, callee: pending.callee, reason: failedCallReason(pending.error) }).catch(
        () => {}
      );
      if (!resetStatus) return;
      setPeer(null);
      setStatus(registeredRef.current ? 'registered' : 'offline');
    },
    [stopLocalRingback]
  );

  // Báo người nhận đang bận
  const startBusyNotice = useCallback(
    (pending) => {
      unreachableRef.current = pending;
      setCallBusy(true);
      stopLocalRingback();
      startLocalRingback(true);
      clearTimeout(unreachableTimerRef.current);
      unreachableTimerRef.current = setTimeout(() => finishUnreachable(), BUSY_NOTICE_MS);
    },
    [finishUnreachable, startLocalRingback, stopLocalRingback]
  );

  useEffect(() => {
    if (!wsServer || !domain || !extension || !password) return undefined;

    let cancelled = false;
    let warmedUp = false;
    const audio = document.createElement('audio');
    audio.autoplay = true;
    audio.volume = getCallVolume();
    remoteAudioRef.current = audio;

    // Theo dõi người đầu dây thay đổi
    const watchRemoteIdentity = (session) => {
      if (!session || watchedSessions.has(session)) return;
      watchedSessions.add(session);
      session.delegate = session.delegate || {};
      const previous = session.delegate.onInvite;
      session.delegate.onInvite = (request, response, statusCode) => {
        previous?.(request, response, statusCode);
        if (cancelled || statusCode !== 200 || userRef.current?.session !== session) return;
        const next = assertedPeer(request);
        console.info(`[re-INVITE] P-Asserted-Identity: ${request.getHeader('P-Asserted-Identity') || '(không có)'}`);
        if (isVoicemailMarker(next) || (!isInternalNumber(callNumberRef.current) && isCarrierVoicemail(next))) {
          voicemailSignalled(user);
          return;
        }
        if (!next || next.number === String(peerRef.current?.number || '')) return;
        setPeer((prev) => (prev ? { ...prev, number: next.number, name: next.name } : prev));
        setPeerChanged(next);
      };
    };

    const defaultMedia = Web.defaultMediaStreamFactory();
    const micStreamFactory = (constraints, sdh, options) => {
      const pending = pendingMicRef.current;
      pendingMicRef.current = null;
      const live = pending?.getAudioTracks().some((track) => track.readyState === 'live');
      if (live && constraints.audio && !constraints.video) return Promise.resolve(pending);
      stopStream(pending);
      return defaultMedia(constraints, sdh, options);
    };

    const user = new Web.SimpleUser(wsServer, {
      aor: `sip:${extension}@${domain}`,
      media: { remote: { audio } },
      userAgentOptions: {
        authorizationUsername: extension,
        authorizationPassword: password,
        sendInitialProvisionalResponse: false,
        sessionDescriptionHandlerFactory: Web.defaultSessionDescriptionHandlerFactory(micStreamFactory),
        sessionDescriptionHandlerFactoryOptions: {
          iceGatheringTimeout: ICE_GATHERING_TIMEOUT_MS,
          peerConnectionConfiguration: { iceServers: [] },
        },
      },
      delegate: {
        onRegistered: () => {
          if (!registeredRef.current && !warmedUp) {
            warmedUp = true;
            warmUpIce();
          }
          registeredRef.current = true;
          setError('');
          setStatus('registered');
        },
        onUnregistered: () => {
          registeredRef.current = false;
          setStatus('offline');
        },
        onServerDisconnect: (e) => {
          registeredRef.current = false;
          setStatus('offline');
          if (e && !cancelled) setError(softphoneError('softphone.disconnected', { detail: e.message }));
        },
        onCallReceived: () => {
          if (unreachableTimerRef.current) finishUnreachable(false);
          cancelDialWait(false);
          const identity = user.session?.remoteIdentity;
          callNumberRef.current = identity?.uri?.user || '';
          setPeer({
            number: identity?.uri?.user || '',
            name: identity?.displayName || '',
            incoming: true,
          });
          setStatus('ringing');
        },
        onCallAnswered: () => {
          stopLocalRingback();
          const outgoing = outgoingRingingRef.current;
          const answeredAt = Date.now();
          outgoingRingingRef.current = false;
          setAnsweredAt(answeredAt);
          setRemoteStream(user.remoteMediaStream || null);
          setStatus('incall');
          watchRemoteIdentity(user.session);
          const number = String(peerRef.current?.number || '');
          if (!outgoing || !isInternalNumber(number)) return;
          const settings = vmSettingsRef.current;
          const ringSeconds = settings?.ringTimes?.[number] ?? settings?.ringDefault ?? null;
          const elapsed = answeredAt - (inviteSentRef.current || callStartRef.current);
          const fastAnswer = !ringingSeenRef.current && elapsed < VOICEMAIL_FAST_ANSWER_MS;
          const byVoicemail =
            forceVoicemailRef.current ||
            fastAnswer ||
            (ringSeconds !== null && elapsed >= ringSeconds * 1000 - VOICEMAIL_RING_MARGIN_MS);
          const offline = !ringingSeenRef.current && !forceVoicemailRef.current;
          calleeOfflineRef.current = offline;
          setCalleeOffline(offline);
          console.info(
            `[hộp thư] gọi ${number}: nhấc máy sau ${(elapsed / 1000).toFixed(1)}s, ` +
              `${ringingSeenRef.current ? 'đã' : 'chưa'} đổ chuông (180), ` +
              `đổ chuông ${ringSeconds ?? 'chưa rõ'}s, lời chào ${settings?.greetingMs ?? 'chưa rõ'}ms ` +
              `=> ${byVoicemail ? 'hộp thư' : 'người nghe'}${offline ? ' (máy không online)' : ''}`
          );
          if (byVoicemail) startVoicemail(user, settings);
        },
        // Tổng đài đã trả lời yêu cầu giữ / bỏ giữ
        onCallHold: (isHeld) => {
          const wanted = holdPendingRef.current;
          holdPendingRef.current = null;
          heldRef.current = isHeld;
          applySenderState(user, mutedRef.current, isHeld);
          setHeld(isHeld);
          setHoldPending(false);
          if (wanted !== null && wanted !== isHeld) {
            setHoldError(softphoneError(wanted ? 'softphone.holdFailed' : 'softphone.resumeFailed'));
          }
        },
        onCallHangup: () => {
          stopRecording();
          stopVoicemail();
          setVoicemail(null);
          forceVoicemailRef.current = false;
          setCallBusy(false);
          calleeOfflineRef.current = false;
          setCalleeOffline(false);
          releaseCamera();
          mutedRef.current = false;
          heldRef.current = false;
          holdPendingRef.current = null;
          clearTimeout(transferTimerRef.current);
          transferTimerRef.current = null;
          transferPendingRef.current = false;
          setHeld(false);
          setHoldPending(false);
          setHoldError('');
          setTransferPending(false);
          setTransferError('');
          setPeerChanged(null);
          setMuted(false);
          setCameraError('');
          setRemoteStream(null);
          setRemoteVideo(false);
          setAnsweredAt(null);
          const endCall = () => {
            setPeer(null);
            setStatus(registeredRef.current ? 'registered' : 'offline');
          };
          const wasRinging = outgoingRingingRef.current;
          outgoingRingingRef.current = false;
          if (!wasRinging || hangingUpRef.current) {
            stopLocalRingback();
            endCall();
            return;
          }
          setTimeout(() => {
            if (cancelled) return;
            if (!unreachableRef.current || hangingUpRef.current) {
              stopLocalRingback();
              endCall();
              return;
            }
            if (unreachableRef.current.busy) {
              startBusyNotice(unreachableRef.current);
              return;
            }
            if (isInternalNumber(unreachableRef.current.callee)) startLocalRingback();
            const remaining = Math.max(0, RING_TIMEOUT_MS - (Date.now() - callStartRef.current));
            clearTimeout(unreachableTimerRef.current);
            unreachableTimerRef.current = setTimeout(() => finishUnreachable(), remaining);
          }, 0);
        },
      },
    });
    userRef.current = user;

    const userAgent = user.sessionManager?.userAgent;
    const receiveInvite = userAgent?.delegate?.onInvite;
    if (receiveInvite) {
      userAgent.delegate.onInvite = (invitation) => {
        if (!user.session) {
          if (invitation.rel100 === 'required') {
            receiveInvite(invitation);
            return;
          }
          invitation
            .progress()
            .then(() => receiveInvite(invitation))
            .catch((e) => console.warn('[SIP] không gửi được 180 Ringing:', e));
          return;
        }
        console.info(
          `[máy bận] từ chối cuộc gọi từ ${invitation.remoteIdentity?.uri?.user || '?'}: đang có cuộc gọi khác (480)`
        );
        invitation.reject({ statusCode: 480 }).catch(() => {});
      };
    }

    user
      .connect()
      .then(() =>
        user.register({
          requestDelegate: {
            onReject: (response) => {
              if (cancelled) return;
              const { statusCode, reasonPhrase } = response.message;
              setError(
                softphoneError('softphone.registerFailed', { extension, code: statusCode, reason: reasonPhrase })
              );
            },
          },
        })
      )
      .catch((e) => {
        if (!cancelled) setError(describeConnectError(e, wsServer));
      });

    return () => {
      cancelled = true;
      registeredRef.current = false;
      clearTimeout(transferTimerRef.current);
      transferTimerRef.current = null;
      outgoingRingingRef.current = false;
      finishUnreachable();
      cancelDialWait();
      stopLocalRingback();
      stopRecording();
      stopVoicemail();
      releaseCamera();
      stopStream(pendingMicRef.current);
      pendingMicRef.current = null;
      remoteAudioRef.current = null;
      user.unregister().catch(() => {});
      user.disconnect().catch(() => {});
    };
  }, [
    wsServer,
    domain,
    extension,
    password,
    releaseCamera,
    finishUnreachable,
    startBusyNotice,
    stopRecording,
    startVoicemail,
    stopVoicemail,
    cancelDialWait,
    voicemailSignalled,
    startLocalRingback,
    stopLocalRingback,
  ]);

  useEffect(() => {
    if (!cameraError) return undefined;
    const timer = setTimeout(() => setCameraError(''), 6000);
    return () => clearTimeout(timer);
  }, [cameraError]);

  useEffect(() => {
    if (!holdError) return undefined;
    const timer = setTimeout(() => setHoldError(''), 6000);
    return () => clearTimeout(timer);
  }, [holdError]);

  useEffect(() => {
    if (!transferError) return undefined;
    const timer = setTimeout(() => setTransferError(''), 6000);
    return () => clearTimeout(timer);
  }, [transferError]);

  useEffect(() => {
    if (!peerChanged) return undefined;
    const timer = setTimeout(() => setPeerChanged(null), 6000);
    return () => clearTimeout(timer);
  }, [peerChanged]);

  useEffect(() => {
    if (!recordingError) return undefined;
    const timer = setTimeout(() => setRecordingError(''), 6000);
    return () => clearTimeout(timer);
  }, [recordingError]);

  useEffect(() => {
    if (recordingSave?.state !== 'saved' && recordingSave?.state !== 'empty') return undefined;
    const timer = setTimeout(() => setRecordingSave(null), RECORD_SAVED_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [recordingSave]);

  const recordingPending =
    recordingStartedAt !== null || recordingSave?.state === 'saving' || recordingSave?.state === 'failed';
  useEffect(() => {
    if (!recordingPending) return undefined;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [recordingPending]);

  useEffect(() => {
    if (status !== 'incall') return undefined;
    let lastFrames = 0;
    let lastActive = 0;
    let cancelled = false;
    const timer = setInterval(async () => {
      const pc = activeCall(userRef.current)?.pc;
      const receiver = pc?.getReceivers().find((r) => r.track?.kind === 'video' && r.track.readyState === 'live');
      let frames = 0;
      if (receiver) {
        try {
          const stats = await receiver.getStats();
          stats.forEach((report) => {
            if (report.type === 'inbound-rtp') frames = report.framesDecoded ?? report.framesReceived ?? 0;
          });
        } catch {}
      }
      if (cancelled) return;
      if (frames > lastFrames) lastActive = Date.now();
      lastFrames = frames;
      setRemoteVideo(lastActive > 0 && Date.now() - lastActive < 2500);
    }, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [status]);

  const call = useCallback(
    async (number, name = '') => {
      // Ghi nhận cuộc gọi thất bại
      const fail = (error) => {
        setCallError(error);
        logFailedCall({ caller: extension, callee: number, reason: failedCallReason(error) }).catch(() => {});
      };

      if (String(number) === String(extension) || isOwnNumber(number)) {
        setCallError(softphoneError('softphone.selfCall'));
        return;
      }

      if (isOutsideNumber(number) && !canCallOutside(getSessionUser().role)) {
        setCallError(softphoneError('softphone.outsideNotAllowed'));
        return;
      }

      if (!userRef.current || !registeredRef.current) {
        fail(softphoneError('softphone.notRegistered'));
        return;
      }

      if (dialWaitRef.current) return;

      hangingUpRef.current = false;
      unreachableRef.current = null;
      forceVoicemailRef.current = false;
      setCallBusy(false);
      calleeOfflineRef.current = false;
      setCalleeOffline(false);
      callStartRef.current = Date.now();
      callNumberRef.current = String(number);
      inviteSentRef.current = 0;
      ringingSeenRef.current = false;
      outgoingRingingRef.current = true;
      setCallError('');
      setPeer({ number: String(number), name, incoming: false });
      setStatus('calling');

      const wait = { cancelled: false, timer: null, resolve: null, stopTone: null };
      dialWaitRef.current = wait;
      if (isInternalNumber(number)) {
        const [settings, busy] = await Promise.all([
          fetchVoicemailSettings().catch(() => null),
          checkExtensionBusy(userRef.current?.sessionManager?.userAgent, number, domain),
        ]);
        if (wait.cancelled) return;
        vmSettingsRef.current = settings;
        const ringSeconds = settings?.ringTimes?.[String(number)] ?? settings?.ringDefault ?? null;
        if (busy && ringSeconds) {
          console.info(`[hộp thư] gọi ${number}: người nhận đang bận, đổ chuông ${ringSeconds}s rồi vào hộp thư`);
          wait.stopTone = startRingback(ringSeconds);
          await new Promise((resolve) => {
            wait.resolve = resolve;
            wait.timer = setTimeout(resolve, ringSeconds * 1000);
          });
          if (wait.cancelled) return;
          wait.stopTone?.();
          const stillBusy = await checkExtensionBusy(userRef.current?.sessionManager?.userAgent, number, domain);
          if (wait.cancelled) return;
          if (stillBusy === false) console.info(`[hộp thư] gọi ${number}: người nhận vừa rảnh, gọi bình thường`);
          else forceVoicemailRef.current = true;
        }
      }
      if (wait.cancelled) return;
      const mic = await ensureMicPermission();
      if (wait.cancelled) {
        stopStream(mic);
        return;
      }
      dialWaitRef.current = null;
      stopStream(pendingMicRef.current);
      pendingMicRef.current = mic;
      try {
        await userRef.current.call(
          `sip:${number}@${domain}`,
          { earlyMedia: true },
          {
            requestDelegate: {
              // Xử lý early media
              onProgress: (response) => {
                logSipResponse(response.message, callStartRef.current);
                const { statusCode } = response.message;
                if (statusCode === 180) ringingSeenRef.current = true;
                if (
                  (statusCode === 180 || statusCode === 183) &&
                  isInternalNumber(number) &&
                  !forceVoicemailRef.current
                ) {
                  startLocalRingback();
                }
              },
              // Hộp thư thoại nhấc máy
              onAccept: (response) => {
                logSipResponse(response.message, callStartRef.current);
                const answeredBy = assertedPeer(response.message);
                if (isVoicemailMarker(answeredBy) || (!isInternalNumber(number) && isCarrierVoicemail(answeredBy))) {
                  voicemailSignalled(userRef.current);
                }
              },
              onReject: (response) => {
                logSipResponse(response.message, callStartRef.current);
                const { statusCode, reasonPhrase } = response.message;
                if (statusCode === 487 && hangingUpRef.current) return;
                if (BUSY_CODES.has(statusCode) && isInternalNumber(number) && !hangingUpRef.current) {
                  unreachableRef.current = {
                    error: softphoneError('softphone.busy'),
                    caller: extension,
                    callee: number,
                    busy: true,
                  };
                  return;
                }
                const error = softphoneError('softphone.sip', { reason: describeSipFailure(statusCode, reasonPhrase) });
                if (UNREACHABLE_CODES.has(statusCode) && !hangingUpRef.current) {
                  unreachableRef.current = { error, caller: extension, callee: number };
                  return;
                }
                fail(error);
              },
            },
          }
        );
        inviteSentRef.current = Date.now();
      } catch (e) {
        stopLocalRingback();
        stopStream(pendingMicRef.current);
        pendingMicRef.current = null;
        outgoingRingingRef.current = false;
        fail(describeCallError(e));
        setPeer(null);
        setStatus(registeredRef.current ? 'registered' : 'offline');
      }
    },
    [domain, extension, voicemailSignalled, startLocalRingback, stopLocalRingback]
  );

  const answer = useCallback(async () => {
    const session = userRef.current?.session;
    const mic = await ensureMicPermission();
    if (!session || userRef.current?.session !== session || session.state !== SessionState.Initial) {
      stopStream(mic);
      return;
    }
    stopStream(pendingMicRef.current);
    pendingMicRef.current = mic;
    try {
      await userRef.current?.answer();
    } catch (e) {
      stopStream(pendingMicRef.current);
      pendingMicRef.current = null;
      console.error('Trả lời cuộc gọi thất bại:', e);
      setCallError(describeCallError(e));
      setPeer(null);
      setStatus('registered');
    }
  }, []);

  const hangup = useCallback(() => {
    hangingUpRef.current = true;
    if (cancelDialWait()) return Promise.resolve();
    if (unreachableTimerRef.current) {
      finishUnreachable();
      return Promise.resolve();
    }
    return userRef.current?.hangup().catch(() => {});
  }, [finishUnreachable, cancelDialWait]);
  const mute = useCallback(() => userRef.current?.mute(), []);
  const unmute = useCallback(() => userRef.current?.unmute(), []);

  // Tắt / bật micro
  const toggleMute = useCallback(() => {
    const user = userRef.current;
    if (!activeCall(user)) return;
    const next = !mutedRef.current;
    mutedRef.current = next;
    applySenderState(user, next, heldRef.current);
    setMuted(next);
  }, []);

  // Giữ máy / tiếp tục
  const toggleHold = useCallback(() => {
    const user = userRef.current;
    if (!activeCall(user) || holdPendingRef.current !== null || cameraBusyRef.current || transferPendingRef.current)
      return;
    const target = !heldRef.current;
    holdPendingRef.current = target;
    setHoldPending(true);
    setHoldError('');
    (target ? user.hold() : user.unhold())
      .then(() => applySenderState(user, mutedRef.current, holdPendingRef.current ?? heldRef.current))
      .catch(() => {
        if (holdPendingRef.current !== target) return;
        holdPendingRef.current = null;
        applySenderState(user, mutedRef.current, heldRef.current);
        setHoldPending(false);
        setHoldError(softphoneError(target ? 'softphone.holdFailed' : 'softphone.resumeFailed'));
      });
  }, []);

  // Chuyển tiếp cuộc gọi đang nói
  const transfer = useCallback(
    (target) => {
      const user = userRef.current;
      const session = activeCall(user)?.session;
      if (!session || transferPendingRef.current || holdPendingRef.current !== null || cameraBusyRef.current)
        return false;

      const number = String(target ?? '').trim();
      const peerNumber = String(peerRef.current?.number || session.remoteIdentity?.uri?.user || '');
      const uri =
        TRANSFER_TARGET.test(number) && number !== extension && number !== peerNumber
          ? UserAgent.makeURI(`sip:${encodeURIComponent(number)}@${domain}`)
          : undefined;
      if (!uri) {
        setTransferError(softphoneError('softphone.transferInvalid'));
        return false;
      }

      // Kết thúc chờ
      const finish = (error) => {
        if (userRef.current?.session !== session) return;
        clearTimeout(transferTimerRef.current);
        transferTimerRef.current = null;
        transferPendingRef.current = false;
        setTransferPending(false);
        if (error) setTransferError(error);
      };
      const failed = (reason) => finish(softphoneError('softphone.transferFailed', { reason }));

      transferPendingRef.current = true;
      setTransferPending(true);
      setTransferError('');
      clearTimeout(transferTimerRef.current);
      transferTimerRef.current = setTimeout(() => finish(), TRANSFER_TIMEOUT_MS);

      session
        .refer(uri, {
          requestDelegate: {
            onReject: (response) => {
              const { statusCode, reasonPhrase } = response.message;
              failed(describeSipFailure(statusCode, reasonPhrase));
            },
          },
          // Tự trả lời NOTIFY
          onNotify: (notification) => {
            notification.accept().catch(() => {});
            const result = sipfragStatus(notification);
            if (!result || result.code < 200) return;
            if (result.code >= 300) {
              failed(describeSipFailure(result.code, result.reason));
              return;
            }
            clearTimeout(transferTimerRef.current);
            transferTimerRef.current = setTimeout(() => {
              transferTimerRef.current = null;
              if (activeCall(userRef.current)?.session !== session) return;
              hangingUpRef.current = true;
              userRef.current.hangup().catch(() => {});
            }, TRANSFER_HANGUP_MS);
          },
        })
        .catch((e) => failed(e?.message || ''));
      return true;
    },
    [domain, extension]
  );

  // Bật / tắt camera
  const toggleCamera = useCallback(async () => {
    const current = activeCall(userRef.current);
    if (
      !current ||
      cameraBusyRef.current ||
      heldRef.current ||
      holdPendingRef.current !== null ||
      transferPendingRef.current
    )
      return;
    const { session, pc } = current;
    setCameraError('');

    if (cameraRef.current?.track) {
      const { sender } = cameraRef.current;
      releaseCamera();
      cameraRef.current = { track: null, sender };
      sender.replaceTrack(null).catch(() => {});
      return;
    }

    cameraBusyRef.current = true;
    let track = null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      [track] = stream.getVideoTracks();
      if (activeCall(userRef.current)?.session !== session) {
        track.stop();
        return;
      }

      let sender = cameraRef.current?.sender;
      if (sender && isSending(pc, sender)) {
        await sender.replaceTrack(track);
      } else {
        sender = pc.addTrack(track, stream);
        try {
          await renegotiate(session);
        } catch (e) {
          if (pc.signalingState !== 'closed') pc.removeTrack(sender);
          throw Object.assign(new Error(e?.message), {
            softphone: softphoneError('softphone.videoFailed', { detail: e?.message || '' }),
          });
        }
        if (!isSending(pc, sender)) {
          if (pc.signalingState !== 'closed') pc.removeTrack(sender);
          throw Object.assign(new Error('video not enabled'), {
            softphone: softphoneError('softphone.videoNotEnabled'),
          });
        }
      }
      if (activeCall(userRef.current)?.session !== session) {
        track.stop();
        return;
      }
      cameraRef.current = { track, sender };
      setLocalStream(stream);
      setCameraOn(true);
    } catch (e) {
      track?.stop();
      setCameraError(e?.softphone || (track ? rawError(e.message) : describeCameraError(e)));
    } finally {
      cameraBusyRef.current = false;
    }
  }, [releaseCamera]);

  // Bắt đầu ghi âm cuộc gọi đang nói
  const startRecording = useCallback(() => {
    const current = activeCall(userRef.current);
    if (!current || recordRef.current || RECORD_MIME_TYPE === null || vmRef.current) return;
    const { pc } = current;
    const AudioContextClass = getAudioContextClass();
    let ctx = null;
    try {
      ctx = new AudioContextClass();
      const destination = ctx.createMediaStreamDestination();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      const connected = new Set();
      // Nối một track tiếng vào bản ghi
      const connect = (track) => {
        if (!track || track.kind !== 'audio' || track.readyState !== 'live' || connected.has(track.id)) return;
        connected.add(track.id);
        const source = ctx.createMediaStreamSource(new MediaStream([track]));
        source.connect(destination);
        source.connect(analyser);
      };
      pc.getSenders().forEach((sender) => connect(sender.track));
      pc.getReceivers().forEach((receiver) => connect(receiver.track));
      // Tổng đài thêm luồng tiếng mới giữa cuộc gọi
      const onTrack = (e) => connect(e.track);
      pc.addEventListener('track', onTrack);

      const recorder = new MediaRecorder(destination.stream, {
        ...(RECORD_MIME_TYPE && { mimeType: RECORD_MIME_TYPE }),
        audioBitsPerSecond: RECORD_BITRATE,
      });
      const rec = {
        recorder,
        ctx,
        analyser,
        chunks: [],
        bytes: 0,
        startedAt: Date.now(),
        stoppedAt: 0,
        peer: null,
        timer: null,
        finished: false,
        cleanup: () => pc.removeEventListener('track', onTrack),
      };
      recorder.ondataavailable = (e) => {
        if (!e.data?.size) return;
        rec.chunks.push(e.data);
        rec.bytes += e.data.size;
        if (rec.bytes >= RECORD_SAFE_BYTES && recordRef.current === rec) stopRecording();
      };
      recorder.onstop = () => {
        if (recordRef.current === rec) stopRecording();
        else finishRecording(rec);
      };
      recorder.onerror = () => {
        setRecordingError(softphoneError('softphone.recordFailed'));
        if (recordRef.current === rec) stopRecording();
      };
      recorder.start(RECORD_TIMESLICE_MS);
      rec.timer = setTimeout(() => {
        if (recordRef.current === rec) stopRecording();
      }, RECORD_MAX_MS);
      recordRef.current = rec;
      ctx.resume().catch(() => {});
      setRecordingError('');
      setRecordingStartedAt(rec.startedAt);
    } catch {
      ctx?.close().catch(() => {});
      setRecordingError(softphoneError('softphone.recordFailed'));
    }
  }, [stopRecording, finishRecording]);

  // Nút ghi âm
  const toggleRecording = useCallback(() => {
    const rec = recordRef.current;
    if (rec) {
      if (Date.now() - rec.startedAt < RECORD_MIN_MS) return;
      stopRecording();
      return;
    }
    startRecording();
  }, [startRecording, stopRecording]);

  // Mức âm thanh đang ghi cho thanh đo
  const getRecordingLevel = useCallback(() => {
    const analyser = recordRef.current?.analyser || vmRef.current?.mic;
    return analyser ? analyserLevel(analyser) : 0;
  }, []);

  // Lưu lại các bản ghi chưa lưu được
  const retryRecordingSave = useCallback(() => {
    const items = unsavedRecordsRef.current;
    if (!items.length) return;
    unsavedRecordsRef.current = [];
    saveRecordings(items);
  }, [saveRecordings]);

  // Đóng thông báo lưu bản ghi
  const dismissRecordingSave = useCallback(() => {
    unsavedRecordsRef.current = [];
    setRecordingSave(null);
  }, []);

  return {
    status,
    error,
    callError,
    callBusy,
    calleeOffline,
    call,
    hangup,
    answer,
    mute,
    unmute,
    peer,
    answeredAt,
    muted,
    toggleMute,
    held,
    holdPending,
    holdError,
    toggleHold,
    transfer,
    transferPending,
    transferError,
    peerChanged,
    cameraOn,
    cameraError,
    toggleCamera,
    localStream,
    remoteStream,
    remoteVideo,
    recordingSupported: RECORDING_SUPPORTED,
    recordingStartedAt,
    recordingError,
    toggleRecording,
    recordingSave,
    retryRecordingSave,
    dismissRecordingSave,
    voicemail,
    getRecordingLevel,
  };
}
