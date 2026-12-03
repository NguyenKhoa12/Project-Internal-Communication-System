import { useEffect } from 'react';
import { Phone, PhoneOff } from 'lucide-react';
import Avatar from '@/components/common/Avatar';
import { usePreferences } from '@/context/preferences';
import { useSoftphoneContext } from '@/context/softphone';
import { getCallPeer } from '@/utils/phone';
import { getRingVolume } from '@/services/settingsService';
import './IncomingCallBar.css';

const RING_GAIN = 0.35;
const RING_BURSTS = [0, 0.5];
const RING_BURST_S = 0.4;

function useRingtone(active) {
  useEffect(() => {
    if (!active) return undefined;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return undefined;

    const ctx = new AudioCtx();
    ctx.resume?.().catch(() => {});

    const beep = () => {
      try {
        const start = ctx.currentTime;
        const level = RING_GAIN * getRingVolume();
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0, start);
        RING_BURSTS.forEach((offset) => {
          const on = start + offset;
          const off = on + RING_BURST_S;
          gain.gain.setValueAtTime(0, on);
          gain.gain.linearRampToValueAtTime(level, on + 0.02);
          gain.gain.setValueAtTime(level, off - 0.03);
          gain.gain.linearRampToValueAtTime(0, off);
        });
        gain.connect(ctx.destination);
        const end = start + RING_BURSTS[RING_BURSTS.length - 1] + RING_BURST_S + 0.05;
        [440, 480].forEach((freq) => {
          const osc = ctx.createOscillator();
          osc.frequency.value = freq;
          osc.connect(gain);
          osc.start(start);
          osc.stop(end);
        });
      } catch {}
    };

    beep();
    const timer = setInterval(beep, 2000);
    return () => {
      clearInterval(timer);
      ctx.close().catch(() => {});
    };
  }, [active]);
}

function IncomingCallBar() {
  const { t } = usePreferences();
  const phone = useSoftphoneContext();
  const ringing = phone.status === 'ringing';

  useRingtone(ringing);

  if (!ringing) return null;

  const peer = getCallPeer(phone.peer);
  const name = peer.name || t('call.unknown');

  return (
    <div className="incoming-bar" role="alert">
      <Avatar name={name} extension={peer.extension} size={38} />
      <div className="incoming-text">
        <strong>{name}</strong>
        <span>
          {peer.number && peer.number !== name ? `${t('call.incoming')} · ${peer.number}` : t('call.incoming')}
        </span>
      </div>
      <button className="incoming-btn decline" onClick={phone.hangup} title={t('call.decline')}>
        <PhoneOff size={20} />
      </button>
      <button className="incoming-btn accept" onClick={phone.answer} title={t('call.answer')}>
        <Phone size={20} />
      </button>
    </div>
  );
}

export default IncomingCallBar;
