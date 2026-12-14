import React, { useState, useEffect, useRef } from 'react';
import { useCall } from '../../context/CallContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useBackButtonClose } from '../../hooks/useOverlayDismiss';
import { auth } from '../../lib/firebase';
import { Avatar } from '../ui/Avatar';
import {
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  Mic,
  MicOff,
  MonitorUp,
  SwitchCamera,
  Minimize2,
  Maximize2,
  Sparkles,
  Captions,
  Camera,
  Volume2,
  VolumeX,
  Languages,
  FlipHorizontal2,
  Users,
  SmilePlus,
  AlertCircle,
  SlidersHorizontal,
  Check,
  X,
  RefreshCw,
} from 'lucide-react';

type VideoFilterId = 'normal' | 'warm' | 'cool' | 'vintage' | 'neon';

const VIDEO_FILTERS: Array<{ id: VideoFilterId; label: string; css: string }> = [
  { id: 'normal', label: 'Natural', css: '' },
  { id: 'warm', label: 'Warm Glow', css: 'brightness(1.06) saturate(1.24) sepia(0.14)' },
  { id: 'cool', label: 'Cool Studio', css: 'contrast(1.06) saturate(0.95) hue-rotate(10deg)' },
  { id: 'vintage', label: 'Warm Film', css: 'sepia(0.45) contrast(0.96) brightness(1.02)' },
  { id: 'neon', label: 'Vivid', css: 'saturate(1.45) contrast(1.08)' },
];

const SOUNDBOARD_ITEMS = [
  { emoji: '❤️', label: 'Love' },
  { emoji: '😂', label: 'Haha' },
  { emoji: '👏', label: 'Shabash' },
  { emoji: '🎉', label: 'Celebrate' },
  { emoji: '🔥', label: 'Fire' },
  { emoji: '🥳', label: 'Mubarak' },
];

