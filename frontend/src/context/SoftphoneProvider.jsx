import { useCallback, useEffect, useRef, useState } from 'react';
import { SoftphoneContext } from './softphone';
import { useSoftphone } from '@/hooks/useSoftphone';
import { getSessionUser, SESSION_CHANGED_EVENT } from '@/services/authService';
import { loadSipConfig } from '@/services/settingsService';
import { PREFS_UPDATED_EVENT } from '@/services/prefsService';
import { recordCall } from '@/services/callService';
import { findStaffByExtension } from '@/services/staffService';

export const SIP_CONFIG_EVENT = 'sip-config-updated';

const LOCK_NAME = 'school-pbx-softphone';
const CHANNEL_NAME = 'school-pbx-softphone';
const ASK_MS = 300;
const BUSY_STATUSES = ['calling', 'incall', 'ringing'];
const hasLocks = () => typeof navigator !== 'undefined' && typeof navigator.locks?.request === 'function';

// Cấu hình SIP
function readConfig() {
  try {
    const user = getSessionUser();
    if (!user?.extension) return null;
    return loadSipConfig(user.extension, user.sipExtension);
  } catch {
    return null;
  }
}

function SoftphoneProvider({ children }) {
  const [config, setConfig] = useState(readConfig);
  const reload = useCallback(() => setConfig(readConfig()), []);

  useEffect(() => {
    window.addEventListener(SIP_CONFIG_EVENT, reload);
    window.addEventListener(SESSION_CHANGED_EVENT, reload);
    window.addEventListener(PREFS_UPDATED_EVENT, reload);
    window.addEventListener('storage', reload);
    return () => {
      window.removeEventListener(SIP_CONFIG_EVENT, reload);
      window.removeEventListener(SESSION_CHANGED_EVENT, reload);
      window.removeEventListener(PREFS_UPDATED_EVENT, reload);
      window.removeEventListener('storage', reload);
    };
  }, [reload]);

  const ready = Boolean(config?.sipExtension && config?.secret);

  const [leader, setLeader] = useState(() => !hasLocks());
  const busyRef = useRef(false);
  const channelRef = useRef(null);

  useEffect(() => {
    if (!hasLocks()) return undefined;
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL_NAME) : null;
    channelRef.current = channel;
    let disposed = false;
    let holding = false;
    let release = null;
    let waitAbort = null;
    let otherBusy = false;
    let askTimer = null;

    // Xin quyền dùng softphone
    const request = (options, waitCtrl = null) => {
      let granted = false;
      navigator.locks
        .request(LOCK_NAME, options, () => {
          granted = true;
          if (waitCtrl && waitAbort === waitCtrl) waitAbort = null;
          holding = true;
          if (!disposed) setLeader(true);
          return new Promise((resolve) => {
            release = resolve;
          });
        })
        .catch(() => {})
        .then(() => {
          if (!granted) return;
          holding = false;
          release = null;
          if (disposed) return;
          setLeader(false);
          wait();
        });
    };

    const wait = () => {
      if (disposed || holding || waitAbort) return;
      const ctrl = new AbortController();
      waitAbort = ctrl;
      request({ signal: ctrl.signal }, ctrl);
    };

    // Giành softphone cho tab đang xem
    const takeOver = () => {
      if (disposed || holding || !channel || document.visibilityState !== 'visible') return;
      otherBusy = false;
      channel.postMessage({ type: 'ask' });
      clearTimeout(askTimer);
      askTimer = setTimeout(() => {
        if (disposed || holding || otherBusy || document.visibilityState !== 'visible') return;
        waitAbort?.abort();
        waitAbort = null;
        request({ steal: true });
      }, ASK_MS);
    };

    if (channel) {
      channel.onmessage = ({ data }) => {
        if (data?.type === 'ask' && holding) channel.postMessage({ type: 'state', busy: busyRef.current });
        else if (data?.type === 'state' && data.busy) otherBusy = true;
        else if (data?.type === 'idle') takeOver();
      };
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') takeOver();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', takeOver);
    wait();
    takeOver();

    return () => {
      disposed = true;
      clearTimeout(askTimer);
      waitAbort?.abort();
      release?.();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', takeOver);
      channel?.close();
      channelRef.current = null;
      setLeader(false);
    };
  }, []);

  const active = leader;
  const phone = useSoftphone({
    wsServer: ready && active ? config.wsServer : '',
    domain: config?.domain,
    extension: config?.sipExtension,
    password: config?.secret,
  });

  const currentCallRef = useRef(null);
  const { status: phoneStatus, peer } = phone;
  useEffect(() => {
    const starting =
      (phoneStatus === 'ringing' && peer?.incoming) || (phoneStatus === 'calling' && peer && !peer.incoming);
    const save = (call) => recordCall({ ...call, name: findStaffByExtension(call.number)?.name || call.name });
    if (starting && currentCallRef.current && currentCallRef.current.incoming !== !!peer.incoming) {
      save(currentCallRef.current);
      currentCallRef.current = null;
    }
    if (starting && !currentCallRef.current) {
      currentCallRef.current = {
        number: peer.number,
        name: peer.name,
        time: new Date().toISOString(),
        incoming: !!peer.incoming,
        answered: false,
      };
      return;
    }
    const current = currentCallRef.current;
    if (!current) return;
    if (phoneStatus === 'incall') {
      current.answered = true;
    } else if (phoneStatus === 'registered' || phoneStatus === 'offline') {
      currentCallRef.current = null;
      save(current);
    }
  }, [phoneStatus, peer]);

  useEffect(() => {
    const busy = BUSY_STATUSES.includes(phoneStatus);
    const wasBusy = busyRef.current;
    busyRef.current = busy;
    if (active && wasBusy && !busy) channelRef.current?.postMessage({ type: 'idle' });
  }, [phoneStatus, active]);

  const standby = ready && !active;

  return <SoftphoneContext.Provider value={{ ...phone, ready, standby, reload }}>{children}</SoftphoneContext.Provider>;
}

export default SoftphoneProvider;
