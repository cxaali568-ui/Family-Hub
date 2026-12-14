import React, { useState, useEffect, useRef, useMemo } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { useCall } from '../../context/CallContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useBackButtonClose } from '../../hooks/useOverlayDismiss';
import { auth, db } from '../../lib/firebase';
import { resolveUploadedPhotoUrl } from '../../services/callService';
import { familyService } from '../../services/familyService';
import { personalChatService } from '../../services/personalChatService';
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
  UserPlus,
  SmilePlus,
  AlertCircle,
  MoreHorizontal,
  Check,
  X,
  RefreshCw,
  Bell,
  Search,
  Loader2,
  Headphones,
} from 'lucide-react';

type VideoFilterId = 'normal' | 'warm' | 'cool' | 'vintage' | 'neon';

type ExpandedVideoTarget =
  | { kind: 'local' }
  | { kind: 'remote'; peerId: string }
  | null;

interface InvitableContact {
  id: string;
  name: string;
  avatar: string;
  subtitle?: string;
}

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
  { emoji: '👏', label: 'Bravo' },
  { emoji: '🎉', label: 'Cheers' },
  { emoji: '🔥', label: 'Fire' },
  { emoji: '🥳', label: 'Celebrate' },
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
  speakerMuted: boolean;
  outputDeviceId?: string;
  unlockTrigger: number;
  onAutoplayBlocked: () => void;
  onPlaybackStarted: () => void;
}> = ({
  stream,
  speakerMuted,
  outputDeviceId,
  unlockTrigger,
  onAutoplayBlocked,
  onPlaybackStarted,
}) => {
  const ref = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream || null;
    }
    el.muted = speakerMuted;
    el.volume = speakerMuted ? 0 : 1;

    if (outputDeviceId && typeof (el as any).setSinkId === 'function') {
      (el as any).setSinkId(outputDeviceId).catch(() => {});
    }

    if (!stream) return;

    const tryPlay = () => {
      el.play()
        .then(() => {
          onPlaybackStarted();
        })
        .catch((err: any) => {
          if (err?.name === 'NotAllowedError') {
            onAutoplayBlocked();
          }
        });
    };

    tryPlay();
    stream.addEventListener('addtrack', tryPlay);
    return () => {
      stream.removeEventListener('addtrack', tryPlay);
    };
  }, [
    stream,
    speakerMuted,
    outputDeviceId,
    unlockTrigger,
    onAutoplayBlocked,
    onPlaybackStarted,
  ]);

  return <audio ref={ref} autoPlay playsInline className="sr-only" />;
};

