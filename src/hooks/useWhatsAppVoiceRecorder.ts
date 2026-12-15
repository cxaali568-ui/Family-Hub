import { useCallback, useEffect, useRef, useState } from 'react';

interface UseWhatsAppVoiceRecorderOptions {
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  onSendBlob: (
    blob: Blob,
    durationSeconds: number,
    options: { viewOnce: boolean }
  ) => Promise<void>;
  onError: (message: string) => void;
}

const LOCK_THRESHOLD_PX = -55;
const CANCEL_THRESHOLD_PX = -85;
const HOLD_VS_TAP_MS = 320;

export function useWhatsAppVoiceRecorder({
  textareaRef,
  onSendBlob,
  onError,
}: UseWhatsAppVoiceRecorderOptions) {
  const [isRecording, setIsRecording] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [viewOnce, setViewOnce] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  const isRecordingRef = useRef(false);
  const isLockedRef = useRef(false);
  const isPausedRef = useRef(false);
  const viewOnceRef = useRef(false);
  const secondsRef = useRef(0);

  const pointerDownRef = useRef(false);
  const gestureCancelledRef = useRef(false);
  const gestureStartRef = useRef<{ x: number; y: number; time: number }>({
    x: 0,
    y: 0,
    time: 0,
  });
  const wasTextareaFocusedRef = useRef(false);

  const clearTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const stopTracks = () => {
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach((t) => t.stop());
      audioStreamRef.current = null;
    }
    setStream(null);
  };

  const resetState = useCallback(() => {
    clearTimer();
    stopTracks();
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
    isRecordingRef.current = false;
    isLockedRef.current = false;
    isPausedRef.current = false;
    viewOnceRef.current = false;
    secondsRef.current = 0;
    setIsRecording(false);
    setIsLocked(false);
    setIsPaused(false);
    setViewOnce(false);
    setSeconds(0);
    setDragOffset({ x: 0, y: 0 });
  }, []);

  const keepKeyboardIfOpen = useCallback(() => {
    if (!wasTextareaFocusedRef.current) return;
    const el = textareaRef?.current;
    if (!el) return;
    if (document.activeElement !== el) {
      try {
        el.focus({ preventScroll: true });
      } catch {
        el.focus();
      }
    }
  }, [textareaRef]);

  const cancelRecording = useCallback(() => {
    clearTimer();
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.onstop = null;
      try {
        rec.stop();
      } catch {}
    }
    resetState();
    keepKeyboardIfOpen();
  }, [keepKeyboardIfOpen, resetState]);

  const selectedMimeRef = useRef<string>('audio/webm');

  const sendRecording = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (!rec) {
      resetState();
      return;
    }
    clearTimer();

    const duration = secondsRef.current;
    const useViewOnce = viewOnceRef.current;

    const finalizeAndSend = async () => {
      const firstChunkType = audioChunksRef.current[0]?.type;
      const resolvedMime =
        rec.mimeType || firstChunkType || selectedMimeRef.current || 'audio/webm';
      const audioBlob = new Blob(audioChunksRef.current, { type: resolvedMime });
      resetState();

      if (audioBlob.size < 120) {
        return;
      }

      try {
        await onSendBlob(audioBlob, Math.max(1, duration), { viewOnce: useViewOnce });
      } catch (err: any) {
        onError(err?.message || 'Failed to send voice message.');
      }
    };

    if (rec.state === 'inactive') {
      finalizeAndSend();
      return;
    }

    rec.onstop = () => {
      finalizeAndSend();
    };
    try {
      if (rec.state === 'recording' && typeof rec.requestData === 'function') {
        try {
          rec.requestData();
        } catch {}
      }
      rec.stop();
    } catch {
      finalizeAndSend();
    }
  }, [onError, onSendBlob, resetState]);

  const togglePause = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (!rec || rec.state === 'inactive') return;
    if (isPausedRef.current) {
      if (typeof rec.resume === 'function' && rec.state === 'paused') {
        rec.resume();
      }
      isPausedRef.current = false;
      setIsPaused(false);
    } else {
      if (typeof rec.pause === 'function' && rec.state === 'recording') {
        rec.pause();
      }
      isPausedRef.current = true;
      setIsPaused(true);
    }
  }, []);

  const toggleViewOnce = useCallback(() => {
    setViewOnce((prev) => {
      const next = !prev;
      viewOnceRef.current = next;
      return next;
    });
  }, []);

  const beginCapture = useCallback(
    async (lockImmediately: boolean) => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        onError('Voice recording is not supported in this browser.');
        return;
      }

      if (isRecordingRef.current) return;

      // Pause any playing voice note or TTS read-aloud before opening mic
      try {
        window.dispatchEvent(new CustomEvent('familyhub:stop-playback'));
      } catch {}

      gestureCancelledRef.current = false;
      isLockedRef.current = lockImmediately;
      setIsLocked(lockImmediately);

      try {
        const speechConstraints: MediaTrackConstraints = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: { ideal: 1 },
          sampleRate: { ideal: 48000 },
          sampleSize: { ideal: 16 },
        };

        let mediaStream: MediaStream;
        try {
          mediaStream = await navigator.mediaDevices.getUserMedia({ audio: speechConstraints });
        } catch (constraintErr: any) {
          if (
            constraintErr?.name === 'OverconstrainedError' ||
            constraintErr?.name === 'TypeError'
          ) {
            mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          } else {
            throw constraintErr;
          }
        }

        // Restore keyboard focus right after permission/getUserMedia if user had keyboard open
        keepKeyboardIfOpen();

        if (gestureCancelledRef.current) {
          mediaStream.getTracks().forEach((t) => t.stop());
          return;
        }

        audioStreamRef.current = mediaStream;
        audioChunksRef.current = [];

        const preferredMimes = [
          'audio/webm;codecs=opus',
          'audio/webm',
          'audio/mp4;codecs=mp4a.40.2',
          'audio/mp4',
          'audio/ogg;codecs=opus',
        ];
        const chosenMime =
          typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
            ? preferredMimes.find((m) => MediaRecorder.isTypeSupported(m)) || ''
            : '';

        selectedMimeRef.current = chosenMime || 'audio/webm';

        const optionsWithBitrate: MediaRecorderOptions = {
          audioBitsPerSecond: 64000,
          ...(chosenMime ? { mimeType: chosenMime } : {}),
        };

        let recorder: MediaRecorder;
        try {
          recorder = new MediaRecorder(mediaStream, optionsWithBitrate);
        } catch {
          try {
            recorder = chosenMime
              ? new MediaRecorder(mediaStream, { mimeType: chosenMime })
              : new MediaRecorder(mediaStream);
          } catch {
            recorder = new MediaRecorder(mediaStream);
          }
        }
        if (recorder.mimeType) {
          selectedMimeRef.current = recorder.mimeType;
        }
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) {
            audioChunksRef.current.push(event.data);
          }
        };

        // Larger timeslice avoids fragmented headers/crackling on mobile encoders
        recorder.start(1000);
        isRecordingRef.current = true;
        isPausedRef.current = false;
        secondsRef.current = 0;

        setStream(mediaStream);
        setIsRecording(true);
        setIsPaused(false);
        setSeconds(0);

        // If user already released quickly while getUserMedia was resolving, lock into 2-row sheet
        if (!pointerDownRef.current && !isLockedRef.current) {
          const heldMs = Date.now() - gestureStartRef.current.time;
          if (heldMs < HOLD_VS_TAP_MS) {
            isLockedRef.current = true;
            setIsLocked(true);
          } else {
            // Held long and released before recorder started -> cancel cleanly
            recorder.onstop = null;
            try {
              recorder.stop();
            } catch {}
            resetState();
            return;
          }
        }

        clearTimer();
        timerRef.current = setInterval(() => {
          if (!isPausedRef.current) {
            secondsRef.current += 1;
            setSeconds(secondsRef.current);
          }
        }, 1000);
      } catch (err: any) {
        console.warn('Microphone capture error:', err);
        resetState();
        const errName = err?.name || '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          onError('Microphone permission denied. Allow mic access in browser settings.');
        } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          onError('No microphone found on this device.');
        } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
          onError('Microphone is busy in another app or call.');
        } else if (errName === 'SecurityError') {
          onError('Voice recording requires a secure HTTPS connection.');
        } else {
          onError('Please allow microphone permission to record voice notes.');
        }
      }
    },
    [keepKeyboardIfOpen, onError, resetState]
  );

  const handleMicPointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();

      // Capture whether the user currently had the keyboard / textarea focused
      const el = textareaRef?.current;
      wasTextareaFocusedRef.current = Boolean(el && document.activeElement === el);

      if (cleanupListenersRef.current) {
        cleanupListenersRef.current();
        cleanupListenersRef.current = null;
      }

      pointerDownRef.current = true;
      gestureCancelledRef.current = false;
      gestureStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        time: Date.now(),
      };
      setDragOffset({ x: 0, y: 0 });

      const onPointerMove = (moveEvt: PointerEvent) => {
        if (!pointerDownRef.current || isLockedRef.current || gestureCancelledRef.current) return;

        const dx = moveEvt.clientX - gestureStartRef.current.x;
        const dy = moveEvt.clientY - gestureStartRef.current.y;

        setDragOffset({
          x: Math.max(-120, Math.min(0, dx)),
          y: Math.max(-90, Math.min(0, dy)),
        });

        // Slide UP -> Lock recording so lifting finger continues voice
        if (dy <= LOCK_THRESHOLD_PX) {
          isLockedRef.current = true;
          setIsLocked(true);
          setDragOffset({ x: 0, y: 0 });
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate(18);
          }
          return;
        }

        // Slide LEFT -> Cancel & delete voice recording immediately
        if (dx <= CANCEL_THRESHOLD_PX) {
          gestureCancelledRef.current = true;
          pointerDownRef.current = false;
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate([15, 25, 15]);
          }
          cancelRecording();
          if (cleanupListenersRef.current) {
            cleanupListenersRef.current();
            cleanupListenersRef.current = null;
          }
        }
      };

      const onPointerEnd = (endEvt: PointerEvent) => {
        pointerDownRef.current = false;
        setDragOffset({ x: 0, y: 0 });

        if (cleanupListenersRef.current) {
          cleanupListenersRef.current();
          cleanupListenersRef.current = null;
        }

        if (gestureCancelledRef.current || isLockedRef.current) {
          return;
        }

        const dx = endEvt.clientX - gestureStartRef.current.x;
        const dy = endEvt.clientY - gestureStartRef.current.y;
        const heldMs = Date.now() - gestureStartRef.current.time;

        // Quick tap without dragging -> lock into the 2-row WhatsApp sheet
        if (heldMs < HOLD_VS_TAP_MS && Math.abs(dx) < 14 && Math.abs(dy) < 14) {
          isLockedRef.current = true;
          setIsLocked(true);
          return;
        }

        // Held and released without locking or swiping left -> send if active
        if (isRecordingRef.current) {
          if (secondsRef.current < 1 && heldMs < 700) {
            cancelRecording();
          } else {
            // Brief delay to allow final audio chunk to flush before stop()
            setTimeout(() => {
              if (isRecordingRef.current && !isLockedRef.current && !gestureCancelledRef.current) {
                sendRecording();
              }
            }, 90);
          }
        }
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerEnd);
      window.addEventListener('pointercancel', onPointerEnd);

      cleanupListenersRef.current = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerEnd);
        window.removeEventListener('pointercancel', onPointerEnd);
      };

      beginCapture(false);
    },
    [beginCapture, cancelRecording, sendRecording, textareaRef]
  );

  // Clean up on unmount
  useEffect(() => {
    return () => {
      if (cleanupListenersRef.current) {
        cleanupListenersRef.current();
      }
      clearTimer();
      const rec = mediaRecorderRef.current;
      if (rec && rec.state !== 'inactive') {
        rec.onstop = null;
        try {
          rec.stop();
        } catch {}
      }
      if (audioStreamRef.current) {
        audioStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  return {
    isRecording,
    isLocked,
    isPaused,
    viewOnce,
    seconds,
    stream,
    dragOffset,
    handleMicPointerDown,
    togglePause,
    toggleViewOnce,
    cancelRecording,
    sendRecording,
  };
}
