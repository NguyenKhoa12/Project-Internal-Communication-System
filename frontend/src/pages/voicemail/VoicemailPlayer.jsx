import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { formatAudioTime } from '@/utils/chatFiles';

// Thanh nghe bản ghi
function VoicemailPlayer({ src, label, fallbackDuration = 0, t }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(fallbackDuration);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    if (!playing) return undefined;
    let frame = 0;
    const tick = () => {
      if (audioRef.current) setTime(audioRef.current.currentTime);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  };

  const seek = (e) => {
    const value = Number(e.target.value);
    if (audioRef.current) audioRef.current.currentTime = value;
    setTime(value);
  };

  const toggleMute = () => {
    const next = !muted;
    if (audioRef.current) audioRef.current.muted = next;
    setMuted(next);
  };

  const percent = duration ? Math.min(100, (time / duration) * 100) : 0;
  return (
    <div className="vm-player" role="group" aria-label={label}>
      <button
        type="button"
        className="vm-player-btn"
        onClick={toggle}
        aria-label={playing ? t('chat.pause') : t('chat.play')}
        title={playing ? t('chat.pause') : t('chat.play')}
      >
        {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
      </button>
      <span className="vm-player-time">{formatAudioTime(time)}</span>
      <input
        type="range"
        className="vm-player-seek"
        min={0}
        max={duration || 0}
        step={0.01}
        value={Math.min(time, duration || 0)}
        onChange={seek}
        disabled={!duration}
        style={{ '--progress': `${percent}%` }}
        aria-label={t('chat.audioPosition')}
        aria-valuetext={`${formatAudioTime(time)} / ${formatAudioTime(duration)}`}
      />
      <span className="vm-player-time">{formatAudioTime(duration)}</span>
      <button
        type="button"
        className="vm-player-btn ghost"
        onClick={toggleMute}
        aria-pressed={muted}
        aria-label={muted ? t('voicemailPage.unmute') : t('voicemailPage.mute')}
        title={muted ? t('voicemailPage.unmute') : t('voicemailPage.mute')}
      >
        {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
      </button>
      <audio
        ref={audioRef}
        src={src}
        autoPlay
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={(e) => {
          setPlaying(false);
          setTime(e.currentTarget.currentTime);
        }}
        onEnded={() => {
          setPlaying(false);
          setTime(0);
          if (audioRef.current) audioRef.current.currentTime = 0;
        }}
        onTimeUpdate={(e) => {
          if (!playing) setTime(e.currentTarget.currentTime);
        }}
        onLoadedMetadata={(e) => {
          const value = e.currentTarget.duration;
          if (Number.isFinite(value) && value > 0) setDuration(value);
        }}
        onDurationChange={(e) => {
          const value = e.currentTarget.duration;
          if (Number.isFinite(value) && value > 0) setDuration(value);
        }}
      />
    </div>
  );
}

export default VoicemailPlayer;
