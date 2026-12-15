import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { useCall } from '../../context/CallContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useBackButtonClose } from '../../hooks/useOverlayDismiss';
import { auth, db } from '../../lib/firebase';
import { resolveUploadedPhotoUrl } from '../../services/callService';
import { ringtoneService } from '../../services/ringtoneService';
import {
  CALL_BACKGROUND_PRESETS,
  callBackgroundService,
  CallBackgroundPreference,
} from '../../services/callBackgroundService';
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
  Volume1,
  Volume2,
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
  ArrowLeftRight,
  ChevronDown,
  Music,
  VolumeX,
  Image as ImageIcon,
  Film,
  RotateCcw,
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

const QUICK_REACTIONS = [
  { emoji: '❤️', label: 'Love' },
  { emoji: '😂', label: 'Haha' },
  { emoji: '🥰', label: 'Lovely' },
  { emoji: '😘', label: 'Kiss' },
  { emoji: '🔥', label: 'Fire' },
  { emoji: '👏', label: 'Bravo' },
];

const EXTRA_REACTIONS = [
  { emoji: '🤣', label: 'ROFL' },
  { emoji: '🫶', label: 'Adore' },
  { emoji: '🎉', label: 'Party' },
  { emoji: '🤯', label: 'Mind Blown' },
  { emoji: '😭', label: 'Dramatic' },
  { emoji: '🫂', label: 'Hug' },
  { emoji: '🥳', label: 'Cheers' },
  { emoji: '🤩', label: 'Wow' },
];

