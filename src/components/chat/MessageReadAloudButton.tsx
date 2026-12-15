import React, { useEffect, useState } from 'react';
import { Volume2, Pause, Play, Square } from 'lucide-react';
import { ttsService, TTSState } from '../../services/ttsService';
import { useToast } from '../../context/ToastContext';

interface MessageReadAloudButtonProps {
  messageId: string;
  text: string;
  alignRight?: boolean;
}

export const MessageReadAloudButton: React.FC<MessageReadAloudButtonProps> = ({
  messageId,
  text,
  alignRight = false,
}) => {
  const [ttsState, setTtsState] = useState<TTSState>(() => ttsService.getState());
  const { showError } = useToast();

  useEffect(() => {
    return ttsService.subscribe(setTtsState);
  }, []);

  if (!text.trim()) return null;

  const isThisMessage = ttsState.activeId === messageId;
  const isSpeaking = isThisMessage && ttsState.status === 'speaking';
  const isPaused = isThisMessage && ttsState.status === 'paused';

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!ttsService.isSupported()) {
      showError('Voice read-aloud is not supported on this browser.');
      return;
    }
    const ok = ttsService.togglePlayPause(messageId, text);
    if (!ok) {
      showError('Voice read-aloud is unavailable right now.');
    }
  };

  const handleStop = (e: React.MouseEvent) => {
    e.stopPropagation();
    ttsService.stop();
  };

  return (
    <div
      className={`mt-0.5 flex items-center gap-1 px-1 ${
        alignRight ? 'justify-end' : 'justify-start'
      }`}
    >
      {isSpeaking || isPaused ? (
        <div className="inline-flex items-center gap-1 rounded-full bg-slate-100/90 dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70 px-1.5 py-0.5">
          <button
            type="button"
            onClick={handleToggle}
            className="inline-flex items-center justify-center p-0.5 text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 cursor-pointer"
            title={isSpeaking ? 'Pause reading' : 'Resume reading'}
            aria-label={isSpeaking ? 'Pause reading aloud' : 'Resume reading aloud'}
          >
            {isSpeaking ? (
              <Pause className="w-3 h-3 fill-current" />
            ) : (
              <Play className="w-3 h-3 fill-current" />
            )}
          </button>
          <button
            type="button"
            onClick={handleStop}
            className="inline-flex items-center justify-center p-0.5 text-slate-500 hover:text-rose-500 dark:text-slate-400 dark:hover:text-rose-400 cursor-pointer"
            title="Stop reading"
            aria-label="Stop reading aloud"
          >
            <Square className="w-2.5 h-2.5 fill-current" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={handleToggle}
          className="inline-flex items-center justify-center p-0.5 rounded text-slate-400/80 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300 opacity-70 hover:opacity-100 transition-opacity cursor-pointer"
          title="Listen to message"
          aria-label="Read message aloud"
        >
          <Volume2 className="w-3 h-3" />
        </button>
      )}
    </div>
  );
};
