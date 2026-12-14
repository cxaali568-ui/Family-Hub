import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronUp, Lock, Mic, Pause, Send, Trash2 } from 'lucide-react';

interface WhatsAppRecordingBarProps {
  stream: MediaStream | null;
  seconds: number;
  isLocked: boolean;
  isPaused?: boolean;
  viewOnce?: boolean;
  dragOffset?: { x: number; y: number };
  onTogglePause?: () => void;
  onToggleViewOnce?: () => void;
  onCancel: () => void;
  onSend: () => void;
}

const BAR_COUNT = 44;

function formatTimer(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

export const WhatsAppRecordingBar: React.FC<WhatsAppRecordingBarProps> = ({
  stream,
  seconds,
  isLocked,
  isPaused = false,
  viewOnce = false,
  dragOffset = { x: 0, y: 0 },
  onTogglePause,
  onToggleViewOnce,
  onCancel,
  onSend,
}) => {
  // Start with quiet dots so spoken audio creates the exact bars + dots pattern from WhatsApp
  const [levels, setLevels] = useState<number[]>(() =>
    Array.from({ length: BAR_COUNT }, () => 12)
  );

  useEffect(() => {
    if (!stream || isPaused) return;

    let audioCtx: AudioContext | null = null;
    let rafId = 0;
    let fallbackTimer: ReturnType<typeof setInterval> | null = null;

    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (Ctx) {
        audioCtx = new Ctx();
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.68;
        source.connect(analyser);

        const data = new Uint8Array(analyser.frequencyBinCount);
        let lastTick = 0;

        const updateWave = (now: number) => {
          if (now - lastTick >= 70) {
            lastTick = now;
            analyser.getByteFrequencyData(data);
            const avg =
              data.reduce((sum, val) => sum + val, 0) / Math.max(1, data.length);
            // Quiet gaps stay low (dot), speech rises into vertical bars
            const nextHeight =
              avg < 6
                ? 12
                : Math.max(22, Math.min(98, Math.round((avg / 120) * 100) + 12));
            setLevels((prev) => [...prev.slice(1), nextHeight]);
          }
          rafId = requestAnimationFrame(updateWave);
        };
        rafId = requestAnimationFrame(updateWave);

        return () => {
          if (rafId) cancelAnimationFrame(rafId);
          audioCtx?.close().catch(() => {});
        };
      }
    } catch {}

    fallbackTimer = setInterval(() => {
      const nextHeight = 20 + Math.floor(Math.random() * 58);
      setLevels((prev) => [...prev.slice(1), nextHeight]);
    }, 105);

    return () => {
      if (fallbackTimer) clearInterval(fallbackTimer);
    };
  }, [stream, isPaused]);

  const keepFocus = (e: React.MouseEvent) => {
    e.preventDefault();
  };

  // ==================== HOLD-TO-RECORD GESTURE MODE ====================
  if (!isLocked) {
    const cancelProgress = Math.min(1, Math.abs(Math.min(0, dragOffset.x)) / 85);
    const lockProgress = Math.min(1, Math.abs(Math.min(0, dragOffset.y)) / 55);

    return (
      <div className="relative flex items-center gap-2 select-none">
        {/* Floating Slide-Up-to-Lock Pill above Mic */}
        <div
          className="absolute right-0.5 bottom-14 z-30 flex flex-col items-center gap-1 pointer-events-none transition-transform duration-75"
          style={{
            transform: `translateY(${Math.max(-32, dragOffset.y * 0.45)}px)`,
          }}
        >
          <div
            className={`w-10 py-2.5 rounded-full shadow-lg border flex flex-col items-center justify-center gap-1.5 transition-colors ${
              lockProgress > 0.72
                ? 'bg-emerald-500 text-white border-emerald-400 scale-110'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-200 border-slate-200 dark:border-slate-700'
            }`}
          >
            <Lock className="w-4 h-4" />
            <ChevronUp className="w-3.5 h-3.5 animate-bounce" />
          </div>
        </div>

        {/* Hold Bar: Live Timer + Slide to cancel */}
        <div className="flex-1 flex items-center justify-between gap-3 bg-white dark:bg-slate-800 rounded-full border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 shadow-xs min-w-0 overflow-hidden">
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
            <span className="text-base font-medium text-slate-800 dark:text-slate-100 tabular-nums">
              {formatTimer(seconds)}
            </span>
          </div>

          <div
            className={`flex items-center gap-1 text-xs font-medium whitespace-nowrap transition-colors ${
              cancelProgress > 0.65
                ? 'text-rose-500 font-semibold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
            style={{
              transform: `translateX(${Math.max(-72, dragOffset.x * 0.7)}px)`,
              opacity: Math.max(0.25, 1 - cancelProgress * 0.65),
            }}
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Slide to cancel</span>
          </div>
        </div>

        {/* Active Held Mic Orb */}
        <div
          className="w-12 h-12 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-lg ring-4 ring-emerald-500/25 shrink-0 transition-transform duration-75"
          style={{
            transform: `translate(${Math.max(-44, dragOffset.x * 0.45)}px, ${Math.max(
              -28,
              dragOffset.y * 0.35
            )}px) scale(1.12)`,
          }}
        >
          <Mic className="w-5 h-5" />
        </div>
      </div>
    );
  }

  // ==================== LOCKED 2-ROW WHATSAPP RECORDING SHEET ====================
  return (
    <div className="bg-white dark:bg-slate-900 rounded-[24px] px-3.5 py-3 shadow-sm border border-slate-200/80 dark:border-slate-800 space-y-3 select-none">
      {/* Row 1: Timer + Dotted/Bars Waveform + View-Once (1) Toggle */}
      <div className="flex items-center gap-3">
        <span className="text-[20px] leading-none font-normal text-slate-800 dark:text-slate-100 tabular-nums min-w-[46px] shrink-0">
          {formatTimer(seconds)}
        </span>

        <div
          className="flex-1 flex items-center justify-end gap-[2.5px] h-7 overflow-hidden px-0.5"
          aria-hidden="true"
        >
          {levels.map((val, idx) => {
            const isDot = val <= 16;
            return (
              <span
                key={idx}
                className={`w-[2.5px] rounded-full transition-all duration-100 ${
                  isPaused
                    ? 'bg-slate-300 dark:bg-slate-600'
                    : 'bg-slate-500 dark:bg-slate-400'
                }`}
                style={{ height: isDot ? '3px' : `${Math.max(20, Math.min(100, val))}%` }}
              />
            );
          })}
        </div>

        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={onToggleViewOnce}
          className={`min-w-[40px] min-h-[40px] w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
            viewOnce
              ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400 ring-1 ring-emerald-500/40'
              : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
          }`}
          title={viewOnce ? 'View-once enabled' : 'Set voice message to view once'}
          aria-label="Toggle view once voice message"
          aria-pressed={viewOnce}
        >
          <svg
            viewBox="0 0 24 24"
            className="w-6 h-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {/* Left solid arc */}
            <path d="M12 3a9 9 0 0 0 0 18" />
            {/* Right dotted/dashed arc matching WhatsApp View-Once icon */}
            <path d="M12 3a9 9 0 0 1 0 18" strokeDasharray="1.8 3.2" />
            <text
              x="12"
              y="15.4"
              textAnchor="middle"
              fill="currentColor"
              stroke="none"
              fontSize="10.5"
              fontWeight="700"
              fontFamily="system-ui, sans-serif"
            >
              1
            </text>
          </svg>
        </button>
      </div>

      {/* Row 2: Pink Trash Circle + Wide Pause/Resume Pill + Green Send Button */}
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={onCancel}
          className="w-11 h-11 rounded-full bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 text-rose-500 flex items-center justify-center transition-colors cursor-pointer active:scale-95 shrink-0"
          title="Delete voice recording"
          aria-label="Delete voice recording"
        >
          <Trash2 className="w-5 h-5" />
        </button>

        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={onTogglePause}
          className={`flex-1 h-11 rounded-full flex items-center justify-center gap-2 text-sm font-semibold transition-colors cursor-pointer active:scale-[0.99] ${
            isPaused
              ? 'bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/50 dark:text-rose-300'
              : 'bg-slate-100 hover:bg-slate-200/80 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-100'
          }`}
          title={isPaused ? 'Resume recording' : 'Pause recording'}
          aria-label={isPaused ? 'Resume recording' : 'Pause recording'}
        >
          {isPaused ? (
            <>
              <Mic className="w-4 h-4" />
              <span>Resume</span>
            </>
          ) : (
            <>
              <Pause className="w-4 h-4 fill-current" />
              <span>Pause</span>
            </>
          )}
        </button>

        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={onSend}
          className="w-11 h-11 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white flex items-center justify-center shadow-md cursor-pointer active:scale-95 transition-all shrink-0"
          title="Send voice message"
          aria-label="Send voice message"
        >
          <Send className="w-5 h-5 ml-0.5" />
        </button>
      </div>
    </div>
  );
};