const ALL_REACTIONS = [...QUICK_REACTIONS, ...EXTRA_REACTIONS];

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
    // Never silence the remote caller when switching Speaker <-> Private Earpiece mode
    el.muted = false;
    el.volume = speakerMuted ? 0.22 : 1;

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
    outgoingCallerTune,
    ringtoneAutoplayBlocked,
    unlockRingtoneAudio,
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

  const overlayRootRef = useRef<HTMLDivElement | null>(null);
  const primaryRemoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  const [activeFilter, setActiveFilter] = useState<VideoFilterId>('normal');
  const [mirrorLocal, setMirrorLocal] = useState(true);
  const [swappedView, setSwappedView] = useState(false);
  const [expandedTarget, setExpandedTarget] = useState<ExpandedVideoTarget>(null);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [hudHidden, setHudHidden] = useState(false);

  const [showMoreTray, setShowMoreTray] = useState(false);
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);
  const [showSoundboard, setShowSoundboard] = useState(false);
  const [showBackgroundPanel, setShowBackgroundPanel] = useState(false);
  const [showParticipantsSheet, setShowParticipantsSheet] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [audioUnlockCount, setAudioUnlockCount] = useState(0);

  // User-controlled Call Background (Custom Photo, Silent Video Clip, or Preset)
  const [bgPref, setBgPref] = useState<CallBackgroundPreference>(() =>
    callBackgroundService.getPreference(myUid)
  );
  const [bgMedia, setBgMedia] = useState<{
    url: string;
    mediaType: 'image' | 'video';
    fileName: string;
  } | null>(null);
  const [bgUploading, setBgUploading] = useState(false);
  const bgPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const bgVideoInputRef = useRef<HTMLInputElement | null>(null);

  // Live Online / Offline Presence Map for call participants
  const [peerUpdatedAtMap, setPeerUpdatedAtMap] = useState<Record<string, number>>({});
  const [presenceNowMs, setPresenceNowMs] = useState<number>(() => Date.now());

  // Fast game-like reaction streak & sparkle particles
  const [reactionStreak, setReactionStreak] = useState<{ emoji: string; count: number } | null>(null);
  const [burstParticles, setBurstParticles] = useState<
    Array<{ id: string; emoji: string; xPercent: number }>
  >([]);
  const streakTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Outgoing Caller Tune Video element ref + unmuted autoplay fallback
  const callerTuneVideoRef = useRef<HTMLVideoElement | null>(null);
  const [callerTuneVideoMutedFallback, setCallerTuneVideoMutedFallback] = useState(false);

  // Draggable floating preview window state (works smoothly with touch & mouse)
  const [pipCoords, setPipCoords] = useState<{ x: number; y: number } | null>(null);
  const [isDraggingPip, setIsDraggingPip] = useState(false);
  const pipCardRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    startClientX: 0,
    startClientY: 0,
    originX: 0,
    originY: 0,
    moved: false,
  });

  // Draggable Minimized Call Dock (1-click switch between Compact Icon Pill & Mini Video Card)
  const [minimizedStyle, setMinimizedStyle] = useState<'icon' | 'mini-video'>('icon');
  const [minCoords, setMinCoords] = useState<{ x: number; y: number } | null>(null);
  const [isDraggingMin, setIsDraggingMin] = useState(false);
  const minCardRef = useRef<HTMLDivElement | null>(null);
  const minDragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    startClientX: 0,
    startClientY: 0,
    originX: 0,
    originY: 0,
    moved: false,
  });

  // Invite & Participants lookup state (never calls useFamily() because CallOverlay renders above FamilyProvider)
  const [familyContacts, setFamilyContacts] = useState<InvitableContact[]>([]);
  const [chatContacts, setChatContacts] = useState<InvitableContact[]>([]);
  const [inviteSearch, setInviteSearch] = useState('');
  const [directoryResults, setDirectoryResults] = useState<InvitableContact[]>([]);
  const [isSearchingDirectory, setIsSearchingDirectory] = useState(false);
  const [invitingUid, setInvitingUid] = useState<string | null>(null);

  // Clamp draggable PiP coordinates cleanly when viewport rotates or resizes
  const clampPipCoords = useCallback((x: number, y: number) => {
    if (typeof window === 'undefined') return { x, y };
    const cardW = pipCardRef.current?.offsetWidth || (window.innerWidth < 640 ? 112 : 144);
    const cardH = pipCardRef.current?.offsetHeight || (window.innerWidth < 640 ? 154 : 196);
    const minX = 12;
    const maxX = Math.max(minX, window.innerWidth - cardW - 12);
    const minY = 64;
    const maxY = Math.max(minY, window.innerHeight - cardH - 96);
    return {
      x: Math.min(Math.max(x, minX), maxX),
      y: Math.min(Math.max(y, minY), maxY),
    };
  }, []);

  // Clamp draggable minimized call widget cleanly within viewport
  const clampMinCoords = useCallback((x: number, y: number) => {
    if (typeof window === 'undefined') return { x, y };
    const cardW = minCardRef.current?.offsetWidth || 240;
    const cardH = minCardRef.current?.offsetHeight || 64;
    const minX = 10;
    const maxX = Math.max(minX, window.innerWidth - cardW - 10);
    const minY = 10;
    const maxY = Math.max(minY, window.innerHeight - cardH - 10);
    return {
      x: Math.min(Math.max(x, minX), maxX),
      y: Math.min(Math.max(y, minY), maxY),
    };
  }, []);

  useEffect(() => {
    const onResize = () => {
      setPipCoords((prev) => (prev ? clampPipCoords(prev.x, prev.y) : null));
      setMinCoords((prev) => (prev ? clampMinCoords(prev.x, prev.y) : null));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [clampPipCoords, clampMinCoords]);

  // Re-clamp minimized widget if toggled between icon pill and mini-video card
  useEffect(() => {
    if (!isMinimized) return;
    const id = requestAnimationFrame(() => {
      setMinCoords((prev) => (prev ? clampMinCoords(prev.x, prev.y) : null));
    });
    return () => cancelAnimationFrame(id);
  }, [minimizedStyle, isMinimized, clampMinCoords]);

  // Subscribe to user's call background preferences & load custom image/muted-video blob URL
  useEffect(() => {
    setBgPref(callBackgroundService.getPreference(myUid));
    return callBackgroundService.subscribe(() => {
      setBgPref(callBackgroundService.getPreference(myUid));
    });
  }, [myUid]);

  useEffect(() => {
    let cancelled = false;
    let activeUrl: string | null = null;

    if (bgPref.mode !== 'custom') {
      setBgMedia(null);
      return;
    }

    callBackgroundService.getBackgroundMediaUrl(myUid).then((res) => {
      if (cancelled) {
        if (res?.url) URL.revokeObjectURL(res.url);
        return;
      }
      activeUrl = res?.url || null;
      setBgMedia(res);
    });

    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [myUid, bgPref.mode, bgPref.updatedAt]);

  // Real-time online/offline presence subscriptions for watched call peers
  const watchedPeerIds = useMemo(() => {
    const set = new Set<string>();
    if (incomingCall?.callerId && incomingCall.callerId !== myUid) {
      set.add(incomingCall.callerId);
    }
    if (activeCall) {
      if (activeCall.callerId && activeCall.callerId !== myUid) set.add(activeCall.callerId);
      (activeCall.calleeIds || []).forEach((id) => {
        if (id && id !== myUid) set.add(id);
      });
      Object.keys(activeCall.participantDetails || {}).forEach((id) => {
        if (id && id !== myUid) set.add(id);
      });
    }
    return Array.from(set).slice(0, 12).sort();
  }, [incomingCall?.callerId, activeCall, myUid]);

  const watchedPeerKey = watchedPeerIds.join(',');

  useEffect(() => {
    if (!watchedPeerKey) {
      setPeerUpdatedAtMap({});
      return;
    }
    const uids = watchedPeerKey.split(',').filter(Boolean);
    const unsubs = uids.map((uid) =>
      onSnapshot(
        doc(db, 'userDirectory', uid),
        (snap) => {
          const updatedAtStr = snap.exists() ? (snap.data() as any)?.updatedAt : null;
          const parsed = updatedAtStr ? Date.parse(updatedAtStr) : 0;
          setPeerUpdatedAtMap((prev) => ({
            ...prev,
            [uid]: Number.isFinite(parsed) ? parsed : 0,
          }));
        },
        () => {}
      )
    );
    const tick = setInterval(() => setPresenceNowMs(Date.now()), 15000);
    setPresenceNowMs(Date.now());
    return () => {
      clearInterval(tick);
      unsubs.forEach((fn) => fn());
    };
  }, [watchedPeerKey]);

  const getPeerPresence = useCallback(
    (uid?: string): 'online' | 'offline' | undefined => {
      if (!uid) return undefined;
      if (uid === myUid) return 'online';
      if (remoteStreams[uid]) return 'online';
      if (activeCall?.activeParticipantIds?.includes(uid)) return 'online';
      const ts = peerUpdatedAtMap[uid];
      if (ts && presenceNowMs - ts < 75000) return 'online';
      return 'offline';
    },
    [myUid, remoteStreams, activeCall?.activeParticipantIds, peerUpdatedAtMap, presenceNowMs]
  );

  // Auto-close emoji reaction tray after 5.5s idle so it never distracts the user
  useEffect(() => {
    if (!showSoundboard) return;
    const timer = setTimeout(() => {
      setShowSoundboard(false);
    }, 5500);
    return () => clearTimeout(timer);
  }, [showSoundboard]);

  const enterMinimizedMode = useCallback(() => {
    const hasLocalVid = Boolean(
      (localStream && localStream.getVideoTracks().length > 0 && !isVideoOff) ||
        (isScreenSharing && screenStream)
    );
    const hasRemoteVid = Object.values(remoteStreams).some((st) =>
      st.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled)
    );
    setMinimizedStyle(hasRemoteVid || hasLocalVid ? 'mini-video' : 'icon');
    setIsMinimized(true);
  }, [localStream, isVideoOff, isScreenSharing, screenStream, remoteStreams, setIsMinimized]);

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
    enterMinimizedMode,
    'active-call'
  );

  useBackButtonClose(
    Boolean(incomingCall && !activeCall),
    () => {
      if (incomingCall) declineIncomingCall(incomingCall);
    },
    'incoming-call'
  );

  // Track native fullscreen changes cleanly
  useEffect(() => {
    const onFsChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Reset transient overlay UI state when switching or ending calls
  useEffect(() => {
    setExpandedTarget(null);
    setSwappedView(false);
    setPipCoords(null);
    setMinCoords(null);
    setHudHidden(false);
    setShowParticipantsSheet(false);
    setShowMoreTray(false);
    setShowFiltersPanel(false);
    setShowSoundboard(false);
    setShowBackgroundPanel(false);
    setInviteSearch('');
    setDirectoryResults([]);
  }, [activeCall?.id]);

  // Load foreground custom video ringtone clip backdrop if user configured one
  const [incomingVideoClipUrl, setIncomingVideoClipUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!incomingCall || activeCall) {
      setIncomingVideoClipUrl((prev) => {
        if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }
    let cancelled = false;
    let createdObjectUrl: string | null = null;
    ringtoneService.getCustomClipUrl(myUid).then((clip) => {
      if (cancelled) {
        if (clip?.isObjectUrl && clip.url) URL.revokeObjectURL(clip.url);
        return;
      }
      if (clip?.mediaType === 'video') {
        createdObjectUrl = clip.isObjectUrl ? clip.url : null;
        setIncomingVideoClipUrl(clip.url);
      } else if (clip?.isObjectUrl && clip.url) {
        URL.revokeObjectURL(clip.url);
      }
    });
    return () => {
      cancelled = true;
      if (createdObjectUrl) URL.revokeObjectURL(createdObjectUrl);
    };
  }, [incomingCall?.id, activeCall, myUid]);

  // Attempt unmuted Caller Tune Video playback while ringing; fallback cleanly if browser blocks audio
  useEffect(() => {
    const isOutgoingVideoTune = Boolean(
      activeCall &&
        activeCall.status === 'ringing' &&
        activeCall.callerId === myUid &&
        outgoingCallerTune?.mode === 'custom' &&
        outgoingCallerTune.mediaType === 'video' &&
        outgoingCallerTune.mediaUrl
    );
    if (!isOutgoingVideoTune) {
      setCallerTuneVideoMutedFallback(false);
      return;
    }
    const vid = callerTuneVideoRef.current;
    if (!vid) return;
    vid.muted = false;
    vid.volume = 0.9;
    vid.play().catch(() => {
      vid.muted = true;
      setCallerTuneVideoMutedFallback(true);
      vid.play().catch(() => {});
    });
  }, [
    activeCall?.id,
    activeCall?.status,
    activeCall?.callerId,
    myUid,
    outgoingCallerTune?.mode,
    outgoingCallerTune?.mediaType,
    outgoingCallerTune?.mediaUrl,
  ]);

  const triggerFastReaction = useCallback(
    (emoji: string, label?: string) => {
      if (!activeCall) return;
      if (streakTimerRef.current) clearTimeout(streakTimerRef.current);
      setReactionStreak((prev) => ({
        emoji,
        count: prev && prev.emoji === emoji ? Math.min(99, prev.count + 1) : 1,
      }));
      streakTimerRef.current = setTimeout(() => {
        setReactionStreak(null);
      }, 1500);

      const extras = [0, 1].map((idx) => ({
        id: `burst_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        emoji,
        xPercent: Math.min(86, Math.max(12, 22 + Math.floor(Math.random() * 58))),
      }));
      setBurstParticles((prev) => [...prev.slice(-14), ...extras]);
      setTimeout(() => {
        const ids = new Set(extras.map((p) => p.id));
        setBurstParticles((prev) => prev.filter((p) => !ids.has(p.id)));
      }, 2200);

      void sendReaction(emoji, label);
      // Auto-close emoji picker after picking (2-click flow: open -> pick -> auto-off)
      setShowSoundboard(false);
    },
    [activeCall, sendReaction]
  );

  useEffect(() => {
    return () => {
      if (streakTimerRef.current) clearTimeout(streakTimerRef.current);
    };
  }, []);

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
            subtitle:
              m.role === 'owner'
                ? 'Family Owner'
                : m.role === 'admin'
                ? 'Admin'
                : 'Family Member',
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

  // Live directory lookup when searching by name, phone, or email inside Invite sheet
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
    }, 280);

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

  const toggleFullScreenMode = async () => {
    const el = overlayRootRef.current;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        setHudHidden(false);
      } else if (el && typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen();
      } else {
        setHudHidden((h) => !h);
      }
    } catch {
      setHudHidden((h) => !h);
    }
  };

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

      ctx.fillStyle = 'rgba(11, 20, 26, 0.72)';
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

  // Pointer drag handlers for floating video window (mouse + touch)
  const handlePipPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const card = pipCardRef.current;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
    try {
      card.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handlePipPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startClientX;
    const dy = e.clientY - st.startClientY;
    if (!st.moved && Math.hypot(dx, dy) >= 6) {
      st.moved = true;
      setIsDraggingPip(true);
    }
    if (st.moved) {
      setPipCoords(clampPipCoords(st.originX + dx, st.originY + dy));
    }
  };

  const handlePipPointerEnd = (
    e: React.PointerEvent<HTMLDivElement>,
    onTapAction: () => void
  ) => {
    const st = dragStateRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;
    const wasMoved = st.moved;
    st.active = false;
    st.moved = false;
    setIsDraggingPip(false);
    try {
      pipCardRef.current?.releasePointerCapture(e.pointerId);
    } catch {}

    if (!wasMoved) {
      onTapAction();
    }
  };

  const handleUploadCustomBackground = async (file: File | undefined) => {
    if (!file) return;
    setBgUploading(true);
    try {
      await callBackgroundService.saveCustomBackground(myUid, file);
      showSuccess(
        file.type.startsWith('video/')
          ? 'Muted video background saved'
          : 'Call background photo updated'
      );
      setShowBackgroundPanel(false);
    } catch (err: any) {
      showError(err?.message || 'Could not save call background');
    } finally {
      setBgUploading(false);
    }
  };

  // Drag handlers for Minimized Call Floating Dock / Mini-Video (mouse + touch)
  const handleMinPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if ((e.target as HTMLElement).closest('button')) return;
    const card = minCardRef.current;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    minDragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
    try {
      card.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handleMinPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = minDragStateRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startClientX;
    const dy = e.clientY - st.startClientY;
    if (!st.moved && Math.hypot(dx, dy) >= 6) {
      st.moved = true;
      setIsDraggingMin(true);
    }
    if (st.moved) {
      setMinCoords(clampMinCoords(st.originX + dx, st.originY + dy));
    }
  };

  const handleMinPointerEnd = (
    e: React.PointerEvent<HTMLDivElement>,
    onTapAction?: () => void
  ) => {
    const st = minDragStateRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;
    const wasMoved = st.moved;
    st.active = false;
    st.moved = false;
    setIsDraggingMin(false);
    try {
      minCardRef.current?.releasePointerCapture(e.pointerId);
    } catch {}
    if (!wasMoved && onTapAction) {
      onTapAction();
    }
  };

  const activePresetObj =
    CALL_BACKGROUND_PRESETS.find((p) => p.id === bgPref.presetId) ||
    CALL_BACKGROUND_PRESETS[0];

  const renderUserCallBackdrop = (fallbackPhoto?: string) => (
    <div className={`pointer-events-none absolute inset-0 overflow-hidden ${activePresetObj.canvasClass}`}>
      {bgPref.mode === 'custom' && bgMedia ? (
        bgMedia.mediaType === 'video' ? (
          <video
            key={bgMedia.url}
            src={bgMedia.url}
            autoPlay
            loop
            muted
            playsInline
            onLoadedMetadata={(e) => {
              e.currentTarget.muted = true;
              e.currentTarget.volume = 0;
            }}
            className="w-full h-full object-cover opacity-55"
          />
        ) : (
          <img
            src={bgMedia.url}
            alt=""
            className="w-full h-full object-cover opacity-55"
          />
        )
      ) : bgPref.mode === 'preset' ? null : fallbackPhoto ? (
        <img
          src={fallbackPhoto}
          alt=""
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover opacity-25 blur-3xl scale-125"
        />
      ) : null}
      <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/25 to-black/80" />
    </div>
  );

  // ============================================================
  // 1. Incoming Ringing Screen (Warm, Modern WhatsApp Style)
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
    const incomingCallerStatus = getPeerPresence(incomingCall.callerId);

    return (
      <div className="fixed inset-0 z-[80] bg-[#0B141A] text-white flex flex-col justify-between overflow-hidden select-none animate-in fade-in duration-200">
        {/* Call Backdrop: Custom Video Ringtone -> User Call Background -> Soft Caller Blur */}
        {incomingVideoClipUrl ? (
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <video
              src={incomingVideoClipUrl}
              autoPlay
              loop
              muted
              playsInline
              className="w-full h-full object-cover opacity-45 scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[#0B141A]/75 via-[#0B141A]/45 to-[#0B141A]/95" />
          </div>
        ) : (
          renderUserCallBackdrop(incomingPhoto)
        )}

        {/* Clean Top Call Label */}
        <div className="relative z-10 pt-10 sm:pt-14 px-6 flex flex-col items-center gap-2 text-center">
          <p className="text-xs font-semibold tracking-wide text-emerald-300 flex items-center justify-center gap-2">
            {incomingCall.type === 'video' ? (
              <Video className="w-3.5 h-3.5" />
            ) : (
              <Phone className="w-3.5 h-3.5" />
            )}
            <span>
              FamilyHub · Incoming {incomingCall.isGroup ? 'Group ' : ''}
              {incomingCall.type === 'video' ? 'Video Call' : 'Voice Call'}
            </span>
          </p>

          {ringtoneAutoplayBlocked && (
            <button
              type="button"
              onClick={unlockRingtoneAudio}
              className="mt-1 px-4 py-1.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 shadow-lg cursor-pointer transition-colors"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Tap to hear ringtone</span>
            </button>
          )}

          {callPushPermission === 'default' && (
            <button
              type="button"
              onClick={enableCallNotifications}
              className="text-xs text-slate-300 hover:text-white inline-flex items-center gap-1.5 underline underline-offset-4 decoration-white/25 cursor-pointer py-1"
            >
              <Bell className="w-3.5 h-3.5 text-emerald-300" />
              <span>Enable background ring notifications</span>
            </button>
          )}
        </div>

        {/* Clean Centerpiece Caller Portrait (No extra rings/borders) */}
        <div className="relative z-10 flex flex-col items-center text-center px-6 -mt-4">
          <Avatar
            src={incomingPhoto}
            name={displayName}
            size="3xl"
            status={incomingCallerStatus}
            className="shadow-2xl"
          />

          <h2 className="mt-6 text-2xl sm:text-3xl font-bold tracking-tight text-white max-w-sm text-balance">
            {displayName}
          </h2>

          <div className="mt-2 flex items-center justify-center gap-2 text-sm text-slate-300 font-medium">
            {incomingCallerStatus && (
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                  incomingCallerStatus === 'online'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-white/10 text-slate-300'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    incomingCallerStatus === 'online' ? 'bg-emerald-400' : 'bg-slate-400'
                  }`}
                />
                {incomingCallerStatus === 'online' ? 'Online' : 'Offline'}
              </span>
            )}
            <span>
              {incomingCall.isGroup
                ? `${incomingCall.callerName} invited you · ${totalInvited} members`
                : 'Ringing...'}
            </span>
          </div>

          {incomingCall.isGroup && groupParticipants.length > 0 && (
            <div className="mt-5 flex items-center justify-center -space-x-2">
              {groupParticipants.slice(0, 6).map((p) => (
                <Avatar
                  key={p.id}
                  src={getAvatarUrl(p.id, p.avatar)}
                  name={p.name}
                  size="sm"
                  className="ring-2 ring-[#0B141A]"
                />
              ))}
            </div>
          )}
        </div>

        {/* Ergonomic Bottom Accept / Decline Dock */}
        <div className="relative z-10 pb-12 sm:pb-16 px-6">
          <div className="max-w-sm mx-auto flex items-end justify-center gap-8 sm:gap-11">
            <div className="flex flex-col items-center gap-2.5">
              <button
                type="button"
                onClick={() => declineIncomingCall(incomingCall)}
                className="w-16 h-16 rounded-full bg-rose-500 hover:bg-rose-400 text-white flex items-center justify-center shadow-xl shadow-rose-950/50 active:scale-95 transition-transform cursor-pointer"
                aria-label="Decline call"
              >
                <PhoneOff className="w-6 h-6" />
              </button>
              <span className="text-xs font-medium text-slate-200">Decline</span>
            </div>

            {incomingCall.type === 'video' && (
              <div className="flex flex-col items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => acceptIncomingCall(incomingCall, { audioOnly: true })}
                  className="w-14 h-14 rounded-full bg-white/15 hover:bg-white/25 border border-white/15 text-white flex items-center justify-center backdrop-blur-md active:scale-95 transition-transform cursor-pointer"
                  aria-label="Answer with voice only"
                  title="Answer with Audio Only"
                >
                  <Phone className="w-5 h-5" />
                </button>
                <span className="text-xs font-medium text-slate-200">Audio</span>
              </div>
            )}

            <div className="flex flex-col items-center gap-2.5">
              <button
                type="button"
                onClick={() => acceptIncomingCall(incomingCall)}
                className="w-16 h-16 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white flex items-center justify-center shadow-xl shadow-emerald-950/50 active:scale-95 transition-transform cursor-pointer animate-pulse motion-reduce:animate-none"
                style={{ animationDuration: '2s' }}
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
  const primaryPeerId = otherParticipant?.id || activeCall.calleeIds?.find((id) => id !== myUid);
  const primaryPeerStatus = !activeCall.isGroup ? getPeerPresence(primaryPeerId) : undefined;
  const callTitle = activeCall.isGroup
    ? activeCall.chatName
    : otherParticipant?.name || activeCall.chatName || 'Family Call';
  const callAvatar = activeCall.isGroup
    ? getAvatarUrl(activeCall.callerId, activeCall.callerAvatar)
    : getAvatarUrl(
        primaryPeerId,
        otherParticipant?.avatar || activeCall.callerAvatar
      );

  const totalCount = new Set([
    activeCall.callerId,
    ...(activeCall.calleeIds || []),
    ...(activeCall.activeParticipantIds || []),
    ...Object.keys(activeCall.participantDetails || {}),
  ]).size;

  const primaryRemote = remoteEntries[0];
  const isSingleRemote = remoteEntries.length === 1;
  const primaryRemotePeerId = primaryRemote?.[0];
  const primaryRemoteStream = primaryRemote?.[1] || null;
  const primaryRemoteInfo = primaryRemotePeerId
    ? activeCall.participantDetails?.[primaryRemotePeerId]
    : undefined;
  const primaryRemoteHasVideo = Boolean(
    primaryRemoteStream &&
      primaryRemoteStream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled) &&
      !(primaryRemoteInfo?.videoOff && !primaryRemoteInfo?.screenSharing)
  );

  const hasAnyRemoteVideo = remoteEntries.some(([peerId, st]) => {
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
  const selfStream = isScreenSharing && screenStream ? screenStream : localStream;
  const shouldMirrorSelf = mirrorLocal && !isScreenSharing && facingMode === 'user';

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
  // 2. Draggable Minimized Call Widget (Icon Pill <-> Mini Video)
  // ============================================================
  if (isMinimized) {
    const miniStream = primaryRemoteHasVideo
      ? primaryRemoteStream
      : hasSelfPreview
      ? selfStream
      : null;
    const miniMirrored = !primaryRemoteHasVideo && shouldMirrorSelf;

    return (
      <>
        {persistentAudioPlayers}
        <div
          ref={minCardRef}
          onPointerDown={handleMinPointerDown}
          onPointerMove={handleMinPointerMove}
          onPointerUp={(e) => handleMinPointerEnd(e, () => setIsMinimized(false))}
          onPointerCancel={(e) => handleMinPointerEnd(e)}
          style={
            minCoords
              ? {
                  left: 0,
                  top: 0,
                  transform: `translate3d(${minCoords.x}px, ${minCoords.y}px, 0)`,
                }
              : undefined
          }
          className={`fixed z-[80] touch-none select-none ${
            minCoords ? '' : 'bottom-4 right-4'
          } ${isDraggingMin ? 'cursor-grabbing scale-[1.02]' : 'cursor-grab'}`}
        >
          {minimizedStyle === 'mini-video' ? (
            <div className="relative w-36 sm:w-44 aspect-[3/4] rounded-2xl overflow-hidden bg-[#111B21] text-white border border-white/20 shadow-[0_18px_45px_rgba(0,0,0,0.7)] flex flex-col justify-between">
              {/* Background Video or Avatar */}
              <div
                className="absolute inset-0 bg-[#0B141A]"
                title="Drag to move · Tap to open full call"
              >
                {miniStream ? (
                  <StreamVideoPlayer
                    stream={miniStream}
                    muted={true}
                    mirrored={miniMirrored}
                    className="w-full h-full object-cover pointer-events-none"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 p-2">
                    <Avatar
                      src={callAvatar}
                      name={callTitle}
                      size="lg"
                      status={primaryPeerStatus}
                    />
                    <span className="text-[11px] font-semibold truncate max-w-full">
                      {callTitle}
                    </span>
                  </div>
                )}
              </div>

              {/* Top Mini Status & Toggle to Compact Icon */}
              <div className="relative z-10 p-2 bg-gradient-to-b from-black/80 via-black/40 to-transparent flex items-center justify-between gap-1">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold truncate leading-tight">{callTitle}</p>
                  <p className="text-[10px] font-mono text-emerald-300 tabular-nums">
                    {activeCall.status === 'active'
                      ? formatDuration(callDurationSec)
                      : primaryPeerStatus === 'offline'
                      ? 'Offline'
                      : 'Calling...'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMinimizedStyle('icon')}
                  className="w-7 h-7 rounded-full bg-black/55 hover:bg-black/80 text-white flex items-center justify-center shrink-0 cursor-pointer"
                  title="Switch to compact icon bar"
                  aria-label="Switch to compact icon bar"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Bottom Mini Controls */}
              <div className="relative z-10 p-1.5 bg-gradient-to-t from-black/85 via-black/50 to-transparent flex items-center justify-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleMute}
                  className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                    isMuted ? 'bg-rose-500 text-white' : 'bg-white/15 hover:bg-white/25 text-white'
                  }`}
                  title={isMuted ? 'Unmute' : 'Mute'}
                  aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                >
                  {isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => setIsMinimized(false)}
                  className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
                  title="Full Screen Call"
                  aria-label="Expand call"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={hangUp}
                  className="w-8 h-8 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center cursor-pointer"
                  title="End Call"
                  aria-label="End call"
                >
                  <PhoneOff className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 pl-2.5 pr-2 py-2 rounded-full bg-[#111B21]/95 text-white border border-white/15 shadow-2xl backdrop-blur-xl max-w-[92vw]">
              <div
                className="flex items-center gap-2 min-w-0 pr-0.5"
                title="Drag to move · Tap to return to call"
              >
                <Avatar
                  src={callAvatar}
                  name={callTitle}
                  size="sm"
                  status={primaryPeerStatus || 'online'}
                />
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate max-w-[100px]">{callTitle}</p>
                  <p className="text-[11px] font-mono text-emerald-300 tabular-nums">
                    {activeCall.status === 'active'
                      ? formatDuration(callDurationSec)
                      : primaryPeerStatus === 'offline'
                      ? 'Offline'
                      : 'Calling...'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setMinimizedStyle('mini-video')}
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
                title="Show mini video window"
                aria-label="Show mini video window"
              >
                <Video className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={toggleMute}
                className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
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
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
                title="Return to Call"
                aria-label="Return to call"
              >
                <Maximize2 className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={hangUp}
                className="w-9 h-9 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center cursor-pointer"
                title="End Call"
                aria-label="End call"
              >
                <PhoneOff className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </>
    );
  }

  // ============================================================
  // 3. Active / Outgoing Call Studio (WhatsApp-Style Full-Bleed UI)
  // ============================================================

  const statusLine =
    activeCall.status === 'active'
      ? `${formatDuration(callDurationSec)} · ${
          primaryPeerStatus ? (primaryPeerStatus === 'online' ? 'Online · ' : 'Offline · ') : ''
        }${
          isSpeakerMuted
            ? 'Private Voice'
            : hasRemoteAudio
            ? 'Speaker Full'
            : callConnectionState === 'connected'
            ? 'Connected'
            : 'Connecting...'
        }${activeCall.isGroup ? ` · ${activeCall.activeParticipantIds?.length || 1} in call` : ''}`
      : activeCall.status === 'ringing'
      ? `${primaryPeerStatus === 'online' ? 'Online · Ringing...' : primaryPeerStatus === 'offline' ? 'Offline · Calling...' : 'Calling...'}`
      : 'Connecting...';

  const voiceCenterStatus =
    activeCall.status === 'ringing'
      ? 'Ringing...'
      : callConnectionState === 'failed'
      ? hasTurnConfigured
        ? 'Connection interrupted — tap Retry'
        : 'Connection blocked by router/carrier NAT (TURN server needed)'
      : callConnectionState === 'reconnecting'
      ? 'Reconnecting audio...'
      : callConnectionState === 'connected'
      ? hasRemoteAudio
        ? 'Connected · HD Voice'
        : 'Connected · Listen Only'
      : 'Connecting voice & media...';

  const expandedGroupEntry =
    expandedTarget?.kind === 'remote'
      ? remoteEntries.find(([pid]) => pid === expandedTarget.peerId)
      : undefined;

  // Full-bleed 1:1 Video Mode applies when:
  // - Single remote participant has live video (or swappedView puts self as main)
  // - Or user swapped local video onto main screen during a 1:1 / pre-video session
  const isFullBleed1to1 =
    !expandedGroupEntry &&
    (isSingleRemote && (primaryRemoteHasVideo || swappedView || hasSelfPreview)
      ? primaryRemoteHasVideo || (swappedView && hasSelfPreview)
      : !hasAnyRemoteVideo && swappedView && hasSelfPreview);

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
    <div
      ref={overlayRootRef}
      className="fixed inset-0 z-[80] bg-[#0B141A] text-white overflow-hidden select-none animate-in fade-in duration-150"
    >
      {persistentAudioPlayers}

      {/* ============================================================ */}
      {/* EDGE-TO-EDGE FULL-BLEED MAIN CALL CANVAS */}
      {/* ============================================================ */}
      <div
        onClick={() => {
          if (isFullBleed1to1 || hasAnyRemoteVideo) {
            setHudHidden((prev) => !prev);
          }
        }}
        className="absolute inset-0 z-0 flex items-center justify-center overflow-hidden bg-[#0B141A]"
      >
        {expandedGroupEntry ? (
          /* Single Group Peer Expanded Full Screen */
          (() => {
            const [peerId, stream] = expandedGroupEntry;
            const info = activeCall.participantDetails?.[peerId];
            const peerPhoto = getAvatarUrl(peerId, info?.avatar);
            const hasTrackVideo =
              stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled) &&
              !(info?.videoOff && !info?.screenSharing);

            return (
              <div
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setExpandedTarget(null);
                }}
                className="relative w-full h-full flex items-center justify-center bg-black"
              >
                {hasTrackVideo ? (
                  <StreamVideoPlayer
                    stream={stream}
                    muted={true}
                    videoRefExternal={primaryRemoteVideoRef}
                    className={`w-full h-full ${info?.screenSharing ? 'object-contain' : 'object-cover'}`}
                  />
                ) : (
                  <div className="flex flex-col items-center gap-3">
                    <Avatar
                      src={peerPhoto}
                      name={info?.name || 'Family Member'}
                      size="3xl"
                      className="ring-2 ring-white/20"
                    />
                    <p className="text-lg font-semibold">{info?.name || 'Connected'}</p>
                  </div>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpandedTarget(null);
                  }}
                  className="absolute top-20 right-4 h-10 px-3.5 rounded-full bg-black/60 hover:bg-black/80 border border-white/15 text-white text-xs font-semibold flex items-center gap-1.5 backdrop-blur-md cursor-pointer transition-colors z-20"
                  aria-label="Back to grid view"
                >
                  <Minimize2 className="w-4 h-4" />
                  <span>Back to Grid</span>
                </button>

                <div className="pointer-events-none absolute bottom-28 left-4 px-3 py-1.5 rounded-full bg-black/50 backdrop-blur-md text-xs font-semibold flex items-center gap-2">
                  <span>{info?.name || 'Family Member'}</span>
                  {info?.muted && <MicOff className="w-3.5 h-3.5 text-rose-400" />}
                  {info?.screenSharing && <MonitorUp className="w-3.5 h-3.5 text-emerald-400" />}
                </div>
              </div>
            );
          })()
        ) : isFullBleed1to1 ? (
          /* WhatsApp-Style Full-Screen 1:1 Video Stage (Main = Remote OR Swapped Self) */
          swappedView && hasSelfPreview ? (
            <StreamVideoPlayer
              stream={selfStream}
              muted={true}
              mirrored={shouldMirrorSelf}
              filterCss={isScreenSharing ? '' : filterCss}
              videoRefExternal={localVideoRef}
              className={`w-full h-full ${
                isScreenSharing ? 'object-contain bg-black' : 'object-cover'
              }`}
            />
          ) : primaryRemoteStream && primaryRemoteHasVideo ? (
            <StreamVideoPlayer
              stream={primaryRemoteStream}
              muted={true}
              videoRefExternal={primaryRemoteVideoRef}
              className={`w-full h-full ${
                primaryRemoteInfo?.screenSharing ? 'object-contain bg-black' : 'object-cover'
              }`}
            />
          ) : (
            /* Fallback Avatar on Full-Bleed Canvas when Swapped back and Remote Video is Off */
            <div className="relative w-full h-full flex flex-col items-center justify-center">
              {renderUserCallBackdrop(callAvatar)}
              <div className="relative z-10 flex flex-col items-center gap-3.5">
                <Avatar
                  src={callAvatar}
                  name={callTitle}
                  size="3xl"
                  status={primaryPeerStatus}
                  className="shadow-2xl"
                />
                <p className="text-xl font-bold">{callTitle}</p>
                <div className="flex items-center gap-2 text-sm text-slate-300">
                  {primaryPeerStatus && (
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                        primaryPeerStatus === 'online'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-white/10 text-slate-300'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          primaryPeerStatus === 'online' ? 'bg-emerald-400' : 'bg-slate-400'
                        }`}
                      />
                      {primaryPeerStatus === 'online' ? 'Online' : 'Offline'}
                    </span>
                  )}
                  <span>{voiceCenterStatus}</span>
                </div>
              </div>
            </div>
          )
        ) : remoteEntries.length > 1 && hasAnyRemoteVideo ? (
          /* Clean Edge-to-Edge Group Video Grid (Tap tile to expand full-screen) */
          <div
            className={`w-full h-full pt-16 pb-24 px-1.5 sm:px-3 grid gap-1.5 sm:gap-2.5 ${
              remoteEntries.length === 2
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
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpandedTarget({ kind: 'remote', peerId });
                  }}
                  className="relative w-full h-full rounded-2xl overflow-hidden bg-[#131F26] border border-white/10 flex items-center justify-center cursor-pointer group"
                >
                  {hasTrackVideo ? (
                    <StreamVideoPlayer
                      stream={stream}
                      muted={true}
                      videoRefExternal={idx === 0 ? primaryRemoteVideoRef : undefined}
                      className={`w-full h-full ${info?.screenSharing ? 'object-contain bg-black' : 'object-cover'}`}
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2.5">
                      <Avatar
                        src={peerPhoto}
                        name={info?.name || 'Member'}
                        size="2xl"
                        className="ring-2 ring-white/20"
                      />
                      <p className="text-sm font-semibold">{info?.name || 'Connected'}</p>
                    </div>
                  )}

                  <span className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-black/50 border border-white/15 text-white flex items-center justify-center backdrop-blur-md opacity-80 group-hover:opacity-100">
                    <Maximize2 className="w-3.5 h-3.5" />
                  </span>

                  <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/75 via-black/30 to-transparent flex items-center justify-between pointer-events-none">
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
        ) : activeCall.status === 'ringing' &&
          activeCall.callerId === myUid &&
          outgoingCallerTune?.mode === 'custom' &&
          outgoingCallerTune.mediaType === 'video' &&
          outgoingCallerTune.mediaUrl ? (
          /* Outgoing Caller Tune Video (plays automatically until call is answered/ended) */
          <div className="relative w-full h-full flex flex-col items-center justify-center text-center px-4 sm:px-6 overflow-hidden">
            <video
              src={outgoingCallerTune.mediaUrl}
              autoPlay
              loop
              muted
              playsInline
              className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-35 blur-2xl scale-110"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/75 via-black/40 to-black/90" />

            <div className="relative z-10 flex flex-col items-center max-w-md w-full gap-4">
              <div className="relative w-full max-w-[300px] sm:max-w-[340px] aspect-[9/14] max-h-[50vh] rounded-3xl overflow-hidden bg-black/90 border border-white/20 shadow-[0_24px_60px_rgba(0,0,0,0.75)]">
                <video
                  ref={callerTuneVideoRef}
                  src={outgoingCallerTune.mediaUrl}
                  autoPlay
                  loop
                  playsInline
                  muted={callerTuneVideoMutedFallback}
                  className="w-full h-full object-cover"
                />
                <div className="pointer-events-none absolute inset-x-0 top-0 p-3 bg-gradient-to-b from-black/75 to-transparent flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-300">
                    <Music className="w-3.5 h-3.5" />
                    Caller Tune
                  </span>
                  <span className="text-[11px] text-white/75 truncate">
                    {outgoingCallerTune.fileName || 'Playing until answered'}
                  </span>
                </div>
                {callerTuneVideoMutedFallback && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const v = callerTuneVideoRef.current;
                      if (v) {
                        v.muted = false;
                        v.volume = 0.9;
                        v.play().catch(() => {});
                      }
                      setCallerTuneVideoMutedFallback(false);
                    }}
                    className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shadow-lg cursor-pointer"
                  >
                    <VolumeX className="w-3.5 h-3.5" />
                    <span>Tap for sound</span>
                  </button>
                )}
              </div>

              <div className="space-y-1">
                <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                  {callTitle}
                </h3>
                <p className="text-xs sm:text-sm text-emerald-300 font-medium">
                  Ringing · Stops when answered
                </p>
              </div>
            </div>
          </div>
        ) : (
          /* Clean Audio / Connecting Call Portrait Centerpiece */
          <div className="relative w-full h-full flex flex-col items-center justify-center text-center px-6">
            {renderUserCallBackdrop(callAvatar)}

            <div className="relative z-10 flex flex-col items-center max-w-md w-full space-y-5">
              {activeCall.isGroup ? (
                <div className="w-28 h-28 sm:w-36 sm:h-36 rounded-full bg-[#131F26] flex items-center justify-center shadow-2xl">
                  <Users className="w-12 h-12 text-emerald-400" />
                </div>
              ) : (
                <Avatar
                  src={callAvatar}
                  name={callTitle}
                  size="3xl"
                  status={primaryPeerStatus}
                  className="shadow-2xl"
                />
              )}

              <div className="space-y-1.5">
                <h3 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  {callTitle}
                </h3>
                <div className="flex flex-wrap items-center justify-center gap-2 text-sm text-slate-300 font-medium">
                  {primaryPeerStatus && (
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                        primaryPeerStatus === 'online'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-white/10 text-slate-300'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          primaryPeerStatus === 'online' ? 'bg-emerald-400' : 'bg-slate-400'
                        }`}
                      />
                      {primaryPeerStatus === 'online' ? 'Online' : 'Offline'}
                    </span>
                  )}
                  <span>{voiceCenterStatus}</span>
                </div>

                {activeCall.status === 'ringing' &&
                  activeCall.callerId === myUid &&
                  outgoingCallerTune?.mode === 'custom' &&
                  outgoingCallerTune.mediaType === 'audio' && (
                    <p className="text-xs font-semibold text-emerald-300 flex items-center justify-center gap-1.5">
                      <Music className="w-3.5 h-3.5 animate-pulse" />
                      <span>
                        Caller Tune: {outgoingCallerTune.fileName || 'Custom audio'} · Stops on answer
                      </span>
                    </p>
                  )}

                {activeCall.status === 'ringing' &&
                  activeCall.callerId === myUid &&
                  ringtoneAutoplayBlocked && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        unlockRingtoneAudio();
                      }}
                      className="mt-1 px-4 py-1.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 shadow-lg cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>Tap to hear Caller Tune</span>
                    </button>
                  )}
              </div>

              {/* Clean Group Participant Row */}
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
                            <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-emerald-500 border-2 border-[#0B141A] flex items-center justify-center">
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
          </div>
        )}
      </div>

      {/* ============================================================ */}
      {/* DRAGGABLE FLOATING PREVIEW WINDOW (1-CLICK SWITCH + TOUCH/MOUSE DRAG) */}
      {/* ============================================================ */}
      {(hasSelfPreview || (swappedView && primaryRemoteStream)) && !expandedGroupEntry && (
        <div
          ref={pipCardRef}
          onPointerDown={handlePipPointerDown}
          onPointerMove={handlePipPointerMove}
          onPointerUp={(e) =>
            handlePipPointerEnd(e, () => {
              setSwappedView((prev) => !prev);
            })
          }
          onPointerCancel={(e) => handlePipPointerEnd(e, () => {})}
          style={
            pipCoords
              ? {
                  left: 0,
                  top: 0,
                  transform: `translate3d(${pipCoords.x}px, ${pipCoords.y}px, 0)`,
                }
              : undefined
          }
          className={`fixed z-30 w-28 sm:w-36 aspect-[3/4] rounded-2xl overflow-hidden bg-[#131F26] border border-white/25 shadow-[0_14px_40px_rgba(0,0,0,0.65)] touch-none select-none group ${
            pipCoords ? '' : 'right-3.5 sm:right-5 bottom-24 sm:bottom-28'
          } ${isDraggingPip ? 'cursor-grabbing scale-[1.03]' : 'cursor-grab transition-transform duration-150'}`}
          title="Drag anywhere · Tap to switch view"
        >
          {swappedView ? (
            /* When swapped, floating window renders the Remote Participant */
            primaryRemoteStream && primaryRemoteHasVideo ? (
              <StreamVideoPlayer
                stream={primaryRemoteStream}
                muted={true}
                videoRefExternal={primaryRemoteVideoRef}
                className={`w-full h-full pointer-events-none ${
                  primaryRemoteInfo?.screenSharing ? 'object-contain bg-black' : 'object-cover'
                }`}
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 bg-[#131F26] p-2">
                <Avatar
                  src={getAvatarUrl(primaryRemotePeerId, primaryRemoteInfo?.avatar || callAvatar)}
                  name={primaryRemoteInfo?.name || callTitle}
                  size="lg"
                />
                <span className="text-[11px] font-semibold truncate max-w-full px-1">
                  {(primaryRemoteInfo?.name || callTitle).split(' ')[0]}
                </span>
              </div>
            )
          ) : (
            /* Default: floating window renders Your Camera / Screen Share */
            <StreamVideoPlayer
              stream={selfStream}
              muted={true}
              mirrored={shouldMirrorSelf}
              filterCss={isScreenSharing ? '' : filterCss}
              videoRefExternal={localVideoRef}
              className={`w-full h-full pointer-events-none ${
                isScreenSharing ? 'object-contain bg-black' : 'object-cover'
              }`}
            />
          )}

          {/* Subtle Switch Icon & Label */}
          <div className="pointer-events-none absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/55 backdrop-blur-md flex items-center justify-center text-white/90">
            <ArrowLeftRight className="w-3 h-3" />
          </div>

          <div className="pointer-events-none absolute inset-x-0 bottom-0 px-2 py-1.5 bg-gradient-to-t from-black/75 to-transparent flex items-center justify-between">
            <span className="text-[10px] font-semibold text-white truncate">
              {swappedView
                ? (primaryRemoteInfo?.name || callTitle).split(' ')[0]
                : isScreenSharing
                ? 'Screen'
                : facingMode === 'environment'
                ? 'Back Cam'
                : 'You'}
            </span>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* CALL WAITING BANNER (Strictly 1 Active Call Per User) */}
      {/* ============================================================ */}
      {waitingIncomingCall && (
        <div className="relative z-30 mx-3 sm:mx-auto sm:max-w-lg mt-3 px-3.5 py-2.5 rounded-2xl bg-[#1F2C34]/95 border border-white/15 shadow-2xl backdrop-blur-xl flex items-center justify-between gap-3 animate-in slide-in-from-top-3 duration-200">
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

      {/* ============================================================ */}
      {/* MINIMAL FLOATING TOP HUD */}
      {/* ============================================================ */}
      <div
        className={`fixed top-0 inset-x-0 z-20 px-3.5 sm:px-5 py-3.5 bg-gradient-to-b from-black/75 via-black/35 to-transparent flex items-center justify-between gap-2 transition-opacity duration-200 ${
          hudHidden ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={enterMinimizedMode}
            className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md flex items-center justify-center cursor-pointer shrink-0 transition-colors"
            title="Minimize call"
            aria-label="Minimize call"
          >
            <ChevronDown className="w-5 h-5" />
          </button>

          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold tracking-tight truncate">
              {callTitle}
            </h2>
            <p className="text-xs font-mono tabular-nums text-emerald-300/95 truncate flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  activeCall.status === 'active' || primaryPeerStatus === 'online'
                    ? 'bg-emerald-400'
                    : primaryPeerStatus === 'offline'
                    ? 'bg-slate-400'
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
            className="h-11 px-3 rounded-full bg-white/12 hover:bg-white/22 backdrop-blur-md flex items-center gap-1.5 text-xs font-semibold cursor-pointer transition-colors"
            title="Add participant or view people in call"
            aria-label="Add participant"
          >
            <UserPlus className="w-4 h-4 text-emerald-300" />
            <span className="hidden sm:inline">Add</span>
            <span className="tabular-nums text-white/90">{totalCount}</span>
          </button>

          <button
            type="button"
            onClick={toggleFullScreenMode}
            className="w-11 h-11 rounded-full bg-white/12 hover:bg-white/22 backdrop-blur-md flex items-center justify-center cursor-pointer transition-colors"
            title={isNativeFullscreen ? 'Exit Full Screen' : 'Full Screen'}
            aria-label={isNativeFullscreen ? 'Exit full screen' : 'Enter full screen'}
          >
            {isNativeFullscreen ? (
              <Minimize2 className="w-4.5 h-4.5" />
            ) : (
              <Maximize2 className="w-4.5 h-4.5" />
            )}
          </button>
        </div>
      </div>

      {/* Warning / Action Banners (Mic permission, Autoplay unlock, ICE failed) */}
      <div className="fixed top-18 inset-x-0 z-20 px-4 space-y-2 pointer-events-none">
        {mediaWarning && (
          <div className="pointer-events-auto max-w-lg mx-auto px-3.5 py-2 rounded-2xl bg-amber-500/20 border border-amber-400/30 text-amber-100 text-xs flex items-center justify-between gap-2 backdrop-blur-xl">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-300" />
              <span className="truncate sm:whitespace-normal">{mediaWarning}</span>
            </div>
            <button
              type="button"
              onClick={retryLocalMedia}
              className="px-2.5 py-1 rounded-xl bg-amber-400 text-slate-950 font-semibold shrink-0 hover:bg-amber-300 cursor-pointer"
            >
              Retry Mic
            </button>
          </div>
        )}

        {audioBlocked && (
          <div className="pointer-events-auto max-w-lg mx-auto px-3.5 py-2 rounded-2xl bg-emerald-500/20 border border-emerald-400/35 text-emerald-100 text-xs flex items-center justify-between gap-2 backdrop-blur-xl">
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
              className="px-3 py-1 rounded-xl bg-emerald-500 text-slate-950 font-semibold shrink-0 hover:bg-emerald-400 cursor-pointer"
            >
              Enable Audio
            </button>
          </div>
        )}

        {activeCall.status === 'active' && callConnectionState === 'failed' && (
          <div className="pointer-events-auto max-w-lg mx-auto px-3.5 py-2 rounded-2xl bg-rose-500/25 border border-rose-400/35 text-rose-100 text-xs flex items-center justify-between gap-2 backdrop-blur-xl">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-300" />
              <span>
                {hasTurnConfigured
                  ? 'Peer connection lost. Tap Retry to reconnect.'
                  : 'Connection blocked by router/mobile NAT (TURN server not configured).'}
              </span>
            </div>
            <button
              type="button"
              onClick={reconnectCall}
              className="px-3 py-1 rounded-xl bg-rose-500 text-white font-semibold shrink-0 hover:bg-rose-400 cursor-pointer flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" /> Retry
            </button>
          </div>
        )}
      </div>

      {/* Floating Live Reactions (Animated Fountain + Streak Combo) */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-30">
        {floatingReactions.map((r) => (
          <div
            key={r.id}
            style={{ left: `${r.xPercent}%`, bottom: '22%' }}
            className="absolute flex flex-col items-center animate-call-emoji-float"
          >
            <span className="text-4xl sm:text-5xl drop-shadow-[0_8px_18px_rgba(0,0,0,0.65)]">
              {r.emoji}
            </span>
            <span className="mt-1 px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-xs text-[10px] font-bold text-white drop-shadow">
              {r.senderName.split(' ')[0]}
            </span>
          </div>
        ))}

        {burstParticles.map((p) => (
          <div
            key={p.id}
            style={{ left: `${p.xPercent}%`, bottom: '18%' }}
            className="absolute animate-call-emoji-float opacity-85"
          >
            <span className="text-2xl sm:text-3xl drop-shadow-lg">{p.emoji}</span>
          </div>
        ))}

        {reactionStreak && reactionStreak.count > 1 && (
          <div className="fixed bottom-38 left-1/2 -translate-x-1/2 px-3.5 py-1 rounded-full bg-gradient-to-r from-amber-500 to-rose-500 text-white text-xs font-black tracking-wide shadow-xl animate-bounce">
            {reactionStreak.emoji} ×{reactionStreak.count} COMBO!
          </div>
        )}
      </div>

      {/* Live Captions Card */}
      {(captionsEnabled || activeCaption) && (
        <div className="fixed bottom-36 left-1/2 -translate-x-1/2 w-[92%] max-w-lg z-30 pointer-events-none">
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

      {/* Hidden File Inputs for Custom Call Background (Photo or Silent Video Clip) */}
      <input
        ref={bgPhotoInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          void handleUploadCustomBackground(f);
        }}
      />
      <input
        ref={bgVideoInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          void handleUploadCustomBackground(f);
        }}
      />

      {/* ============================================================ */}
      {/* 2-CLICK AUTO-CLOSING EMOJIS + BACKGROUND PICKER + CONTROL DOCK */}
      {/* ============================================================ */}
      <div
        className={`fixed bottom-0 inset-x-0 z-20 px-3 sm:px-4 pb-5 pt-4 bg-gradient-to-t from-black/80 via-black/35 to-transparent flex flex-col items-center gap-2 transition-opacity duration-200 ${
          hudHidden ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        {(showMoreTray || showSoundboard || showFiltersPanel || showBackgroundPanel) && (
          <div className="w-full max-w-md space-y-2">
            {/* Click 1 opens, Click 2 picks & auto-closes */}
            {showSoundboard && (
              <div className="p-2.5 rounded-2xl bg-[#1F2C34]/95 backdrop-blur-xl border border-white/15 shadow-2xl animate-in slide-in-from-bottom-2 space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-bold text-slate-300">
                    Tap an emoji to send
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowSoundboard(false)}
                    className="p-1 rounded-full text-slate-400 hover:text-white cursor-pointer"
                    aria-label="Close emoji drawer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {ALL_REACTIONS.map((item) => (
                    <button
                      key={item.emoji}
                      type="button"
                      onClick={() => triggerFastReaction(item.emoji, item.label)}
                      className="flex flex-col items-center py-1.5 rounded-xl hover:bg-white/10 active:scale-125 transition-transform cursor-pointer"
                      title={item.label}
                    >
                      <span className="text-2xl leading-none">{item.emoji}</span>
                      <span className="text-[9px] font-medium text-slate-300 mt-1 truncate max-w-full">
                        {item.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {showBackgroundPanel && (
              <div className="p-3 rounded-2xl bg-[#1F2C34]/95 backdrop-blur-xl border border-white/15 shadow-2xl animate-in slide-in-from-bottom-2 space-y-2.5">
                <div className="flex items-center justify-between px-0.5">
                  <span className="text-xs font-semibold text-slate-200">
                    Call Background
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowBackgroundPanel(false)}
                    className="p-1 rounded-full text-slate-400 hover:text-white cursor-pointer"
                    aria-label="Close background picker"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Preset Themes */}
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                  {CALL_BACKGROUND_PRESETS.map((preset) => {
                    const isSelected =
                      bgPref.mode !== 'custom' && bgPref.presetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => callBackgroundService.setPresetBackground(myUid, preset.id)}
                        className={`flex flex-col items-center gap-1 shrink-0 cursor-pointer group`}
                      >
                        <div
                          className={`w-11 h-11 rounded-xl ${preset.previewClass} border-2 transition-all flex items-center justify-center ${
                            isSelected ? 'border-emerald-400 scale-105' : 'border-white/15'
                          }`}
                        >
                          {isSelected && <Check className="w-4 h-4 text-emerald-300" />}
                        </div>
                        <span className="text-[10px] text-slate-300">{preset.name}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Upload Photo or Muted Video Clip (without voice) */}
                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/10">
                  <button
                    type="button"
                    disabled={bgUploading}
                    onClick={() => bgPhotoInputRef.current?.click()}
                    className="py-2 px-2.5 rounded-xl bg-white/10 hover:bg-white/18 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-emerald-300" />
                    <span>Photo</span>
                  </button>
                  <button
                    type="button"
                    disabled={bgUploading}
                    onClick={() => bgVideoInputRef.current?.click()}
                    className="py-2 px-2.5 rounded-xl bg-white/10 hover:bg-white/18 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    title="Silent looping video clip (without voice)"
                  >
                    <Film className="w-3.5 h-3.5 text-indigo-300" />
                    <span>Video Clip (Silent)</span>
                  </button>
                </div>

                {bgPref.mode === 'custom' && (
                  <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl bg-white/8 text-[11px] text-slate-300">
                    <span className="truncate">
                      {bgPref.customMediaType === 'video' ? 'Silent video: ' : 'Photo: '}
                      {bgPref.customFileName || 'Custom'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void callBackgroundService.resetBackground(myUid);
                        showSuccess('Reset to default call background');
                      }}
                      className="text-rose-300 hover:text-rose-200 font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset
                    </button>
                  </div>
                )}
              </div>
            )}

            {showFiltersPanel && (
              <div className="p-2 rounded-2xl bg-[#1F2C34]/95 backdrop-blur-xl border border-white/15 flex items-center gap-1.5 overflow-x-auto no-scrollbar shadow-2xl animate-in slide-in-from-bottom-2">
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
              <div className="p-3.5 rounded-3xl bg-[#1F2C34]/95 backdrop-blur-2xl border border-white/15 shadow-2xl animate-in slide-in-from-bottom-2 space-y-3">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-semibold text-slate-300">More Call Options</span>
                  <button
                    type="button"
                    onClick={() => setShowMoreTray(false)}
                    className="p-1 rounded-full text-slate-400 hover:text-white cursor-pointer"
                    aria-label="Close options"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      toggleScreenShare();
                      setShowMoreTray(false);
                    }}
                    className={`py-2.5 px-2 rounded-2xl text-xs font-semibold flex flex-col items-center gap-1.5 cursor-pointer transition-colors ${
                      isScreenSharing
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-white/10 hover:bg-white/15 text-slate-100'
                    }`}
                  >
                    <MonitorUp className="w-4 h-4" />
                    <span>{isScreenSharing ? 'Stop Share' : 'Share Screen'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowParticipantsSheet(true);
                      setShowMoreTray(false);
                    }}
                    className="py-2.5 px-2 rounded-2xl text-xs font-semibold flex flex-col items-center gap-1.5 cursor-pointer transition-colors bg-white/10 hover:bg-white/15 text-slate-100"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>Add People</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowBackgroundPanel((v) => !v);
                      setShowSoundboard(false);
                      setShowFiltersPanel(false);
                      setShowMoreTray(false);
                    }}
                    className={`py-2.5 px-2 rounded-2xl text-xs font-semibold flex flex-col items-center gap-1.5 cursor-pointer transition-colors ${
                      bgPref.mode !== 'default'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-white/10 hover:bg-white/15 text-slate-100'
                    }`}
                  >
                    <ImageIcon className="w-4 h-4" />
                    <span>Background</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowFiltersPanel((v) => !v);
                      setShowSoundboard(false);
                      setShowBackgroundPanel(false);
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
                    <span>Captions</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCaptureSnapshot}
                    className="py-2.5 px-2 rounded-2xl text-xs font-semibold flex flex-col items-center gap-1.5 cursor-pointer transition-colors bg-white/10 hover:bg-white/15 text-slate-100"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Snapshot</span>
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setSoundEffectsEnabled(!soundEffectsEnabled)}
                    className="px-3 py-1.5 rounded-xl bg-white/8 hover:bg-white/15 text-xs font-medium text-slate-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    <span>Call Chimes: {soundEffectsEnabled ? 'On' : 'Off'}</span>
                  </button>

                  {captionsEnabled && (
                    <button
                      type="button"
                      onClick={() => setAutoTranslateCaptions(!autoTranslateCaptions)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                        autoTranslateCaptions
                          ? 'bg-indigo-500 text-white'
                          : 'bg-white/10 text-slate-200'
                      }`}
                    >
                      <Languages className="w-3.5 h-3.5" />
                      <span>Urdu / EN: {autoTranslateCaptions ? 'On' : 'Off'}</span>
                    </button>
                  )}
                </div>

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
                    className="w-full py-2 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/25 text-emerald-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    <span>Enable Background Incoming Call Alerts</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Minimal WhatsApp-Inspired Floating Control Pill */}
        <div className="inline-flex items-center gap-1.5 sm:gap-2.5 px-2.5 sm:px-4 py-2.5 rounded-full bg-[#1F2C34]/90 backdrop-blur-2xl border border-white/12 shadow-2xl max-w-full">
          <button
            type="button"
            onClick={toggleSpeakerMute}
            className={`w-10 h-10 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
              !isSpeakerMuted
                ? 'bg-white text-slate-950 shadow-md'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title={
              isSpeakerMuted
                ? 'Private Earpiece Voice (Tap for Full Speaker)'
                : 'Full Speaker Voice (Tap for Private Voice)'
            }
            aria-label={
              isSpeakerMuted
                ? 'Switch to full speaker voice'
                : 'Switch to private earpiece voice'
            }
          >
            {isSpeakerMuted ? <Volume1 className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={toggleVideo}
            className={`w-10 h-10 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
              isVideoOff
                ? 'bg-white text-slate-950 shadow-md'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title={isVideoOff ? 'Turn Camera On' : 'Turn Camera Off'}
            aria-label={isVideoOff ? 'Turn camera on' : 'Turn camera off'}
          >
            {isVideoOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={flipCamera}
            className={`w-10 h-10 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
              facingMode === 'environment'
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title={hasMultipleCameras ? 'Flip Front / Back Camera' : 'Flip Camera'}
            aria-label="Flip front and back camera"
          >
            <SwitchCamera className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={toggleMute}
            className={`w-10 h-10 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
              isMuted
                ? 'bg-white text-slate-950 shadow-md'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title={isMuted ? 'Unmute Microphone' : 'Mute Microphone'}
            aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          >
            {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          {/* Click 1 opens emoji tray -> Click 2 sends & auto-closes */}
          <button
            type="button"
            onClick={() => {
              setShowSoundboard((v) => !v);
              setShowFiltersPanel(false);
              setShowBackgroundPanel(false);
              setShowMoreTray(false);
            }}
            className={`w-10 h-10 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
              showSoundboard
                ? 'bg-emerald-500 text-slate-950 shadow-md'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title="Emoji Reactions (2 clicks)"
            aria-label="Open emoji reactions"
          >
            <SmilePlus className="w-5 h-5" />
          </button>

          {/* Direct 1-click Screen Share on tablet/desktop */}
          <button
            type="button"
            onClick={toggleScreenShare}
            className={`hidden sm:flex w-12 h-12 rounded-full items-center justify-center transition-all active:scale-95 cursor-pointer ${
              isScreenSharing
                ? 'bg-emerald-500 text-slate-950 shadow-md'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title={isScreenSharing ? 'Stop Screen Share' : 'Share Screen'}
            aria-label={isScreenSharing ? 'Stop screen share' : 'Share screen'}
          >
            <MonitorUp className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setShowMoreTray((v) => !v);
              setShowSoundboard(false);
            }}
            className={`relative w-10 h-10 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
              showMoreTray || showBackgroundPanel || showFiltersPanel || captionsEnabled
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title="More options (Background, Screen Share, Filters, Captions)"
            aria-label="More call options"
          >
            <MoreHorizontal className="w-5 h-5" />
            {isScreenSharing && (
              <span className="sm:hidden absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-400" />
            )}
          </button>

          <button
            type="button"
            onClick={hangUp}
            className="w-11 h-10 sm:w-14 sm:h-12 rounded-full bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-950/60 flex items-center justify-center transition-all active:scale-95 cursor-pointer"
            title="End Call"
            aria-label="End call"
          >
            <PhoneOff className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* ============================================================ */}
      {/* PARTICIPANTS & ADD PEOPLE SHEET */}
      {/* ============================================================ */}
      {showParticipantsSheet && (
        <div
          onClick={() => setShowParticipantsSheet(false)}
          className="fixed inset-0 z-[90] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-[#111B21] text-white rounded-t-3xl sm:rounded-3xl border border-white/15 shadow-2xl max-h-[82vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">People in Call</h3>
                <p className="text-xs text-slate-400">
                  Add family members or contacts to join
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
                <p className="text-xs font-semibold text-slate-400">
                  In This Call ({participantList.length})
                </p>
                <div className="space-y-2">
                  {participantList.map((p) => {
                    const isSelf = p.id === myUid;
                    const isJoined =
                      isSelf || (activeCall.activeParticipantIds || []).includes(p.id);
                    const pAvatar = getAvatarUrl(p.id, p.avatar);
                    const pPresence = getPeerPresence(p.id);
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-2xl bg-white/5 border border-white/10"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar src={pAvatar} name={p.name} size="md" status={pPresence} />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">
                              {p.name} {isSelf ? '(You)' : ''}
                            </p>
                            <p className="text-xs text-slate-400">
                              {isJoined
                                ? 'Connected · Online'
                                : pPresence === 'online'
                                ? 'Online · Ringing'
                                : 'Offline · Invited'}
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
                <p className="text-xs font-semibold text-slate-400">
                  Add Participant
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