function formatDuration(sec: number): string {
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${rem.toString().padStart(2, '0')}`;
  }
  return `${mins.toString().padStart(2, '0')}:${rem.toString().padStart(2, '0')}`;
}

const StreamAudioPlayer: React.FC<{
  stream: MediaStream | null;
  unlockTrigger: number;
  onAutoplayBlocked: () => void;
  onPlaybackStarted: () => void;
}> = ({ stream, unlockTrigger, onAutoplayBlocked, onPlaybackStarted }) => {
  const ref = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream || null;
    }
    if (!stream) return;

    el.muted = false;
    el.volume = 1;
    el.play()
      .then(() => {
        onPlaybackStarted();
      })
      .catch((err: any) => {
        if (err?.name === 'NotAllowedError') {
          onAutoplayBlocked();
        }
      });
  }, [stream, unlockTrigger, onAutoplayBlocked, onPlaybackStarted]);

  return <audio ref={ref} autoPlay playsInline className="sr-only" />;
};

const StreamVideoPlayer: React.FC<{
  stream: MediaStream | null;
  muted?: boolean;
  mirrored?: boolean;
  filterCss?: string;
  className?: string;
  videoRefExternal?: React.RefObject<HTMLVideoElement | null>;
}> = ({ stream, muted = false, mirrored = false, filterCss = '', className = '', videoRefExternal }) => {
  const internalRef = useRef<HTMLVideoElement>(null);
  const ref = videoRefExternal || internalRef;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream || null;
    }
    if (stream) {
      el.play().catch(() => {});
    }
  }, [stream, ref]);

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted={muted}
      style={{
        transform: mirrored ? 'scaleX(-1)' : undefined,
        filter: filterCss || undefined,
      }}
      className={className}
    />
  );
};

export const CallOverlay: React.FC = () => {
  const { user } = useAuth();
  const myUid = auth.currentUser?.uid || user?.id || '';
  const { showSuccess, showError } = useToast();
  const {
    activeCall,
    incomingCall,
    localStream,
    screenStream,
    remoteStreams,
    isMuted,
    isVideoOff,
    isScreenSharing,
    isMinimized,
    setIsMinimized,
    soundEffectsEnabled,
    setSoundEffectsEnabled,
    callDurationSec,
    mediaWarning,
    callConnectionState,
    hasTurnConfigured,
    floatingReactions,
    captionsEnabled,
    toggleCaptions,
    autoTranslateCaptions,
    setAutoTranslateCaptions,
    activeCaption,
    acceptIncomingCall,
    declineIncomingCall,
    hangUp,
    toggleMute,
    toggleVideo,
    flipCamera,
    toggleScreenShare,
    retryLocalMedia,
    reconnectCall,
    sendReaction,
  } = useCall();

  const [activeFilter, setActiveFilter] = useState<VideoFilterId>('normal');
  const [mirrorLocal, setMirrorLocal] = useState(true);
  const [showMoreTray, setShowMoreTray] = useState(false);
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);
  const [showSoundboard, setShowSoundboard] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [audioUnlockCount, setAudioUnlockCount] = useState(0);

  const primaryRemoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  useBackButtonClose(
    Boolean(activeCall && !isMinimized),
    () => setIsMinimized(true),
    'active-call'
  );

  useBackButtonClose(
    Boolean(incomingCall && !activeCall),
    () => {
      if (incomingCall) declineIncomingCall(incomingCall);
    },
    'incoming-call'
  );

  const remoteEntries = Object.entries(remoteStreams);
  const filterCss = VIDEO_FILTERS.find((f) => f.id === activeFilter)?.css || '';

  const handleCaptureSnapshot = () => {
    const videoEl = primaryRemoteVideoRef.current?.srcObject
      ? primaryRemoteVideoRef.current
      : localVideoRef.current;

    if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) {
      showError('Turn on video first to capture a call snapshot.');
      return;
    }

    try {
      const canvas = document.createElement('canvas');
      canvas.width = videoEl.videoWidth;
      canvas.height = videoEl.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (filterCss) {
        ctx.filter = filterCss;
      }
      ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
      ctx.filter = 'none';

      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.fillRect(16, canvas.height - 46, 260, 30);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText(
        `FamilyHub Call • ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        26,
        canvas.height - 26
      );

      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `familyhub-call-${Date.now()}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      showSuccess('Snapshot saved!');
    } catch {
      showError('Could not capture snapshot right now.');
    }
  };

  // ============================================================
  // 1. Incoming Call Lifestyle Receiver Screen
  // ============================================================
  if (incomingCall && !activeCall) {
    const totalInvited = new Set([
      incomingCall.callerId,
      ...(incomingCall.calleeIds || []),
    ]).size;

    return (
      <div className="fixed inset-0 z-[80] bg-[#0B0F17] text-white flex flex-col justify-between overflow-hidden select-none animate-in fade-in duration-200">
        {/* Soft Lifestyle Atmospheric Ambient Backdrop */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {incomingCall.callerAvatar ? (
            <img
              src={incomingCall.callerAvatar}
              alt=""
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover opacity-25 blur-3xl scale-125"
            />
          ) : null}
          <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[520px] h-[520px] rounded-full bg-emerald-500/15 blur-[120px]" />
          <div className="absolute bottom-0 inset-x-0 h-2/3 bg-gradient-to-t from-[#0B0F17] via-[#0B0F17]/80 to-transparent" />
        </div>

        {/* Top Clean Call Type Header */}
        <div className="relative z-10 pt-10 sm:pt-14 px-6 text-center">
          <p className="text-xs font-semibold tracking-wide text-slate-300/90 flex items-center justify-center gap-2">
            {incomingCall.type === 'video' ? (
              <Video className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Phone className="w-3.5 h-3.5 text-emerald-400" />
            )}
            <span>
              FamilyHub · {incomingCall.isGroup ? 'Group ' : ''}
              {incomingCall.type === 'video' ? 'Video Call' : 'Voice Call'}
            </span>
          </p>
        </div>

        {/* Centerpiece Caller Portrait & Name */}
        <div className="relative z-10 flex flex-col items-center text-center px-6 -mt-4">
          <div className="relative flex items-center justify-center">
            <div className="absolute -inset-6 rounded-full bg-emerald-500/15 blur-xl" />
            <div className="p-1.5 rounded-full bg-gradient-to-b from-white/25 to-white/5 shadow-2xl">
              <Avatar
                src={incomingCall.callerAvatar}
                name={incomingCall.isGroup ? incomingCall.chatName : incomingCall.callerName}
                size="lg"
                className="w-28 h-28 sm:w-32 sm:h-32 text-3xl ring-2 ring-white/20"
              />
            </div>
          </div>

          <h2 className="mt-6 text-2xl sm:text-3xl font-bold tracking-tight text-white max-w-sm text-balance">
            {incomingCall.isGroup ? incomingCall.chatName : incomingCall.callerName}
          </h2>

          <p className="mt-1.5 text-sm text-slate-300 font-medium">
            {incomingCall.isGroup
              ? `${incomingCall.callerName} invited you · ${totalInvited} members`
              : 'Ringing on FamilyHub...'}
          </p>
        </div>

        {/* Bottom Ergonomic Action Dock */}
        <div className="relative z-10 pb-12 sm:pb-16 px-6">
          <div className="max-w-sm mx-auto flex items-end justify-center gap-8 sm:gap-10">
            {/* Decline */}
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => declineIncomingCall(incomingCall)}
                className="w-16 h-16 rounded-full bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center shadow-xl shadow-rose-950/50 active:scale-95 transition-all cursor-pointer"
                aria-label="Decline call"
              >
                <PhoneOff className="w-6 h-6" />
              </button>
              <span className="text-xs font-medium text-slate-300">Decline</span>
            </div>

            {/* Optional Audio-Only Answer for Incoming Video Call */}
            {incomingCall.type === 'video' && (
              <div className="flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={() => acceptIncomingCall(incomingCall, { audioOnly: true })}
                  className="w-14 h-14 rounded-full bg-white/15 hover:bg-white/25 border border-white/15 text-white flex items-center justify-center backdrop-blur-md active:scale-95 transition-all cursor-pointer"
                  aria-label="Answer with voice only"
                  title="Answer with Audio Only"
                >
                  <Phone className="w-5 h-5" />
                </button>
                <span className="text-xs font-medium text-slate-300">Audio</span>
              </div>
            )}

            {/* Accept */}
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => acceptIncomingCall(incomingCall)}
                className="w-16 h-16 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white flex items-center justify-center shadow-xl shadow-emerald-950/50 active:scale-95 transition-all cursor-pointer"
                aria-label="Accept call"
              >
                {incomingCall.type === 'video' ? (
                  <Video className="w-6 h-6" />
                ) : (
                  <Phone className="w-6 h-6" />
                )}
              </button>
              <span className="text-xs font-medium text-emerald-300">Accept</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!activeCall) return null;

  const participantList = Object.values(activeCall.participantDetails || {});
  const otherParticipant = participantList.find((p) => p.id !== myUid);
  const callTitle = activeCall.isGroup
    ? activeCall.chatName
    : otherParticipant?.name || activeCall.chatName || 'Family Call';
  const callAvatar = activeCall.isGroup
    ? undefined
    : otherParticipant?.avatar || activeCall.callerAvatar;

  const persistentAudioPlayers = (
    <>
      {remoteEntries.map(([peerId, stream]) => (
        <StreamAudioPlayer
          key={`audio-${peerId}`}
          stream={stream}
          unlockTrigger={audioUnlockCount}
          onAutoplayBlocked={() => setAudioBlocked(true)}
          onPlaybackStarted={() => setAudioBlocked(false)}
        />
      ))}
    </>
  );

  // ============================================================
  // 2. Minimized Floating Pill Bar
  // ============================================================
  if (isMinimized) {
    return (
      <>
        {persistentAudioPlayers}
        <div className="fixed bottom-4 right-4 z-[80] flex items-center gap-2 px-3.5 py-2 rounded-full bg-slate-900/95 text-white border border-white/15 shadow-2xl backdrop-blur-xl animate-in slide-in-from-bottom-4 duration-200 max-w-[92vw]">
        <div
          onClick={() => setIsMinimized(false)}
          className="flex items-center gap-2.5 cursor-pointer min-w-0 pr-1"
          title="Tap to return to call"
        >
          <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-bold truncate max-w-[130px]">{callTitle}</p>
            <p className="text-[10px] font-mono text-emerald-300 tabular-nums">
              {activeCall.status === 'active' ? formatDuration(callDurationSec) : 'Calling...'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={toggleMute}
          className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
            isMuted ? 'bg-rose-500 text-white' : 'bg-white/10 hover:bg-white/20 text-white'
          }`}
          title={isMuted ? 'Unmute' : 'Mute'}
          aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
        >
          {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={() => setIsMinimized(false)}
          className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
          title="Expand Call"
          aria-label="Expand call"
        >
          <Maximize2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={hangUp}
          className="w-10 h-10 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center cursor-pointer"
          title="End Call"
          aria-label="End call"
        >
          <PhoneOff className="w-4 h-4" />
        </button>
      </div>
      </>
    );
  }

  // ============================================================
  // 3. Active / Outgoing Call Studio (1:1 & Group Lifestyle UI)
  // ============================================================
  const hasRemoteVideo = remoteEntries.some(([peerId, st]) => {
    const info = activeCall.participantDetails?.[peerId];
    return (
      st.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled) &&
      !(info?.videoOff && !info?.screenSharing)
    );
  });
  const hasRemoteAudio = remoteEntries.some(([, st]) =>
    st.getAudioTracks().some((t) => t.readyState === 'live')
  );
  const hasLocalVideo = Boolean(localStream && localStream.getVideoTracks().length > 0 && !isVideoOff);
  const statusLine =
    activeCall.status === 'active'
      ? `${formatDuration(callDurationSec)}${activeCall.isGroup ? ` · ${activeCall.activeParticipantIds?.length || 1} in call` : ''}`
      : activeCall.status === 'ringing'
      ? 'Calling...'
      : 'Connecting...';

  const voiceCenterStatus =
    activeCall.status === 'ringing'
      ? 'Waiting for answer...'
      : callConnectionState === 'failed'
      ? hasTurnConfigured
        ? 'Connection interrupted — tap Retry'
        : 'Connection blocked by network (TURN relay needed)'
      : callConnectionState === 'reconnecting'
      ? 'Reconnecting audio...'
      : callConnectionState === 'connected'
      ? hasRemoteAudio
        ? 'Connected · HD Voice'
        : 'Connected · Listen Only'
      : 'Connecting voice & media...';

  return (
    <div className="fixed inset-0 z-[80] bg-[#0B0F17] text-white flex flex-col overflow-hidden select-none animate-in fade-in duration-150">
      {persistentAudioPlayers}
      {/* Subtle Lifestyle Backdrop when Audio / Waiting */}
      {(!hasRemoteVideo || remoteEntries.length === 0) && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {callAvatar ? (
            <img
              src={callAvatar}
              alt=""
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover opacity-20 blur-3xl scale-125"
            />
          ) : null}
          <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[540px] h-[540px] rounded-full bg-indigo-500/10 blur-[130px]" />
          <div className="absolute bottom-1/4 left-1/2 -translate-x-1/2 w-[460px] h-[460px] rounded-full bg-emerald-500/10 blur-[120px]" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-transparent to-black/75" />
        </div>
      )}

      {/* Clean Minimal Top Bar */}
      <div className="relative z-20 px-4 py-3.5 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setIsMinimized(true)}
            className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md flex items-center justify-center cursor-pointer shrink-0 transition-colors"
            title="Minimize call"
            aria-label="Minimize call"
          >
            <Minimize2 className="w-4.5 h-4.5" />
          </button>

          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold tracking-tight truncate">{callTitle}</h2>
            <p className="text-xs font-mono tabular-nums text-emerald-300/95 truncate">
              {statusLine}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSoundEffectsEnabled(!soundEffectsEnabled)}
            className={`w-11 h-11 rounded-full backdrop-blur-md flex items-center justify-center cursor-pointer transition-colors ${
              soundEffectsEnabled ? 'bg-white/12 text-white hover:bg-white/20' : 'bg-white/5 text-slate-400'
            }`}
            title={soundEffectsEnabled ? 'Mute sound effects' : 'Enable sound effects'}
            aria-label="Toggle sound effects"
          >
            {soundEffectsEnabled ? <Volume2 className="w-4.5 h-4.5" /> : <VolumeX className="w-4.5 h-4.5" />}
          </button>

          <button
            type="button"
            onClick={handleCaptureSnapshot}
            className="w-11 h-11 rounded-full bg-white/12 hover:bg-white/20 backdrop-blur-md flex items-center justify-center cursor-pointer transition-colors"
            title="Capture Call Moment"
            aria-label="Capture snapshot"
          >
            <Camera className="w-4.5 h-4.5" />
          </button>
        </div>
      </div>

      {/* Warning / Action Banners (Mic permission, Autoplay unlock, ICE failed) */}
      {mediaWarning && (
        <div className="relative z-20 mx-4 mt-1 px-3.5 py-2 rounded-2xl bg-amber-500/15 border border-amber-400/25 text-amber-200 text-xs flex items-center justify-between gap-2 shrink-0 backdrop-blur-md">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="truncate sm:whitespace-normal">{mediaWarning}</span>
          </div>
          <button
            type="button"
            onClick={retryLocalMedia}
            className="px-2.5 py-1 rounded-xl bg-amber-400 text-slate-950 font-semibold shrink-0 hover:bg-amber-300 cursor-pointer transition-colors"
          >
            Retry Mic
          </button>
        </div>
      )}

      {audioBlocked && (
        <div className="relative z-20 mx-4 mt-1.5 px-3.5 py-2 rounded-2xl bg-emerald-500/20 border border-emerald-400/35 text-emerald-100 text-xs flex items-center justify-between gap-2 shrink-0 backdrop-blur-md">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 shrink-0 text-emerald-300" />
            <span>Browser paused call sound — tap to enable speaker audio.</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setAudioUnlockCount((c) => c + 1);
              setAudioBlocked(false);
            }}
            className="px-3 py-1 rounded-xl bg-emerald-500 text-white font-semibold shrink-0 hover:bg-emerald-400 cursor-pointer transition-colors"
          >
            Enable Audio
          </button>
        </div>
      )}

      {activeCall.status === 'active' && callConnectionState === 'failed' && (
        <div className="relative z-20 mx-4 mt-1.5 px-3.5 py-2 rounded-2xl bg-rose-500/20 border border-rose-400/30 text-rose-100 text-xs flex items-center justify-between gap-2 shrink-0 backdrop-blur-md">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-300" />
            <span>
              {hasTurnConfigured
                ? 'Peer connection lost. Tap Retry to reconnect.'
                : 'Peer media blocked by router/mobile NAT (TURN server not configured).'}
            </span>
          </div>
          <button
            type="button"
            onClick={reconnectCall}
            className="px-3 py-1 rounded-xl bg-rose-500 text-white font-semibold shrink-0 hover:bg-rose-400 cursor-pointer flex items-center gap-1 transition-colors"
          >
            <RefreshCw className="w-3 h-3" /> Retry
          </button>
        </div>
      )}

      {/* Main Call Canvas */}
      <div className="relative z-10 flex-1 flex items-center justify-center p-3 sm:p-5 overflow-hidden">
        {remoteEntries.length > 0 && hasRemoteVideo ? (
          <div
            className={`w-full h-full grid gap-3 ${
              remoteEntries.length === 1
                ? 'grid-cols-1'
                : remoteEntries.length === 2
                ? 'grid-cols-1 sm:grid-cols-2'
                : 'grid-cols-2'
            }`}
          >
            {remoteEntries.map(([peerId, stream], idx) => {
              const info = activeCall.participantDetails?.[peerId];
              const hasTrackVideo =
                stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled) &&
                !(info?.videoOff && !info?.screenSharing);
              return (
                <div
                  key={peerId}
                  className="relative w-full h-full rounded-3xl overflow-hidden bg-slate-900/90 border border-white/10 flex items-center justify-center shadow-2xl"
                >
                  {hasTrackVideo ? (
                    <StreamVideoPlayer
                      stream={stream}
                      muted={true}
                      videoRefExternal={idx === 0 ? primaryRemoteVideoRef : undefined}
                      className={`w-full h-full ${info?.screenSharing ? 'object-contain bg-black' : 'object-cover'}`}
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-3">
                      <Avatar
                        src={info?.avatar}
                        name={info?.name || 'Member'}
                        size="lg"
                        className="w-24 h-24 ring-2 ring-white/20"
                      />
                      <p className="text-sm font-semibold">{info?.name || 'Connected'}</p>
                    </div>
                  )}

                  {/* Bottom Subtle Gradient Scrim + Name */}
                  <div className="absolute inset-x-0 bottom-0 p-3.5 bg-gradient-to-t from-black/75 via-black/30 to-transparent flex items-center justify-between">
                    <span className="text-xs sm:text-sm font-semibold text-white truncate">
                      {info?.name || 'Family Member'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {info?.muted && <MicOff className="w-3.5 h-3.5 text-rose-400" />}
                      {info?.screenSharing && <MonitorUp className="w-3.5 h-3.5 text-emerald-400" />}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Voice / Ringing Lifestyle Centerpiece */
          <div className="flex flex-col items-center justify-center text-center max-w-md w-full space-y-5">
            <div className="relative flex items-center justify-center">
              <div className="absolute -inset-6 rounded-full bg-emerald-500/15 blur-2xl" />
              <div className="p-1.5 rounded-full bg-gradient-to-b from-white/25 to-white/5 shadow-2xl">
                {activeCall.isGroup ? (
                  <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-slate-900/90 flex items-center justify-center ring-2 ring-white/15">
                    <Users className="w-12 h-12 text-emerald-400" />
                  </div>
                ) : (
                  <Avatar
                    src={callAvatar}
                    name={callTitle}
                    size="lg"
                    className="w-28 h-28 sm:w-32 sm:h-32 text-3xl ring-2 ring-white/20"
                  />
                )}
              </div>
            </div>

            <div className="space-y-1">
              <h3 className="text-2xl font-bold tracking-tight text-white">{callTitle}</h3>
              <p className="text-sm text-slate-300 font-medium">
                {voiceCenterStatus}
              </p>
            </div>

            {/* Clean Group Participant Status Strip */}
            {activeCall.isGroup && participantList.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1 max-w-sm">
                {participantList.slice(0, 8).map((p) => {
                  const isJoined =
                    p.id === myUid ||
                    (activeCall.activeParticipantIds || []).includes(p.id);
                  return (
                    <div
                      key={p.id}
                      className={`flex flex-col items-center gap-1 transition-opacity ${
                        isJoined ? 'opacity-100' : 'opacity-50'
                      }`}
                    >
                      <div className="relative">
                        <Avatar src={p.avatar} name={p.name} size="sm" className="w-10 h-10" />
                        {isJoined && (
                          <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-emerald-500 border-2 border-[#0B0F17] flex items-center justify-center">
                            <Check className="w-2.5 h-2.5 text-white" />
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-300 truncate max-w-[60px]">
                        {p.id === myUid ? 'You' : p.name.split(' ')[0]}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {isScreenSharing && (
              <p className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                <MonitorUp className="w-4 h-4" /> Sharing your screen
              </p>
            )}
          </div>
        )}

        {/* Tap-to-Mirror Self Video / Screen Share PiP Card */}
        {(hasLocalVideo || (isScreenSharing && Boolean(screenStream))) && (
          <button
            type="button"
            onClick={() => !isScreenSharing && setMirrorLocal((m) => !m)}
            title={isScreenSharing ? 'Screen share preview' : 'Tap to flip mirror'}
            className="absolute bottom-4 right-4 w-28 sm:w-36 aspect-[3/4] rounded-3xl overflow-hidden bg-slate-900 border-2 border-white/25 shadow-2xl z-20 cursor-pointer transition-transform active:scale-95"
          >
            <StreamVideoPlayer
              stream={isScreenSharing && screenStream ? screenStream : localStream}
              muted={true}
              mirrored={mirrorLocal && !isScreenSharing}
              filterCss={isScreenSharing ? '' : filterCss}
              videoRefExternal={localVideoRef}
              className={`w-full h-full ${isScreenSharing ? 'object-contain bg-black' : 'object-cover'}`}
            />
            <span className="absolute bottom-2 left-2.5 text-[10px] font-semibold text-white drop-shadow">
              {isScreenSharing ? 'Screen' : 'You'}
            </span>
          </button>
        )}

        {/* Floating Live Reactions */}
        <div className="pointer-events-none fixed inset-0 overflow-hidden z-30">
          {floatingReactions.map((r) => (
            <div
              key={r.id}
              style={{ left: `${r.xPercent}%`, bottom: '20%' }}
              className="absolute flex flex-col items-center animate-in slide-in-from-bottom-6 fade-in duration-300"
            >
              <span className="text-4xl sm:text-5xl drop-shadow-xl">{r.emoji}</span>
              <span className="mt-1 text-[11px] font-semibold text-white drop-shadow">
                {r.senderName.split(' ')[0]}
              </span>
            </div>
          ))}
        </div>

        {/* Live Captions Card */}
        {(captionsEnabled || activeCaption) && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 w-[92%] max-w-lg z-30">
            <div className="px-4 py-2.5 rounded-2xl bg-black/75 backdrop-blur-xl border border-white/15 text-center space-y-1 shadow-xl">
              {activeCaption ? (
                <>
                  <p className="text-xs font-semibold text-white">
                    <span className="text-emerald-300 mr-1.5">{activeCaption.senderName}:</span>
                    {activeCaption.text}
                  </p>
                  {activeCaption.translatedText && (
                    <p className="text-xs font-medium text-amber-300 flex items-center justify-center gap-1">
                      <Languages className="w-3 h-3 shrink-0" />
                      <span>{activeCaption.translatedText}</span>
                    </p>
                  )}
                </>
              ) : (
                <p className="text-xs text-slate-300">Live Captions active...</p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Expandable Soundboard / Filters / Tools Drawer */}
      {(showMoreTray || showSoundboard || showFiltersPanel) && (
        <div className="relative z-20 px-4 pb-2 shrink-0 space-y-2">
          {showSoundboard && (
            <div className="max-w-md mx-auto p-2 rounded-2xl bg-slate-900/90 backdrop-blur-xl border border-white/15 flex items-center justify-around gap-1 shadow-2xl animate-in slide-in-from-bottom-2">
              {SOUNDBOARD_ITEMS.map((item) => (
                <button
                  key={item.emoji}
                  type="button"
                  onClick={() => sendReaction(item.emoji, item.label)}
                  className="flex flex-col items-center px-2.5 py-1.5 rounded-xl hover:bg-white/10 active:scale-120 transition-all cursor-pointer"
                >
                  <span className="text-2xl">{item.emoji}</span>
                  <span className="text-[10px] font-medium text-slate-300">{item.label}</span>
                </button>
              ))}
            </div>
          )}

          {showFiltersPanel && (
            <div className="max-w-md mx-auto p-2 rounded-2xl bg-slate-900/90 backdrop-blur-xl border border-white/15 flex items-center gap-1.5 overflow-x-auto no-scrollbar shadow-2xl animate-in slide-in-from-bottom-2">
              {VIDEO_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setActiveFilter(f.id)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    activeFilter === f.id
                      ? 'bg-emerald-500 text-white'
                      : 'bg-white/10 text-slate-200 hover:bg-white/20'
                  }`}
                >
                  {f.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setMirrorLocal((m) => !m)}
                className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap flex items-center gap-1 cursor-pointer ${
                  mirrorLocal ? 'bg-indigo-500 text-white' : 'bg-white/10 text-slate-200'
                }`}
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" /> Mirror
              </button>
            </div>
          )}

          {showMoreTray && (
            <div className="max-w-md mx-auto p-3 rounded-3xl bg-slate-900/92 backdrop-blur-xl border border-white/15 shadow-2xl animate-in slide-in-from-bottom-2 space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-slate-300">Call Tools</span>
                <button
                  type="button"
                  onClick={() => setShowMoreTray(false)}
                  className="p-1 rounded-full text-slate-400 hover:text-white cursor-pointer"
                  aria-label="Close tools"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    toggleScreenShare();
                    setShowMoreTray(false);
                  }}
                  className={`py-2.5 px-3 rounded-2xl text-xs font-semibold flex flex-col items-center gap-1.5 cursor-pointer transition-colors ${
                    isScreenSharing
                      ? 'bg-emerald-500 text-white'
                      : 'bg-white/10 hover:bg-white/15 text-slate-100'
                  }`}
                >
                  <MonitorUp className="w-4 h-4" />
                  <span>{isScreenSharing ? 'Stop Share' : 'Screen'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowSoundboard((v) => !v);
                    setShowFiltersPanel(false);
                  }}
                  className={`py-2.5 px-3 rounded-2xl text-xs font-semibold flex flex-col items-center gap-1.5 cursor-pointer transition-colors ${
                    showSoundboard
                      ? 'bg-pink-500 text-white'
                      : 'bg-white/10 hover:bg-white/15 text-slate-100'
                  }`}
                >
                  <SmilePlus className="w-4 h-4" />
                  <span>Reactions</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowFiltersPanel((v) => !v);
                    setShowSoundboard(false);
                  }}
                  className={`py-2.5 px-3 rounded-2xl text-xs font-semibold flex flex-col items-center gap-1.5 cursor-pointer transition-colors ${
                    showFiltersPanel || activeFilter !== 'normal'
                      ? 'bg-violet-500 text-white'
                      : 'bg-white/10 hover:bg-white/15 text-slate-100'
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Filters</span>
                </button>

                <button
                  type="button"
                  onClick={toggleCaptions}
                  className={`py-2.5 px-3 rounded-2xl text-xs font-semibold flex flex-col items-center gap-1.5 cursor-pointer transition-colors ${
                    captionsEnabled
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-white/10 hover:bg-white/15 text-slate-100'
                  }`}
                >
                  <Captions className="w-4 h-4" />
                  <span>{captionsEnabled ? 'Captions On' : 'Captions'}</span>
                </button>
              </div>

              {captionsEnabled && (
                <button
                  type="button"
                  onClick={() => setAutoTranslateCaptions(!autoTranslateCaptions)}
                  className={`w-full py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                    autoTranslateCaptions
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white/10 text-slate-200 hover:bg-white/15'
                  }`}
                >
                  <Languages className="w-3.5 h-3.5" />
                  <span>
                    AI Translate (Urdu / English): {autoTranslateCaptions ? 'On' : 'Off'}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Minimalist Frosted Bottom Hardware Control Dock */}
      <div className="relative z-20 px-4 pb-6 pt-2 flex justify-center shrink-0">
        <div className="inline-flex items-center gap-2.5 sm:gap-3.5 px-4 py-2.5 rounded-full bg-white/10 backdrop-blur-2xl border border-white/15 shadow-2xl">
          <button
            type="button"
            onClick={toggleMute}
            className={`w-12 h-12 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
              isMuted
                ? 'bg-white text-slate-950 shadow-md'
                : 'bg-white/12 hover:bg-white/22 text-white'
            }`}
            title={isMuted ? 'Unmute Microphone' : 'Mute Microphone'}
            aria-label={isMuted ? 'Unmute' : 'Mute'}
          >
            {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={toggleVideo}
            className={`w-12 h-12 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
              isVideoOff
                ? 'bg-white text-slate-950 shadow-md'
                : 'bg-white/12 hover:bg-white/22 text-white'
            }`}
            title={isVideoOff ? 'Turn Camera On' : 'Turn Camera Off'}
            aria-label={isVideoOff ? 'Turn camera on' : 'Turn camera off'}
          >
            {isVideoOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={flipCamera}
            className="w-12 h-12 rounded-full bg-white/12 hover:bg-white/22 text-white flex items-center justify-center transition-all active:scale-95 cursor-pointer"
            title="Switch Front / Back Camera"
            aria-label="Flip camera"
          >
            <SwitchCamera className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setShowMoreTray((v) => !v)}
            className={`w-12 h-12 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
              showMoreTray || isScreenSharing || captionsEnabled
                ? 'bg-indigo-500 text-white'
                : 'bg-white/12 hover:bg-white/22 text-white'
            }`}
            title="More Call Features (Screen Share, Reactions, Filters, Captions)"
            aria-label="More call features"
          >
            <SlidersHorizontal className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={hangUp}
            className="w-14 h-12 rounded-full bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-950/60 flex items-center justify-center transition-all active:scale-95 cursor-pointer"
            title="End Call"
            aria-label="End call"
          >
            <PhoneOff className="w-5.5 h-5.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
