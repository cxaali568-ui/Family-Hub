import React, { useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

interface WhatsAppVoicePlayerProps {
  url: string;
  fileName?: string;
  isMe: boolean;
  viewOnce?: boolean;
  attachmentId?: string;
}

// WhatsApp-style dotted lead-in + multi-height vertical waveform bars
const WAVEFORM_BARS = [
  14, 14, 14, 14, 14, 40, 68, 92, 52, 84, 96, 44, 76, 88, 38, 94,
  62, 80, 48, 98, 66, 84, 42, 74, 90, 54, 78, 36, 62, 46, 30, 22,
];

const PLAYBACK_RATES = [1, 1.5, 2] as const;

export const WhatsAppVoicePlayer: React.FC<WhatsAppVoicePlayerProps> = ({
  url,
  isMe,
  viewOnce = false,
  attachmentId,
}) => {
  const storageKey = attachmentId ? `familyhub_voice_vo_${attachmentId}` : '';
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rateIndex, setRateIndex] = useState(0);
  const [openedViewOnce, setOpenedViewOnce] = useState<boolean>(() => {
    if (!viewOnce || isMe || !storageKey) return false;
    try {
      return localStorage.getItem(storageKey) === '1';
    } catch {
      return false;
    }
  });
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const waveformRef = useRef<HTMLDivElement | null>(null);

  const playbackRate = PLAYBACK_RATES[rateIndex];

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (viewOnce && !isMe && openedViewOnce) return;
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = playbackRate;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(console.error);
    }
  };

  const handleCycleSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    const nextIdx = (rateIndex + 1) % PLAYBACK_RATES.length;
    setRateIndex(nextIdx);
    if (audioRef.current) {
      audioRef.current.playbackRate = PLAYBACK_RATES[nextIdx];
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const audio = audioRef.current;
    const container = waveformRef.current;
    if (!audio || !container || !audio.duration || !isFinite(audio.duration)) return;

    const rect = container.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    audio.currentTime = ratio * audio.duration;
    setCurrentTime(audio.currentTime);
    setProgress(ratio * 100);
  };

  const handleTimeUpdate = () => {
    const audio = audioRef.current;
    if (!audio) return;
    const cur = audio.currentTime;
    const dur = audio.duration && isFinite(audio.duration) ? audio.duration : 0;
    setCurrentTime(cur);
    if (dur > 0) {
      setProgress(Math.min(100, (cur / dur) * 100));
    }
  };

  const handleLoadedMetadata = () => {
    const audio = audioRef.current;
    if (audio && audio.duration && isFinite(audio.duration)) {
      setDuration(audio.duration);
    }
  };

  const handleEnded = () => {
    setIsPlaying(false);
    setProgress(0);
    setCurrentTime(0);
    if (viewOnce && !isMe) {
      setOpenedViewOnce(true);
      if (storageKey) {
        try {
          localStorage.setItem(storageKey, '1');
        } catch {}
      }
    }
  };

  const formatAudioTime = (sec: number) => {
    if (!sec || !isFinite(sec) || isNaN(sec)) return '0:00';
    const mins = Math.floor(sec / 60);
    const secs = Math.floor(sec % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const displayTime = isPlaying || currentTime > 0 ? currentTime : duration;

  if (viewOnce && !isMe && openedViewOnce) {
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex items-center gap-2 py-1 px-1 text-xs italic opacity-75 select-none min-w-[180px]"
      >
        <span className="w-5 h-5 rounded-full border border-dashed border-current flex items-center justify-center text-[10px] font-bold not-italic">
          1
        </span>
        <span>Opened voice message</span>
      </div>
    );
  }

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="flex items-center gap-2.5 py-0.5 select-none min-w-[235px] sm:min-w-[275px] max-w-[330px]"
    >
      <audio
        ref={audioRef}
        src={url}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onEnded={handleEnded}
        preload="metadata"
      />

      {/* Left Speed Pill (1x / 1.5x / 2x — matches WhatsApp voice bubble) */}
      <button
        type="button"
        onClick={handleCycleSpeed}
        className={`px-2.5 py-1 rounded-full text-[11px] font-bold tracking-tight shrink-0 cursor-pointer transition-colors active:scale-95 ${
          isMe
            ? 'bg-white/25 hover:bg-white/35 text-white'
            : 'bg-slate-500/80 hover:bg-slate-600 text-white dark:bg-slate-600 dark:hover:bg-slate-500'
        }`}
        title="Change playback speed"
        aria-label={`Playback speed ${playbackRate}x`}
      >
        {playbackRate}x
      </button>

      {/* Play / Pause Icon */}
      <button
        type="button"
        onClick={togglePlay}
        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-transform active:scale-90 ${
          isMe
            ? 'text-white hover:bg-white/15'
            : 'text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
        }`}
        aria-label={isPlaying ? 'Pause voice note' : 'Play voice note'}
      >
        {isPlaying ? (
          <Pause className="w-5 h-5 fill-current" />
        ) : (
          <Play className="w-5 h-5 fill-current ml-0.5" />
        )}
      </button>

      {/* Waveform + Scrubber Dot + Duration */}
      <div className="flex-1 min-w-0 pt-1">
        <div
          ref={waveformRef}
          onClick={handleSeek}
          role="slider"
          aria-label="Voice message progress"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          className="relative flex items-center justify-between gap-[2px] h-7 cursor-pointer"
        >
          {WAVEFORM_BARS.map((height, idx) => {
            const barPercent = (idx / Math.max(1, WAVEFORM_BARS.length - 1)) * 100;
            const isPlayed = progress >= barPercent && progress > 0;
            return (
              <span
                key={idx}
                className={`w-[2.5px] rounded-full transition-colors duration-100 ${
                  isPlayed
                    ? isMe
                      ? 'bg-white'
                      : 'bg-slate-700 dark:bg-slate-200'
                    : isMe
                    ? 'bg-white/45'
                    : 'bg-slate-400/55 dark:bg-slate-600'
                }`}
                style={{ height: `${height}%` }}
              />
            );
          })}

          {/* Scrubber Thumb */}
          <span
            className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full shadow-sm pointer-events-none transition-[left] duration-75 ${
              isMe
                ? 'bg-white ring-2 ring-indigo-600/40'
                : 'bg-slate-600 dark:bg-sky-400 ring-2 ring-white dark:ring-slate-800'
            }`}
            style={{ left: `${Math.max(3, Math.min(97, progress))}%` }}
          />
        </div>

        <div
          className={`flex items-center justify-between text-[11px] font-mono tabular-nums mt-0.5 ${
            isMe ? 'text-indigo-100/90' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <span>{formatAudioTime(displayTime)}</span>
          {viewOnce && (
            <span
              className="inline-flex items-center gap-1 text-[10px] font-sans font-semibold opacity-90"
              title="View once voice message"
            >
              <span className="w-3.5 h-3.5 rounded-full border border-dashed border-current flex items-center justify-center text-[9px] font-bold">
                1
              </span>
              <span>Once</span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