const StreamVideoPlayer: React.FC<{
  stream: MediaStream | null;
  muted?: boolean;
  mirrored?: boolean;
  filterCss?: string;
  className?: string;
  videoRefExternal?: React.RefObject<HTMLVideoElement | null>;
}> = ({
  stream,
  muted = false,
  mirrored = false,
  filterCss = '',
  className = '',
  videoRefExternal,
}) => {
  const internalRef = useRef<HTMLVideoElement>(null);
  const ref = videoRefExternal || internalRef;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream || null;
    }
    if (!stream) return;

    const ensurePlay = () => {
      if (el.paused) {
        el.play().catch(() => {});
      }
    };

    ensurePlay();
    el.addEventListener('loadedmetadata', ensurePlay);
    stream.addEventListener('addtrack', ensurePlay);

    return () => {
      el.removeEventListener('loadedmetadata', ensurePlay);
      stream.removeEventListener('addtrack', ensurePlay);
    };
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
    waitingIncomingCall,
    localStream,
    screenStream,
    remoteStreams,
    resolvedAvatars,
    isMuted,
    isSpeakerMuted,
    isVideoOff,
    isScreenSharing,
    facingMode,
    hasMultipleCameras,
    audioOutputDevices,
    selectedAudioOutputId,
    setAudioOutputDevice,
    isMinimized,
    setIsMinimized,
    soundEffectsEnabled,
    setSoundEffectsEnabled,
    callDurationSec,
    mediaWarning,
    callConnectionState,
    hasTurnConfigured,
    callPushPermission,
    enableCallNotifications,
    floatingReactions,
    captionsEnabled,
    toggleCaptions,
    autoTranslateCaptions,
    setAutoTranslateCaptions,
    activeCaption,
    acceptIncomingCall,
    declineIncomingCall,
    declineWaitingCall,
    switchToWaitingCall,
    inviteParticipantToCall,
    hangUp,
    toggleMute,
    toggleSpeakerMute,
    toggleVideo,
    flipCamera,
    toggleScreenShare,
    retryLocalMedia,
    reconnectCall,
    sendReaction,
  } = useCall();

  const [activeFilter, setActiveFilter] = useState<VideoFilterId>('normal');
  const [mirrorLocal, setMirrorLocal] = useState(true);
  const [expandedTarget, setExpandedTarget] = useState<ExpandedVideoTarget>(null);
  const [showMoreTray, setShowMoreTray] = useState(false);
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);
  const [showSoundboard, setShowSoundboard] = useState(false);
  const [showParticipantsSheet, setShowParticipantsSheet] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [audioUnlockCount, setAudioUnlockCount] = useState(0);

  // Invite & Participants lookup state (never uses useFamily() because CallOverlay renders above FamilyProvider)
  const [familyContacts, setFamilyContacts] = useState<InvitableContact[]>([]);
  const [chatContacts, setChatContacts] = useState<InvitableContact[]>([]);
  const [inviteSearch, setInviteSearch] = useState('');
  const [directoryResults, setDirectoryResults] = useState<InvitableContact[]>([]);
  const [isSearchingDirectory, setIsSearchingDirectory] = useState(false);
  const [invitingUid, setInvitingUid] = useState<string | null>(null);

  const primaryRemoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  useBackButtonClose(
    Boolean(showParticipantsSheet),
    () => setShowParticipantsSheet(false),
    'call-participants'
  );

  useBackButtonClose(
    Boolean(expandedTarget),
    () => setExpandedTarget(null),
    'call-fullscreen-video'
  );

  useBackButtonClose(
    Boolean(activeCall && !isMinimized && !showParticipantsSheet && !expandedTarget),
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

  // Reset transient call overlay UI state when switching or ending calls
  useEffect(() => {
    setExpandedTarget(null);
    setShowParticipantsSheet(false);
    setShowMoreTray(false);
    setShowFiltersPanel(false);
    setShowSoundboard(false);
    setInviteSearch('');
    setDirectoryResults([]);
  }, [activeCall?.id]);

  // Clear invalid expanded target if a peer leaves or local video turns off
  useEffect(() => {
    if (!expandedTarget) return;
    if (expandedTarget.kind === 'remote' && !remoteStreams[expandedTarget.peerId]) {
      setExpandedTarget(null);
    }
    if (
      expandedTarget.kind === 'local' &&
      !(isScreenSharing && screenStream) &&
      !(localStream && localStream.getVideoTracks().length > 0 && !isVideoOff)
    ) {
      setExpandedTarget(null);
    }
  }, [expandedTarget, remoteStreams, isScreenSharing, screenStream, localStream, isVideoOff]);

  // Load family members & personal chat contacts only while Participants & Invite sheet is open
  useEffect(() => {
    if (!showParticipantsSheet || !activeCall || !myUid) return;

    let unsubFamily = () => {};
    if (activeCall.familyId && activeCall.familyId !== 'direct') {
      unsubFamily = familyService.subscribeFamilyMembers(activeCall.familyId, (members) => {
        const mapped: InvitableContact[] = members
          .filter((m) => m.userId !== myUid && m.status !== 'removed')
          .map((m) => ({
            id: m.userId,
            name: m.userName || 'Family Member',
            avatar: resolveUploadedPhotoUrl(m.userPhoto),
            subtitle: m.role === 'owner' ? 'Family Owner' : m.role === 'admin' ? 'Admin' : 'Family Member',
          }));
        setFamilyContacts(mapped);
      });
    } else {
      setFamilyContacts([]);
    }

    const qChats = query(
      collection(db, 'personalChats'),
      where('participantIds', 'array-contains', myUid)
    );
    const unsubChats = onSnapshot(
      qChats,
      (snap) => {
        const contactMap = new Map<string, InvitableContact>();
        snap.docs.forEach((d) => {
          const data = d.data() as any;
          if (data.isGroup) return;
          const otherId = (data.participantIds || []).find((pid: string) => pid && pid !== myUid);
          if (!otherId) return;
          const details = data.participantDetails?.[otherId];
          if (!contactMap.has(otherId)) {
            contactMap.set(otherId, {
              id: otherId,
              name: details?.name || 'FamilyHub Contact',
              avatar: resolveUploadedPhotoUrl(details?.avatar),
              subtitle: 'Personal Chat',
            });
          }
        });
        setChatContacts(Array.from(contactMap.values()));
      },
      () => {}
    );

    return () => {
      unsubFamily();
      unsubChats();
    };
  }, [showParticipantsSheet, activeCall?.id, activeCall?.familyId, myUid]);

  // Live directory lookup when searching by name, phone, or email in the Invite sheet
  useEffect(() => {
    if (!showParticipantsSheet || !myUid) return;
    const term = inviteSearch.trim();
    if (term.length < 2) {
      setDirectoryResults([]);
      setIsSearchingDirectory(false);
      return;
    }

    let cancelled = false;
    setIsSearchingDirectory(true);
    const timer = setTimeout(async () => {
      try {
        const found = await personalChatService.findUsersByPhoneOrEmail(term, myUid);
        if (!cancelled) {
          setDirectoryResults(
            found.map((u) => ({
              id: u.id,
              name: u.name || u.fullName || 'FamilyHub User',
              avatar: resolveUploadedPhotoUrl(u.avatar || u.profileImage),
              subtitle: u.email || u.phone || 'FamilyHub Directory',
            }))
          );
        }
      } catch {
        if (!cancelled) setDirectoryResults([]);
      } finally {
        if (!cancelled) setIsSearchingDirectory(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [inviteSearch, showParticipantsSheet, myUid]);

  const remoteEntries = Object.entries(remoteStreams);
  const filterCss = VIDEO_FILTERS.find((f) => f.id === activeFilter)?.css || '';

  const getAvatarUrl = (uid?: string, fallback?: string): string => {
    if (uid && resolvedAvatars[uid]) return resolvedAvatars[uid];
    return resolveUploadedPhotoUrl(fallback);
  };

  const mergedInvitableContacts = useMemo(() => {
    const map = new Map<string, InvitableContact>();
    [...familyContacts, ...chatContacts, ...directoryResults].forEach((c) => {
      if (!c.id || c.id === myUid) return;
      const existing = map.get(c.id);
      if (!existing) {
        map.set(c.id, c);
      } else if (!existing.avatar && c.avatar) {
        map.set(c.id, { ...existing, avatar: c.avatar });
      }
    });

    const term = inviteSearch.trim().toLowerCase();
    return Array.from(map.values()).filter((c) =>
      term ? c.name.toLowerCase().includes(term) : true
    );
  }, [familyContacts, chatContacts, directoryResults, inviteSearch, myUid]);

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
      showSuccess('Snapshot saved');
    } catch {
      showError('Could not capture snapshot right now.');
    }
  };

  // ============================================================
  // 1. Incoming Ringing Screen
  // ============================================================
  if (incomingCall && !activeCall) {
    const incomingPhoto = getAvatarUrl(
      incomingCall.callerId,
      incomingCall.callerAvatar || incomingCall.participantDetails?.[incomingCall.callerId]?.avatar
    );
    const displayName = incomingCall.isGroup
      ? incomingCall.chatName
      : incomingCall.callerName;
    const totalInvited = new Set([
      incomingCall.callerId,
      ...(incomingCall.calleeIds || []),
    ]).size;
    const groupParticipants = Object.values(incomingCall.participantDetails || {});

    return (
      <div className="fixed inset-0 z-[80] bg-[#080C14] text-white flex flex-col justify-between overflow-hidden select-none animate-in fade-in duration-200">
        {/* Atmospheric Backdrop from Real Uploaded Photo */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {incomingPhoto ? (
            <img
              src={incomingPhoto}
              alt=""
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover opacity-28 blur-3xl scale-125"
            />
          ) : null}
          <div className="absolute -top-28 left-1/2 -translate-x-1/2 w-[520px] h-[520px] rounded-full bg-emerald-500/14 blur-[120px]" />
          <div className="absolute bottom-0 inset-x-0 h-3/4 bg-gradient-to-t from-[#080C14] via-[#080C14]/82 to-black/40" />
        </div>

        {/* Clean Top Call Meta (no pill badge) */}
        <div className="relative z-10 pt-10 sm:pt-14 px-6 flex flex-col items-center gap-2 text-center">
          <p className="text-xs font-semibold tracking-wider uppercase text-emerald-300/95 flex items-center justify-center gap-2">
            {incomingCall.type === 'video' ? (
              <Video className="w-3.5 h-3.5" />
            ) : (
              <Phone className="w-3.5 h-3.5" />
            )}
            <span>
              FamilyHub · {incomingCall.isGroup ? 'Group ' : ''}
              {incomingCall.type === 'video' ? 'Video Call' : 'Voice Call'}
            </span>
          </p>

          {callPushPermission === 'default' && (
            <button
              type="button"
              onClick={enableCallNotifications}
              className="text-xs text-slate-300/90 hover:text-white inline-flex items-center gap-1.5 underline underline-offset-4 decoration-white/25 cursor-pointer py-1"
            >
              <Bell className="w-3.5 h-3.5 text-emerald-300" />
              <span>Enable mobile ring alerts</span>
            </button>
          )}
        </div>

        {/* Centerpiece Caller Portrait with Smooth Concentric Rings */}
        <div className="relative z-10 flex flex-col items-center text-center px-6 -mt-4">
          <div className="relative flex items-center justify-center">
            <span
              className="absolute -inset-6 rounded-full border border-emerald-400/25 animate-ping motion-reduce:animate-none"
              style={{ animationDuration: '2.6s' }}
            />
            <span
              className="absolute -inset-12 rounded-full border border-emerald-400/15 animate-ping motion-reduce:animate-none"
              style={{ animationDuration: '2.6s', animationDelay: '0.8s' }}
            />
            <div className="absolute -inset-4 rounded-full bg-emerald-500/15 blur-xl" />
            <div className="relative p-1.5 rounded-full bg-gradient-to-b from-white/30 to-white/10 shadow-2xl">
              <Avatar
                src={incomingPhoto}
                name={displayName}
                size="3xl"
                className="ring-2 ring-white/25 shadow-2xl"
              />
            </div>
          </div>

          <h2 className="mt-8 text-2xl sm:text-3xl font-bold tracking-tight text-white max-w-sm text-balance">
            {displayName}
          </h2>

          <p className="mt-1.5 text-sm text-slate-300 font-medium">
            {incomingCall.isGroup
              ? `${incomingCall.callerName} invited you · ${totalInvited} members`
              : 'Incoming call...'}
          </p>

          {/* Clean Group Avatar Strip */}
          {incomingCall.isGroup && groupParticipants.length > 0 && (
            <div className="mt-5 flex items-center justify-center -space-x-2">
              {groupParticipants.slice(0, 6).map((p) => (
                <Avatar
                  key={p.id}
                  src={getAvatarUrl(p.id, p.avatar)}
                  name={p.name}
                  size="sm"
                  className="ring-2 ring-[#080C14]"
                />
              ))}
            </div>
          )}
        </div>

        {/* Ergonomic Bottom Action Dock */}
        <div className="relative z-10 pb-12 sm:pb-16 px-6">
          <div className="max-w-sm mx-auto flex items-end justify-center gap-8 sm:gap-10">
            <div className="flex flex-col items-center gap-2.5">
              <button
                type="button"
                onClick={() => declineIncomingCall(incomingCall)}
                className="w-16 h-16 rounded-full bg-rose-500 hover:bg-rose-400 text-white flex items-center justify-center shadow-xl shadow-rose-950/50 active:scale-95 transition-transform cursor-pointer"
                aria-label="Decline call"
              >
                <PhoneOff className="w-6 h-6" />
              </button>
              <span className="text-xs font-medium text-slate-300">Decline</span>
            </div>

            {incomingCall.type === 'video' && (
              <div className="flex flex-col items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => acceptIncomingCall(incomingCall, { audioOnly: true })}
                  className="w-14 h-14 rounded-full bg-white/12 hover:bg-white/22 border border-white/15 text-white flex items-center justify-center backdrop-blur-md active:scale-95 transition-transform cursor-pointer"
                  aria-label="Answer with voice only"
                  title="Answer with Audio Only"
                >
                  <Phone className="w-5 h-5" />
                </button>
                <span className="text-xs font-medium text-slate-300">Audio</span>
              </div>
            )}

            <div className="flex flex-col items-center gap-2.5">
              <button
                type="button"
                onClick={() => acceptIncomingCall(incomingCall)}
                className="w-16 h-16 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white flex items-center justify-center shadow-xl shadow-emerald-950/50 active:scale-95 transition-transform cursor-pointer"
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
    ? getAvatarUrl(activeCall.callerId, activeCall.callerAvatar)
    : getAvatarUrl(
        otherParticipant?.id || activeCall.calleeIds?.[0],
        otherParticipant?.avatar || activeCall.callerAvatar
      );

  const totalCount = new Set([
    activeCall.callerId,
    ...(activeCall.calleeIds || []),
    ...(activeCall.activeParticipantIds || []),
    ...Object.keys(activeCall.participantDetails || {}),
  ]).size;

  const persistentAudioPlayers = (
    <>
      {remoteEntries.map(([peerId, stream]) => (
        <StreamAudioPlayer
          key={`audio-${peerId}`}
          stream={stream}
          speakerMuted={isSpeakerMuted}
          outputDeviceId={selectedAudioOutputId}
          unlockTrigger={audioUnlockCount}
          onAutoplayBlocked={() => setAudioBlocked(true)}
          onPlaybackStarted={() => setAudioBlocked(false)}
        />
      ))}
    </>
  );

  // ============================================================
  // 2. Minimized Floating Dock
  // ============================================================
  if (isMinimized) {
    return (
      <>
        {persistentAudioPlayers}
        <div className="fixed bottom-4 right-4 z-[80] flex items-center gap-2.5 pl-2.5 pr-2 py-2 rounded-full bg-slate-900/95 text-white border border-white/15 shadow-2xl backdrop-blur-xl animate-in slide-in-from-bottom-4 duration-200 max-w-[92vw]">
          <div
            onClick={() => setIsMinimized(false)}
            className="flex items-center gap-2.5 cursor-pointer min-w-0 pr-1"
            title="Tap to return to call"
          >
            <Avatar src={callAvatar} name={callTitle} size="sm" status="online" />
            <div className="min-w-0">
              <p className="text-xs font-bold truncate max-w-[120px]">{callTitle}</p>
              <p className="text-[11px] font-mono text-emerald-300 tabular-nums">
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
            title="Return to Call"
            aria-label="Return to call"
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
  // 3. Active / Outgoing Call Studio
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
  const hasLocalVideoTrack = Boolean(
    localStream && localStream.getVideoTracks().length > 0 && !isVideoOff
  );
  const hasSelfPreview = hasLocalVideoTrack || (isScreenSharing && Boolean(screenStream));

  const statusLine =
    activeCall.status === 'active'
      ? `${formatDuration(callDurationSec)} · ${
          isSpeakerMuted
            ? 'Speaker Off'
            : hasRemoteAudio
            ? 'HD Voice'
            : callConnectionState === 'connected'
            ? 'Connected'
            : 'Connecting...'
        }${activeCall.isGroup ? ` · ${activeCall.activeParticipantIds?.length || 1} in call` : ''}`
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

  const shouldMirrorSelf = mirrorLocal && !isScreenSharing && facingMode === 'user';
  const expandedRemoteEntry =
    expandedTarget?.kind === 'remote'
      ? remoteEntries.find(([pid]) => pid === expandedTarget.peerId)
      : undefined;

  const isLocalExpanded = expandedTarget?.kind === 'local' && hasSelfPreview;

  const handleInviteMember = async (contact: InvitableContact) => {
    setInvitingUid(contact.id);
    try {
      await inviteParticipantToCall({
        id: contact.id,
        name: contact.name,
        avatar: contact.avatar,
      });
    } finally {
      setInvitingUid(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-[#080C14] text-white flex flex-col overflow-hidden select-none animate-in fade-in duration-150">
      {persistentAudioPlayers}

      {/* Atmospheric Blurred Portrait Backdrop in Voice / Waiting Mode */}
      {(!hasRemoteVideo || remoteEntries.length === 0) && !isLocalExpanded && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {callAvatar ? (
            <img
              src={callAvatar}
              alt=""
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover opacity-22 blur-3xl scale-125"
            />
          ) : null}
          <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[540px] h-[540px] rounded-full bg-indigo-500/12 blur-[130px]" />
          <div className="absolute bottom-1/4 left-1/2 -translate-x-1/2 w-[460px] h-[460px] rounded-full bg-emerald-500/10 blur-[120px]" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/20 to-black/80" />
        </div>
      )}

      {/* Call Waiting Toast (Strict 1 Active Call Per User) */}
      {waitingIncomingCall && (
        <div className="relative z-30 mx-3 sm:mx-auto sm:max-w-lg mt-3 px-3.5 py-2.5 rounded-2xl bg-slate-900/95 border border-white/15 shadow-2xl backdrop-blur-xl flex items-center justify-between gap-3 shrink-0 animate-in slide-in-from-top-3 duration-200">
          <div className="flex items-center gap-2.5 min-w-0">
            <Avatar
              src={getAvatarUrl(
                waitingIncomingCall.callerId,
                waitingIncomingCall.callerAvatar
              )}
              name={waitingIncomingCall.callerName}
              size="sm"
            />
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">
                {waitingIncomingCall.isGroup
                  ? waitingIncomingCall.chatName
                  : waitingIncomingCall.callerName}
              </p>
              <p className="text-[11px] text-emerald-300 truncate">
                Incoming {waitingIncomingCall.type} call
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={declineWaitingCall}
              className="px-2.5 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 text-xs font-semibold cursor-pointer transition-colors"
            >
              Decline
            </button>
            <button
              type="button"
              onClick={switchToWaitingCall}
              className="px-2.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold cursor-pointer transition-colors"
            >
              Switch
            </button>
          </div>
        </div>
      )}

      {/* Clean Minimal Top Bar */}
      <div className="relative z-20 px-4 py-3 flex items-center justify-between gap-2 shrink-0 bg-gradient-to-b from-black/50 to-transparent">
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
            <h2 className="text-sm sm:text-base font-bold tracking-tight truncate flex items-center gap-2">
              <span className="truncate">{callTitle}</span>
            </h2>
            <p className="text-xs font-mono tabular-nums text-emerald-300/95 truncate flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  activeCall.status === 'active'
                    ? 'bg-emerald-400'
                    : 'bg-amber-400 animate-pulse'
                }`}
              />
              <span className="truncate">{statusLine}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowParticipantsSheet(true)}
            className="h-11 px-3 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md flex items-center gap-1.5 text-xs font-semibold cursor-pointer transition-colors"
            title="Participants & Add People"
            aria-label="Manage participants and invite people"
          >
            <UserPlus className="w-4 h-4 text-emerald-300" />
            <span className="tabular-nums">{totalCount}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowMoreTray((v) => !v)}
            className={`w-11 h-11 rounded-full backdrop-blur-md flex items-center justify-center cursor-pointer transition-colors ${
              showMoreTray || showSoundboard || showFiltersPanel || captionsEnabled
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title="More Call Controls"
            aria-label="More call controls"
          >
            <MoreHorizontal className="w-5 h-5" />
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
            <span>Tap to enable remote speaker audio.</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setAudioUnlockCount((c) => c + 1);
              setAudioBlocked(false);
            }}
            className="px-3 py-1 rounded-xl bg-emerald-500 text-slate-950 font-semibold shrink-0 hover:bg-emerald-400 cursor-pointer transition-colors"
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
                : 'Peer media blocked by strict network NAT (TURN relay needed).'}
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

      {/* Main Call Stage */}
      <div className="relative z-10 flex-1 flex items-center justify-center p-3 sm:p-5 overflow-hidden">
        {isLocalExpanded ? (
          /* Expanded Self Video / Screen Share Fullscreen View */
          <div className="relative w-full h-full rounded-3xl overflow-hidden bg-black border border-white/15 shadow-2xl flex items-center justify-center">
            <StreamVideoPlayer
              stream={isScreenSharing && screenStream ? screenStream : localStream}
              muted={true}
              mirrored={shouldMirrorSelf}
              filterCss={isScreenSharing ? '' : filterCss}
              videoRefExternal={localVideoRef}
              className={`w-full h-full ${isScreenSharing ? 'object-contain bg-black' : 'object-cover'}`}
            />

            <button
              type="button"
              onClick={() => setExpandedTarget(null)}
              className="absolute top-3.5 right-3.5 h-10 px-3 rounded-full bg-black/65 hover:bg-black/85 border border-white/15 text-white text-xs font-semibold flex items-center gap-1.5 backdrop-blur-md cursor-pointer transition-colors"
              aria-label="Exit full screen self video"
            >
              <Minimize2 className="w-4 h-4" />
              <span>Exit Full Screen</span>
            </button>

            <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/75 to-transparent flex items-center justify-between pointer-events-none">
              <span className="text-sm font-semibold text-white">
                {isScreenSharing ? 'Your Screen Share' : 'You'}
              </span>
            </div>

            {/* Secondary Remote PiP Card when self is expanded */}
            {remoteEntries[0] && (
              <button
                type="button"
                onClick={() => setExpandedTarget({ kind: 'remote', peerId: remoteEntries[0][0] })}
                title="Tap to switch to remote view"
                className="absolute bottom-4 right-4 w-28 sm:w-36 aspect-[3/4] rounded-2xl overflow-hidden bg-slate-900 border-2 border-white/25 shadow-2xl cursor-pointer flex items-center justify-center"
              >
                {remoteEntries[0][1].getVideoTracks().some((t) => t.readyState === 'live' && t.enabled) &&
                !(
                  activeCall.participantDetails?.[remoteEntries[0][0]]?.videoOff &&
                  !activeCall.participantDetails?.[remoteEntries[0][0]]?.screenSharing
                ) ? (
                  <StreamVideoPlayer
                    stream={remoteEntries[0][1]}
                    muted={true}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Avatar
                    src={getAvatarUrl(
                      remoteEntries[0][0],
                      activeCall.participantDetails?.[remoteEntries[0][0]]?.avatar
                    )}
                    name={activeCall.participantDetails?.[remoteEntries[0][0]]?.name || 'Member'}
                    size="md"
                  />
                )}
              </button>
            )}
          </div>
        ) : expandedRemoteEntry ? (
          /* Single Remote Participant Expanded Full Screen */
          (() => {
            const [peerId, stream] = expandedRemoteEntry;
            const info = activeCall.participantDetails?.[peerId];
            const peerPhoto = getAvatarUrl(peerId, info?.avatar);
            const hasTrackVideo =
              stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled) &&
              !(info?.videoOff && !info?.screenSharing);

            return (
              <div
                onDoubleClick={() => setExpandedTarget(null)}
                className="relative w-full h-full rounded-3xl overflow-hidden bg-slate-950 border border-white/15 shadow-2xl flex items-center justify-center"
              >
                {hasTrackVideo ? (
                  <StreamVideoPlayer
                    stream={stream}
                    muted={true}
                    videoRefExternal={primaryRemoteVideoRef}
                    className={`w-full h-full ${info?.screenSharing ? 'object-contain bg-black' : 'object-cover'}`}
                  />
                ) : (
                  <div className="flex flex-col items-center gap-3">
                    <Avatar
                      src={peerPhoto}
                      name={info?.name || 'Family Member'}
                      size="3xl"
                      className="ring-2 ring-white/20"
                    />
                    <p className="text-base font-semibold">{info?.name || 'Connected'}</p>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setExpandedTarget(null)}
                  className="absolute top-3.5 right-3.5 h-10 px-3 rounded-full bg-black/65 hover:bg-black/85 border border-white/15 text-white text-xs font-semibold flex items-center gap-1.5 backdrop-blur-md cursor-pointer transition-colors"
                  aria-label="Exit full screen video"
                >
                  <Minimize2 className="w-4 h-4" />
                  <span>Exit Full Screen</span>
                </button>

                <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/75 via-black/30 to-transparent flex items-center justify-between pointer-events-none">
                  <span className="text-sm font-semibold text-white truncate">
                    {info?.name || 'Family Member'}
                  </span>
                  <div className="flex items-center gap-2">
                    {info?.muted && <MicOff className="w-4 h-4 text-rose-400" />}
                    {info?.screenSharing && <MonitorUp className="w-4 h-4 text-emerald-400" />}
                  </div>
                </div>
              </div>
            );
          })()
        ) : remoteEntries.length > 0 && hasRemoteVideo ? (
          /* Standard 1:1 / Group Video Grid */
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
              const peerPhoto = getAvatarUrl(peerId, info?.avatar);
              const hasTrackVideo =
                stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled) &&
                !(info?.videoOff && !info?.screenSharing);
              return (
                <div
                  key={peerId}
                  onDoubleClick={() => setExpandedTarget({ kind: 'remote', peerId })}
                  className="relative w-full h-full rounded-3xl overflow-hidden bg-slate-900/90 border border-white/10 flex items-center justify-center shadow-2xl group"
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
                        src={peerPhoto}
                        name={info?.name || 'Member'}
                        size="2xl"
                        className="ring-2 ring-white/20"
                      />
                      <p className="text-sm font-semibold">{info?.name || 'Connected'}</p>
                    </div>
                  )}

                  {/* Fullscreen Expand Button */}
                  <button
                    type="button"
                    onClick={() => setExpandedTarget({ kind: 'remote', peerId })}
                    className="absolute top-3 right-3 w-10 h-10 rounded-full bg-black/50 hover:bg-black/75 border border-white/15 text-white flex items-center justify-center backdrop-blur-md cursor-pointer transition-opacity sm:opacity-80 sm:group-hover:opacity-100"
                    title="Expand to full screen"
                    aria-label={`Expand ${info?.name || 'participant'} video`}
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>

                  {/* Bottom Name Scrim */}
                  <div className="absolute inset-x-0 bottom-0 p-3.5 bg-gradient-to-t from-black/75 via-black/30 to-transparent flex items-center justify-between pointer-events-none">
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
          /* Audio / Outgoing Ringing Portrait Centerpiece */
          <div className="flex flex-col items-center justify-center text-center max-w-md w-full space-y-5">
            <div className="relative flex items-center justify-center">
              {activeCall.status === 'ringing' && (
                <span
                  className="absolute -inset-5 rounded-full border border-emerald-400/20 animate-ping motion-reduce:animate-none"
                  style={{ animationDuration: '2.8s' }}
                />
              )}
              <div className="absolute -inset-6 rounded-full bg-emerald-500/15 blur-2xl" />
              <div className="relative p-1.5 rounded-full bg-gradient-to-b from-white/25 to-white/5 shadow-2xl">
                {activeCall.isGroup ? (
                  <div className="w-28 h-28 sm:w-36 sm:h-36 rounded-full bg-slate-900/90 flex items-center justify-center ring-2 ring-white/15">
                    <Users className="w-12 h-12 text-emerald-400" />
                  </div>
                ) : (
                  <Avatar
                    src={callAvatar}
                    name={callTitle}
                    size="3xl"
                    className="ring-2 ring-white/20"
                  />
                )}
              </div>
            </div>

            <div className="space-y-1">
              <h3 className="text-2xl font-bold tracking-tight text-white">{callTitle}</h3>
              <p className="text-sm text-slate-300 font-medium">{voiceCenterStatus}</p>
            </div>

            {/* Group Participant Status Strip (real uploaded photos) */}
            {activeCall.isGroup && participantList.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-3.5 pt-1 max-w-sm">
                {participantList.slice(0, 8).map((p) => {
                  const isJoined =
                    p.id === myUid ||
                    (activeCall.activeParticipantIds || []).includes(p.id);
                  return (
                    <div
                      key={p.id}
                      className={`flex flex-col items-center gap-1.5 transition-opacity ${
                        isJoined ? 'opacity-100' : 'opacity-50'
                      }`}
                    >
                      <div className="relative">
                        <Avatar
                          src={getAvatarUrl(p.id, p.avatar)}
                          name={p.name}
                          size="md"
                        />
                        {isJoined && (
                          <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-emerald-500 border-2 border-[#080C14] flex items-center justify-center">
                            <Check className="w-2.5 h-2.5 text-white" />
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-300 truncate max-w-[64px]">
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

        {/* Self Video / Screen Share Corner PiP Card (Tap Expand or Double-tap to Fullscreen) */}
        {hasSelfPreview && !isLocalExpanded && (
          <div className="absolute bottom-4 right-4 w-28 sm:w-36 aspect-[3/4] rounded-3xl overflow-hidden bg-slate-900 border-2 border-white/25 shadow-2xl z-20 group">
            <StreamVideoPlayer
              stream={isScreenSharing && screenStream ? screenStream : localStream}
              muted={true}
              mirrored={shouldMirrorSelf}
              filterCss={isScreenSharing ? '' : filterCss}
              videoRefExternal={localVideoRef}
              className={`w-full h-full ${isScreenSharing ? 'object-contain bg-black' : 'object-cover'}`}
            />

            <button
              type="button"
              onClick={() => setExpandedTarget({ kind: 'local' })}
              title="Expand my video full screen"
              aria-label="Expand self video to full screen"
              className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 hover:bg-black/80 border border-white/15 text-white flex items-center justify-center backdrop-blur-md cursor-pointer transition-colors"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>

            <span className="absolute bottom-2 left-2.5 text-[10px] font-semibold text-white drop-shadow pointer-events-none">
              {isScreenSharing ? 'Screen' : facingMode === 'environment' ? 'Back Cam' : 'You'}
            </span>
          </div>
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

      {/* Expandable Secondary Features Drawer (Reactions, Filters, Captions, Audio Output, Snapshot, Push) */}
      {(showMoreTray || showSoundboard || showFiltersPanel) && (
        <div className="relative z-20 px-4 pb-2 shrink-0 space-y-2">
          {showSoundboard && (
            <div className="max-w-md mx-auto p-2 rounded-2xl bg-slate-900/92 backdrop-blur-xl border border-white/15 flex items-center justify-around gap-1 shadow-2xl animate-in slide-in-from-bottom-2">
              {SOUNDBOARD_ITEMS.map((item) => (
                <button
                  key={item.emoji}
                  type="button"
                  onClick={() => sendReaction(item.emoji, item.label)}
                  className="flex flex-col items-center px-2.5 py-1.5 rounded-xl hover:bg-white/10 active:scale-110 transition-all cursor-pointer"
                >
                  <span className="text-2xl">{item.emoji}</span>
                  <span className="text-[10px] font-medium text-slate-300">{item.label}</span>
                </button>
              ))}
            </div>
          )}

          {showFiltersPanel && (
            <div className="max-w-md mx-auto p-2 rounded-2xl bg-slate-900/92 backdrop-blur-xl border border-white/15 flex items-center gap-1.5 overflow-x-auto no-scrollbar shadow-2xl animate-in slide-in-from-bottom-2">
              {VIDEO_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setActiveFilter(f.id)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    activeFilter === f.id
                      ? 'bg-emerald-500 text-slate-950'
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
            <div className="max-w-md mx-auto p-3.5 rounded-3xl bg-slate-900/95 backdrop-blur-xl border border-white/15 shadow-2xl animate-in slide-in-from-bottom-2 space-y-3">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-slate-300">More Call Controls</span>
                <button
                  type="button"
                  onClick={() => setShowMoreTray(false)}
                  className="p-1 rounded-full text-slate-400 hover:text-white cursor-pointer"
                  aria-label="Close tools"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowSoundboard((v) => !v);
                    setShowFiltersPanel(false);
                  }}
                  className={`py-2.5 px-2 rounded-2xl text-xs font-semibold flex flex-col items-center gap-1.5 cursor-pointer transition-colors ${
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
                  className={`py-2.5 px-2 rounded-2xl text-xs font-semibold flex flex-col items-center gap-1.5 cursor-pointer transition-colors ${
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
                  className={`py-2.5 px-2 rounded-2xl text-xs font-semibold flex flex-col items-center gap-1.5 cursor-pointer transition-colors ${
                    captionsEnabled
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-white/10 hover:bg-white/15 text-slate-100'
                  }`}
                >
                  <Captions className="w-4 h-4" />
                  <span>{captionsEnabled ? 'Captions' : 'Captions'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleCaptureSnapshot}
                  className="py-2.5 px-2 rounded-2xl text-xs font-semibold flex flex-col items-center gap-1.5 cursor-pointer transition-colors bg-white/10 hover:bg-white/15 text-slate-100"
                >
                  <Camera className="w-4 h-4" />
                  <span>Snapshot</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSoundEffectsEnabled(!soundEffectsEnabled)}
                  className={`py-2.5 px-2 rounded-2xl text-xs font-semibold flex flex-col items-center gap-1.5 cursor-pointer transition-colors ${
                    soundEffectsEnabled
                      ? 'bg-white/10 hover:bg-white/15 text-slate-100'
                      : 'bg-white/5 text-slate-400'
                  }`}
                >
                  <Bell className="w-4 h-4" />
                  <span>{soundEffectsEnabled ? 'SFX On' : 'SFX Off'}</span>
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

              {audioOutputDevices.length > 1 && (
                <div className="pt-1 border-t border-white/10 space-y-1.5">
                  <p className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5 px-1">
                    <Headphones className="w-3.5 h-3.5" />
                    <span>Audio Output</span>
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {audioOutputDevices.map((dev) => (
                      <button
                        key={dev.deviceId}
                        type="button"
                        onClick={() => setAudioOutputDevice(dev.deviceId)}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-medium cursor-pointer transition-colors ${
                          selectedAudioOutputId === dev.deviceId ||
                          (!selectedAudioOutputId && dev.deviceId === 'default')
                            ? 'bg-emerald-500 text-slate-950 font-semibold'
                            : 'bg-white/10 text-slate-200 hover:bg-white/15'
                        }`}
                      >
                        {dev.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {callPushPermission === 'default' && (
                <button
                  type="button"
                  onClick={enableCallNotifications}
                  className="w-full py-2 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/25 text-emerald-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>Enable Mobile Incoming Call Push Alerts</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Primary Ergonomic Hardware & Media Dock */}
      <div className="relative z-20 px-3 sm:px-4 pb-5 pt-2 flex justify-center shrink-0">
        <div className="inline-flex items-center gap-1.5 sm:gap-3 px-3 sm:px-4 py-2.5 rounded-3xl bg-white/10 backdrop-blur-2xl border border-white/15 shadow-2xl max-w-full">
          {/* Mic */}
          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={toggleMute}
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                isMuted
                  ? 'bg-white text-slate-950 shadow-md'
                  : 'bg-white/12 hover:bg-white/22 text-white'
              }`}
              title={isMuted ? 'Unmute Microphone' : 'Mute Microphone'}
              aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
            >
              {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
            <span className="text-[10px] font-medium text-slate-300">
              {isMuted ? 'Muted' : 'Mic'}
            </span>
          </div>

          {/* Camera */}
          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={toggleVideo}
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                isVideoOff
                  ? 'bg-white text-slate-950 shadow-md'
                  : 'bg-white/12 hover:bg-white/22 text-white'
              }`}
              title={isVideoOff ? 'Turn Camera On' : 'Turn Camera Off'}
              aria-label={isVideoOff ? 'Turn camera on' : 'Turn camera off'}
            >
              {isVideoOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
            </button>
            <span className="text-[10px] font-medium text-slate-300">
              {isVideoOff ? 'Cam Off' : 'Video'}
            </span>
          </div>

          {/* Front / Back Camera Switch */}
          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={flipCamera}
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                facingMode === 'environment'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-white/12 hover:bg-white/22 text-white'
              }`}
              title={
                hasMultipleCameras
                  ? 'Switch Front / Back Camera'
                  : 'Switch Camera'
              }
              aria-label="Switch front and back camera"
            >
              <SwitchCamera className="w-5 h-5" />
            </button>
            <span className="text-[10px] font-medium text-slate-300">
              {facingMode === 'environment' ? 'Back' : 'Flip'}
            </span>
          </div>

          {/* Speaker */}
          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={toggleSpeakerMute}
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                isSpeakerMuted
                  ? 'bg-white text-slate-950 shadow-md'
                  : 'bg-white/12 hover:bg-white/22 text-white'
              }`}
              title={isSpeakerMuted ? 'Unmute Call Speaker' : 'Mute Call Speaker'}
              aria-label={isSpeakerMuted ? 'Unmute speaker' : 'Mute speaker'}
            >
              {isSpeakerMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>
            <span className="text-[10px] font-medium text-slate-300">
              {isSpeakerMuted ? 'Spk Off' : 'Speaker'}
            </span>
          </div>

          {/* Screen Share */}
          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={toggleScreenShare}
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                isScreenSharing
                  ? 'bg-emerald-500 text-slate-950 shadow-md'
                  : 'bg-white/12 hover:bg-white/22 text-white'
              }`}
              title={isScreenSharing ? 'Stop Screen Share' : 'Share Screen'}
              aria-label={isScreenSharing ? 'Stop screen share' : 'Share screen'}
            >
              <MonitorUp className="w-5 h-5" />
            </button>
            <span className="text-[10px] font-medium text-slate-300">
              {isScreenSharing ? 'Sharing' : 'Share'}
            </span>
          </div>

          {/* End Call */}
          <div className="flex flex-col items-center gap-1 pl-0.5">
            <button
              type="button"
              onClick={hangUp}
              className="w-12 h-11 sm:w-14 sm:h-12 rounded-full bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-950/60 flex items-center justify-center transition-all active:scale-95 cursor-pointer"
              title="End Call"
              aria-label="End call"
            >
              <PhoneOff className="w-5 h-5" />
            </button>
            <span className="text-[10px] font-medium text-rose-300">End</span>
          </div>
        </div>
      </div>

      {/* Participants & Add People Sheet */}
      {showParticipantsSheet && (
        <div className="fixed inset-0 z-[90] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150">
          <div className="w-full sm:max-w-md bg-[#111724] text-white rounded-t-3xl sm:rounded-3xl border border-white/15 shadow-2xl max-h-[82vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">People in Call</h3>
                <p className="text-xs text-slate-400">
                  Manage members or invite someone to join
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowParticipantsSheet(false)}
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
                aria-label="Close participants"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-5">
              {/* Current Active & Ringing Participants */}
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  In This Call ({participantList.length})
                </p>
                <div className="space-y-2">
                  {participantList.map((p) => {
                    const isSelf = p.id === myUid;
                    const isJoined =
                      isSelf || (activeCall.activeParticipantIds || []).includes(p.id);
                    const pAvatar = getAvatarUrl(p.id, p.avatar);
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-2xl bg-white/5 border border-white/10"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar src={pAvatar} name={p.name} size="md" />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">
                              {p.name} {isSelf ? '(You)' : ''}
                            </p>
                            <p className="text-xs text-slate-400">
                              {isJoined ? 'Connected' : 'Ringing / Invited'}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {p.muted && <MicOff className="w-4 h-4 text-rose-400" />}
                          {p.screenSharing && <MonitorUp className="w-4 h-4 text-emerald-400" />}
                          {!isJoined && (
                            <button
                              type="button"
                              disabled={invitingUid === p.id}
                              onClick={() =>
                                handleInviteMember({
                                  id: p.id,
                                  name: p.name,
                                  avatar: pAvatar,
                                })
                              }
                              className="px-2.5 py-1 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {invitingUid === p.id ? 'Ringing...' : 'Ring'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Invite / Add Someone Else */}
              <div className="space-y-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Add Someone to Call
                </p>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={inviteSearch}
                    onChange={(e) => setInviteSearch(e.target.value)}
                    placeholder="Search family, name, phone, or email..."
                    className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-white/8 border border-white/12 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-400/50"
                  />
                  {isSearchingDirectory && (
                    <Loader2 className="w-4 h-4 text-emerald-400 animate-spin absolute right-3.5 top-1/2 -translate-y-1/2" />
                  )}
                </div>

                {mergedInvitableContacts.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-4">
                    {inviteSearch.trim()
                      ? 'No matching FamilyHub contacts found.'
                      : 'Search by name, phone, or email to add someone to this call.'}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {mergedInvitableContacts.slice(0, 15).map((contact) => {
                      const alreadyActive = (activeCall.activeParticipantIds || []).includes(
                        contact.id
                      );
                      const isInvited = invitingUid === contact.id;
                      return (
                        <div
                          key={contact.id}
                          className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-2xl bg-white/5 border border-white/8"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar src={contact.avatar} name={contact.name} size="md" />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold truncate">{contact.name}</p>
                              {contact.subtitle && (
                                <p className="text-xs text-slate-400 truncate">
                                  {contact.subtitle}
                                </p>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={alreadyActive || isInvited}
                            onClick={() => handleInviteMember(contact)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 ${
                              alreadyActive
                                ? 'bg-white/10 text-slate-300'
                                : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                            }`}
                          >
                            {isInvited ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <UserPlus className="w-3.5 h-3.5" />
                            )}
                            <span>{alreadyActive ? 'In Call' : 'Add'}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
