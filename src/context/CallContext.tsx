import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { auth, waitForAuthReady } from '../lib/firebase';
import {
  CallSession,
  CallType,
  CallParticipantInfo,
  CallReaction,
  CallCaption,
} from '../types';
import {
  callService,
  getIceConfig,
  hasTurnServerConfigured,
  getPeerPairId,
  resolveUploadedPhotoUrl,
  unlockCallAudioContext,
  playCallConnectedChime,
  playCallEndedChime,
  playSoundboardChime,
} from '../services/callService';
import { ringtoneService, SharedCallerTune } from '../services/ringtoneService';
import {
  CallPushPermissionState,
  dismissIncomingCallNotification,
  ensureCallServiceWorker,
  getCallNotificationPermission,
  requestCallNotificationPermission,
  showIncomingCallNotification,
  subscribeCallNotificationActions,
  syncPushSubscriptionIfGranted,
} from '../services/pushNotificationService';
import { aiService } from '../services/aiService';

export type CallConnectionState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'failed';

export interface FloatingCallReaction extends CallReaction {
  xPercent: number;
}

interface StartCallInput {
  familyId: string;
  chatId: string;
  chatName: string;
  isGroup: boolean;
  type: CallType;
  calleeIds: string[];
  participantDetails: Record<string, CallParticipantInfo>;
}

interface CallContextValue {
  activeCall: CallSession | null;
  incomingCall: CallSession | null;
  waitingIncomingCall: CallSession | null;
  localStream: MediaStream | null;
  screenStream: MediaStream | null;
  remoteStreams: Record<string, MediaStream>;
  resolvedAvatars: Record<string, string>;
  isMuted: boolean;
  isSpeakerMuted: boolean;
  isVideoOff: boolean;
  isScreenSharing: boolean;
  facingMode: 'user' | 'environment';
  hasMultipleCameras: boolean;
  audioOutputDevices: Array<{ deviceId: string; label: string }>;
  selectedAudioOutputId: string;
  setAudioOutputDevice: (deviceId: string) => void;
  isMinimized: boolean;
  setIsMinimized: (val: boolean) => void;
  soundEffectsEnabled: boolean;
  setSoundEffectsEnabled: (val: boolean) => void;
  callDurationSec: number;
  mediaWarning: string | null;
  callConnectionState: CallConnectionState;
  hasTurnConfigured: boolean;
  callPushPermission: CallPushPermissionState;
  enableCallNotifications: () => Promise<void>;
  floatingReactions: FloatingCallReaction[];
  outgoingCallerTune: SharedCallerTune | null;
  ringtoneAutoplayBlocked: boolean;
  unlockRingtoneAudio: () => void;
  captionsEnabled: boolean;
  toggleCaptions: () => void;
  autoTranslateCaptions: boolean;
  setAutoTranslateCaptions: (val: boolean) => void;
  activeCaption: CallCaption | null;
  startCall: (input: StartCallInput) => Promise<void>;
  acceptIncomingCall: (call: CallSession, options?: { audioOnly?: boolean }) => Promise<void>;
  declineIncomingCall: (call: CallSession) => Promise<void>;
  declineWaitingCall: () => Promise<void>;
  switchToWaitingCall: () => Promise<void>;
  inviteParticipantToCall: (target: { id: string; name: string; avatar?: string }) => Promise<void>;
  hangUp: () => Promise<void>;
  toggleMute: () => void;
  toggleSpeakerMute: () => void;
  toggleVideo: () => Promise<void>;
  flipCamera: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  retryLocalMedia: () => Promise<void>;
  reconnectCall: () => Promise<void>;
  sendReaction: (emoji: string, label?: string) => Promise<void>;
}

const CallContext = createContext<CallContextValue | undefined>(undefined);

function mapPeerStateToCallState(pc: RTCPeerConnection): Exclude<CallConnectionState, 'idle'> {
  const ice = pc.iceConnectionState;
  const conn = pc.connectionState;
  if (conn === 'connected' || ice === 'connected' || ice === 'completed') {
    return 'connected';
  }
  if (conn === 'failed' || ice === 'failed') {
    return 'failed';
  }
  if (conn === 'disconnected' || ice === 'disconnected') {
    return 'reconnecting';
  }
  return 'connecting';
}

export const CallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, authReady } = useAuth();
  const { showError, showSuccess } = useToast();

  const [activeCall, setActiveCall] = useState<CallSession | null>(null);
  const [incomingCall, setIncomingCall] = useState<CallSession | null>(null);
  const [waitingIncomingCall, setWaitingIncomingCall] = useState<CallSession | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [resolvedAvatars, setResolvedAvatars] = useState<Record<string, string>>({});

  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);
  const [audioOutputDevices, setAudioOutputDevices] = useState<Array<{ deviceId: string; label: string }>>([]);
  const [selectedAudioOutputId, setSelectedAudioOutputId] = useState<string>('');
  const [isMinimized, setIsMinimized] = useState(false);
  const [soundEffectsEnabled, setSoundEffectsEnabled] = useState(true);
  const [callDurationSec, setCallDurationSec] = useState(0);
  const [mediaWarning, setMediaWarning] = useState<string | null>(null);
  const [callConnectionState, setCallConnectionState] = useState<CallConnectionState>('idle');
  const [callPushPermission, setCallPushPermission] = useState<CallPushPermissionState>(() =>
    getCallNotificationPermission()
  );

  const [floatingReactions, setFloatingReactions] = useState<FloatingCallReaction[]>([]);
  const [outgoingCallerTune, setOutgoingCallerTune] = useState<SharedCallerTune | null>(null);
  const [ringtoneAutoplayBlocked, setRingtoneAutoplayBlocked] = useState(false);
  const [captionsEnabled, setCaptionsEnabled] = useState(false);
  const [autoTranslateCaptions, setAutoTranslateCaptions] = useState(true);
  const [activeCaption, setActiveCaption] = useState<CallCaption | null>(null);

  const hasTurnConfigured = hasTurnServerConfigured();

  // Refs for WebRTC & cleanup
  const activeCallRef = useRef<CallSession | null>(null);
  activeCallRef.current = activeCall;
  const incomingCallRef = useRef<CallSession | null>(null);
  incomingCallRef.current = incomingCall;
  const waitingCallRef = useRef<CallSession | null>(null);
  waitingCallRef.current = waitingIncomingCall;

  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const isMutedRef = useRef(false);
  isMutedRef.current = isMuted;
  const isVideoOffRef = useRef(false);
  isVideoOffRef.current = isVideoOff;
  const resolvedAvatarsRef = useRef<Record<string, string>>({});
  resolvedAvatarsRef.current = resolvedAvatars;

  const pcMapRef = useRef<Record<string, RTCPeerConnection>>({});
  const peerRemoteUidRef = useRef<Record<string, string>>({});
  const remoteStreamMapRef = useRef<Record<string, MediaStream>>({});
  const peerStatesRef = useRef<Record<string, Exclude<CallConnectionState, 'idle'>>>({});
  const iceRestartAttemptedRef = useRef<Record<string, boolean>>({});
  const unsubCallRef = useRef<(() => void) | null>(null);
  const unsubSubListenersRef = useRef<Array<() => void>>([]);
  const unsubByPcKeyRef = useRef<Record<string, Array<() => void>>>({});
  const handledPeerPairsRef = useRef<Set<string>>(new Set());
  const declinedCallIdsRef = useRef<Set<string>>(new Set());
  const notifiedCallIdsRef = useRef<Set<string>>(new Set());
  const remoteDescSetRef = useRef<Record<string, boolean>>({});
  const pendingIceRef = useRef<Record<string, RTCIceCandidateInit[]>>({});
  const signalingQueueRef = useRef<Record<string, Promise<void>>>({});
  const lastAppliedOfferSdpRef = useRef<Record<string, string>>({});
  const lastAppliedAnswerSdpRef = useRef<Record<string, string>>({});
  const lastSeenReactionIdRef = useRef<string | null>(null);
  const lastSeenCaptionIdRef = useRef<string | null>(null);
  const speechRecRef = useRef<any>(null);
  const prevStatusRef = useRef<string | null>(null);
  const outgoingTimeoutRef = useRef<any>(null);

  const refreshMediaDevices = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter((d) => d.kind === 'videoinput');
      setHasMultipleCameras(videoInputs.length > 1);

      const audioOutputs = devices
        .filter((d) => d.kind === 'audiooutput' && Boolean(d.deviceId))
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || (idx === 0 ? 'Default Speaker' : `Audio Output ${idx + 1}`),
        }));
      setAudioOutputDevices(audioOutputs);
    } catch {}
  }, []);

  const hydrateCallAvatars = useCallback(
    async (session: CallSession | null) => {
      if (!session) return;
      const myUid = auth.currentUser?.uid || user?.id;
      const updates: Record<string, string> = {};
      const missingUids: string[] = [];

      const candidateUids = new Set<string>([
        session.callerId,
        ...(session.calleeIds || []),
        ...(session.activeParticipantIds || []),
        ...Object.keys(session.participantDetails || {}),
      ]);

      const callerPhoto = resolveUploadedPhotoUrl(session.callerAvatar);
      if (callerPhoto) updates[session.callerId] = callerPhoto;

      if (myUid) {
        const myReal = resolveUploadedPhotoUrl(user?.avatar || user?.profileImage);
        if (myReal) updates[myUid] = myReal;
      }

      candidateUids.forEach((uid) => {
        if (!uid) return;
        const detailPhoto = resolveUploadedPhotoUrl(session.participantDetails?.[uid]?.avatar);
        if (detailPhoto) {
          updates[uid] = detailPhoto;
        } else if (!updates[uid] && !resolvedAvatarsRef.current[uid]) {
          missingUids.push(uid);
        }
      });

      if (Object.keys(updates).length > 0) {
        setResolvedAvatars((prev) => ({ ...prev, ...updates }));
      }

      if (missingUids.length > 0) {
        const fetched = await callService.fetchParticipantAvatars(missingUids);
        if (Object.keys(fetched).length > 0) {
          setResolvedAvatars((prev) => ({ ...prev, ...fetched }));
        }
      }
    },
    [user?.avatar, user?.id, user?.profileImage]
  );

  useEffect(() => {
    void hydrateCallAvatars(activeCall);
  }, [activeCall, hydrateCallAvatars]);

  useEffect(() => {
    void hydrateCallAvatars(incomingCall);
  }, [incomingCall, hydrateCallAvatars]);

  const recomputeCallConnectionState = useCallback(() => {
    if (!activeCallRef.current) {
      setCallConnectionState('idle');
      return;
    }
    const states = Object.values(peerStatesRef.current);
    if (states.length === 0) {
      setCallConnectionState('connecting');
      return;
    }
    if (states.some((s) => s === 'connected')) {
      setCallConnectionState('connected');
    } else if (states.some((s) => s === 'reconnecting')) {
      setCallConnectionState('reconnecting');
    } else if (states.every((s) => s === 'failed')) {
      setCallConnectionState('failed');
    } else {
      setCallConnectionState('connecting');
    }
  }, []);

  const enqueueSignaling = useCallback((pcKey: string, task: () => Promise<void>) => {
    const prev = signalingQueueRef.current[pcKey] || Promise.resolve();
    const next = prev
      .then(task)
      .catch((err) => {
        console.warn(`WebRTC signaling task error (${pcKey}):`, err);
      });
    signalingQueueRef.current[pcKey] = next;
    return next;
  }, []);

  const cleanupPeerConnection = useCallback(
    (pcKey: string) => {
      const unsubs = unsubByPcKeyRef.current[pcKey] || [];
      unsubs.forEach((fn) => {
        try {
          fn();
        } catch {}
      });
      delete unsubByPcKeyRef.current[pcKey];

      const pc = pcMapRef.current[pcKey];
      if (pc) {
        try {
          pc.onicecandidate = null;
          pc.ontrack = null;
          pc.oniceconnectionstatechange = null;
          pc.onconnectionstatechange = null;
          pc.close();
        } catch {}
        delete pcMapRef.current[pcKey];
      }

      const remoteUid = peerRemoteUidRef.current[pcKey];
      delete peerRemoteUidRef.current[pcKey];
      delete peerStatesRef.current[pcKey];
      delete iceRestartAttemptedRef.current[pcKey];
      delete remoteDescSetRef.current[pcKey];
      delete pendingIceRef.current[pcKey];
      delete lastAppliedOfferSdpRef.current[pcKey];
      delete lastAppliedAnswerSdpRef.current[pcKey];
      delete signalingQueueRef.current[pcKey];
      handledPeerPairsRef.current.delete(pcKey);

      if (remoteUid) {
        delete remoteStreamMapRef.current[remoteUid];
        setRemoteStreams((prev) => {
          if (!prev[remoteUid]) return prev;
          const copy = { ...prev };
          delete copy[remoteUid];
          return copy;
        });
      }
      recomputeCallConnectionState();
    },
    [recomputeCallConnectionState]
  );

  const cleanupCallResources = useCallback(() => {
    if (outgoingTimeoutRef.current) {
      clearTimeout(outgoingTimeoutRef.current);
      outgoingTimeoutRef.current = null;
    }
    if (unsubCallRef.current) {
      unsubCallRef.current();
      unsubCallRef.current = null;
    }
    unsubSubListenersRef.current.forEach((fn) => {
      try {
        fn();
      } catch {}
    });
    unsubSubListenersRef.current = [];

    Object.values(unsubByPcKeyRef.current).forEach((list) => {
      list.forEach((fn) => {
        try {
          fn();
        } catch {}
      });
    });
    unsubByPcKeyRef.current = {};

    handledPeerPairsRef.current.clear();
    remoteDescSetRef.current = {};
    pendingIceRef.current = {};
    signalingQueueRef.current = {};
    lastAppliedOfferSdpRef.current = {};
    lastAppliedAnswerSdpRef.current = {};
    peerStatesRef.current = {};
    peerRemoteUidRef.current = {};
    remoteStreamMapRef.current = {};
    iceRestartAttemptedRef.current = {};

    Object.values(pcMapRef.current).forEach((pc) => {
      try {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.oniceconnectionstatechange = null;
        pc.onconnectionstatechange = null;
        pc.close();
      } catch {}
    });
    pcMapRef.current = {};

    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {}
      speechRecRef.current = null;
    }

    setLocalStream(null);
    setScreenStream(null);
    setRemoteStreams({});
    setIsMuted(false);
    setIsSpeakerMuted(false);
    setIsVideoOff(false);
    setIsScreenSharing(false);
    setIsMinimized(false);
    setCallDurationSec(0);
    setMediaWarning(null);
    setCallConnectionState('idle');
    setOutgoingCallerTune(null);
    setRingtoneAutoplayBlocked(false);
    setCaptionsEnabled(false);
    setActiveCaption(null);
    prevStatusRef.current = null;
    lastSeenReactionIdRef.current = null;
    lastSeenCaptionIdRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      cleanupCallResources();
    };
  }, [cleanupCallResources]);

  // Register call notification service worker & sync push token silently if permission already granted
  useEffect(() => {
    if (!authReady) return;
    const uid = auth.currentUser?.uid || user?.id;
    void ensureCallServiceWorker();
    void syncPushSubscriptionIfGranted(uid);
    setCallPushPermission(getCallNotificationPermission());
  }, [authReady, user?.id]);

  const enableCallNotifications = useCallback(async () => {
    const uid = auth.currentUser?.uid || user?.id;
    const result = await requestCallNotificationPermission(uid);
    setCallPushPermission(result.permission);
    if (result.permission === 'granted') {
      showSuccess('Incoming call mobile alerts enabled');
    } else if (result.permission === 'denied') {
      showError('Notification permission denied in browser settings.');
    } else if (result.permission === 'unsupported') {
      showError('Notifications are not supported in this browser.');
    }
  }, [showError, showSuccess, user?.id]);

  // Helper to process incoming direct calls + invited calls consistently (1 active call at a time)
  const routeIncomingCallCandidate = useCallback(
    (candidate: CallSession | null) => {
      const currentActive = activeCallRef.current;
      if (!candidate) {
        setIncomingCall(null);
        setWaitingIncomingCall(null);
        return;
      }

      if (currentActive) {
        if (candidate.id === currentActive.id) {
          setIncomingCall(null);
          setWaitingIncomingCall(null);
          return;
        }
        // Strictly 1 active call per user: surface discreet waiting prompt without interrupting active audio
        setIncomingCall(null);
        setWaitingIncomingCall(candidate);
      } else {
        setWaitingIncomingCall(null);
        setIncomingCall(candidate);
      }

      if (!notifiedCallIdsRef.current.has(candidate.id)) {
        notifiedCallIdsRef.current.add(candidate.id);
        const callerPhoto =
          resolvedAvatarsRef.current[candidate.callerId] ||
          resolveUploadedPhotoUrl(candidate.callerAvatar) ||
          resolveUploadedPhotoUrl(candidate.participantDetails?.[candidate.callerId]?.avatar);
        void showIncomingCallNotification(candidate, callerPhoto);
      }
    },
    []
  );

  // Subscribe to direct incoming calls + call invite notifications
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!authReady || !uid) {
      setIncomingCall(null);
      setWaitingIncomingCall(null);
      return;
    }

    let directCalls: CallSession[] = [];
    let invitedCalls: CallSession[] = [];

    const evaluateCombined = () => {
      const myUid = auth.currentUser?.uid || uid;
      const mergedMap = new Map<string, CallSession>();
      [...directCalls, ...invitedCalls].forEach((c) => {
        if (!c?.id) return;
        if (c.status === 'ended' || c.status === 'declined' || c.status === 'missed') return;
        if (c.callerId === myUid && c.status === 'ringing') return;
        if ((c.activeParticipantIds || []).includes(myUid)) return;
        if (declinedCallIdsRef.current.has(c.id)) return;
        mergedMap.set(c.id, c);
      });

      const sorted = Array.from(mergedMap.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      routeIncomingCallCandidate(sorted[0] || null);
    };

    const unsubDirect = callService.subscribeIncomingCalls(uid, (calls) => {
      directCalls = calls;
      evaluateCombined();
    });

    const unsubInvites = callService.subscribeCallInvites(uid, async (callIds) => {
      if (callIds.length === 0) {
        invitedCalls = [];
        evaluateCombined();
        return;
      }
      const fetched = await Promise.all(callIds.map((cid) => callService.getCallById(cid)));
      const nowMs = Date.now();
      invitedCalls = fetched.filter((c): c is CallSession => {
        if (!c) return false;
        if (c.status === 'ended' || c.status === 'declined' || c.status === 'missed') return false;
        const createdMs = new Date(c.createdAt).getTime();
        return !isNaN(createdMs) && nowMs - createdMs < 120_000;
      });
      evaluateCombined();
    });

    return () => {
      unsubDirect();
      unsubInvites();
    };
  }, [authReady, routeIncomingCallCandidate, user?.id]);

  // Dismiss mobile notification automatically once call is no longer ringing
  useEffect(() => {
    if (activeCall?.id) {
      void dismissIncomingCallNotification(activeCall.id);
    }
  }, [activeCall?.id]);

  // Sync ringtone preset preference when user signs in
  useEffect(() => {
    if (authReady && user?.id) {
      void ringtoneService.syncFromCloud(auth.currentUser?.uid || user.id);
    }
  }, [authReady, user?.id]);

  // Play selected incoming ringtone OR callee's Caller Tune while ringing, stopping immediately once attended
  useEffect(() => {
    const myUid = auth.currentUser?.uid || user?.id;
    const isIncomingRinging = Boolean(incomingCall && !activeCall);
    const isOutgoingRinging = Boolean(
      activeCall &&
        activeCall.status === 'ringing' &&
        activeCall.callerId === myUid
    );

    if (!isIncomingRinging && !isOutgoingRinging) {
      ringtoneService.stopActivePlayback();
      setOutgoingCallerTune(null);
      setRingtoneAutoplayBlocked(false);
      return;
    }

    let cancelled = false;
    setRingtoneAutoplayBlocked(false);

    if (isIncomingRinging) {
      setOutgoingCallerTune(null);
      void ringtoneService.startIncomingRingtone(myUid, {
        loop: true,
        onAutoplayBlocked: () => {
          if (!cancelled) setRingtoneAutoplayBlocked(true);
        },
      });
      return () => {
        cancelled = true;
        ringtoneService.stopActivePlayback();
      };
    }

    // Outgoing Ringing: fetch callee's Caller Tune (video / audio / preset) & play until attended/ended
    const primaryCalleeId = !activeCall?.isGroup ? activeCall?.calleeIds?.[0] : undefined;
    const runOutgoing = async () => {
      const tune = primaryCalleeId
        ? await ringtoneService.getUserCallerTune(activeCall?.familyId, primaryCalleeId)
        : null;
      if (cancelled) return;
      setOutgoingCallerTune(tune);
      await ringtoneService.startOutgoingCallerTune(tune, {
        fallbackPreset: ringtoneService.getPreference(myUid).presetId,
        onAutoplayBlocked: () => {
          if (!cancelled) setRingtoneAutoplayBlocked(true);
        },
      });
    };

    void runOutgoing();

    return () => {
      cancelled = true;
      ringtoneService.stopActivePlayback();
      setOutgoingCallerTune(null);
    };
  }, [
    incomingCall?.id,
    activeCall?.id,
    activeCall?.status,
    activeCall?.callerId,
    activeCall?.familyId,
    activeCall?.isGroup,
    user?.id,
  ]);

  const unlockRingtoneAudio = useCallback(() => {
    const myUid = auth.currentUser?.uid || user?.id;
    unlockCallAudioContext();
    setRingtoneAutoplayBlocked(false);

    if (incomingCall && !activeCall) {
      void ringtoneService.startIncomingRingtone(myUid, { loop: true });
      return;
    }
    if (activeCall && activeCall.status === 'ringing' && activeCall.callerId === myUid) {
      void ringtoneService.startOutgoingCallerTune(outgoingCallerTune, {
        fallbackPreset: ringtoneService.getPreference(myUid).presetId,
      });
    }
  }, [incomingCall, activeCall, outgoingCallerTune, user?.id]);

  // Outgoing Ringing Timeout (45 seconds)
  useEffect(() => {
    const myUid = auth.currentUser?.uid || user?.id;
    if (
      activeCall &&
      activeCall.status === 'ringing' &&
      activeCall.callerId === myUid
    ) {
      if (outgoingTimeoutRef.current) clearTimeout(outgoingTimeoutRef.current);
      outgoingTimeoutRef.current = setTimeout(async () => {
        const current = activeCallRef.current;
        if (current && current.id === activeCall.id && current.status === 'ringing') {
          await callService.endCall(current.id, 'missed');
        }
      }, 45000);
    } else if (outgoingTimeoutRef.current) {
      clearTimeout(outgoingTimeoutRef.current);
      outgoingTimeoutRef.current = null;
    }

    return () => {
      if (outgoingTimeoutRef.current) {
        clearTimeout(outgoingTimeoutRef.current);
        outgoingTimeoutRef.current = null;
      }
    };
  }, [activeCall?.id, activeCall?.status, activeCall?.callerId, user?.id]);

  // Call duration timer while active
  useEffect(() => {
    if (!activeCall || activeCall.status !== 'active') {
      setCallDurationSec(0);
      return;
    }
    const baseMs = activeCall.startedAt ? new Date(activeCall.startedAt).getTime() : Date.now();
    const tick = () => {
      setCallDurationSec(Math.max(0, Math.floor((Date.now() - baseMs) / 1000)));
    };
    tick();
    const iv = setInterval(tick, 1000);
    return () => clearInterval(iv);
  }, [activeCall?.id, activeCall?.status, activeCall?.startedAt]);

  // Acquire local camera/mic safely with descriptive diagnostics & desktop fallbacks
  const acquireLocalMedia = useCallback(
    async (
      type: CallType,
      facing: 'user' | 'environment' = 'user'
    ): Promise<MediaStream | null> => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setIsMuted(true);
        setIsVideoOff(true);
        setMediaWarning('Camera/microphone API unavailable in this browser — connected in Listen mode.');
        return null;
      }

      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      };

      if (type === 'video') {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: audioConstraints,
            video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
          });
          setMediaWarning(null);
          void refreshMediaDevices();
          return stream;
        } catch (err: any) {
          if (err?.name !== 'NotAllowedError' && err?.name !== 'PermissionDeniedError') {
            try {
              const basicVideoStream = await navigator.mediaDevices.getUserMedia({
                audio: true,
                video: true,
              });
              setMediaWarning(null);
              void refreshMediaDevices();
              return basicVideoStream;
            } catch {}
          }
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({
              audio: audioConstraints,
              video: false,
            });
            setIsVideoOff(true);
            setMediaWarning('Camera unavailable or blocked — joined with Voice only.');
            void refreshMediaDevices();
            return audioOnly;
          } catch (audioErr: any) {
            err = audioErr;
          }
          setIsMuted(true);
          setIsVideoOff(true);
          if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
            setMediaWarning('Mic & camera permission blocked — allow access in browser site settings and tap Retry Mic.');
          } else if (err?.name === 'NotReadableError' || err?.name === 'TrackStartError') {
            setMediaWarning('Microphone/camera is in use by another app — connected in Listen mode.');
          } else {
            setMediaWarning('Microphone unavailable — connected in Listen mode.');
          }
          return null;
        }
      }

      try {
        const audioStream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: false,
        });
        setMediaWarning(null);
        void refreshMediaDevices();
        return audioStream;
      } catch (err: any) {
        try {
          const plainAudio = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          setMediaWarning(null);
          void refreshMediaDevices();
          return plainAudio;
        } catch (fallbackErr: any) {
          err = fallbackErr;
        }
        setIsMuted(true);
        setIsVideoOff(true);
        if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
          setMediaWarning('Microphone permission blocked — allow microphone access and tap Retry Mic.');
        } else if (err?.name === 'NotReadableError' || err?.name === 'TrackStartError') {
          setMediaWarning('Microphone is in use by another app — connected in Listen mode.');
        } else {
          setMediaWarning('Microphone unavailable — connected in Listen mode.');
        }
        return null;
      }
    },
    [refreshMediaDevices]
  );

  // Prepare transceivers for outgoing offers so audio & video m-lines always exist
  const prepareOfferTransceivers = useCallback((pc: RTCPeerConnection, stream: MediaStream | null) => {
    const audioTrack = stream?.getAudioTracks()[0] || null;
    const activeScreenTrack = screenStreamRef.current?.getVideoTracks()[0] || null;
    const camTrack = stream?.getVideoTracks()[0] || null;
    const videoTrack = activeScreenTrack || camTrack;

    if (audioTrack && stream) {
      pc.addTrack(audioTrack, stream);
    } else {
      pc.addTransceiver('audio', { direction: 'recvonly' });
    }

    if (videoTrack) {
      const videoStream = activeScreenTrack ? screenStreamRef.current! : stream!;
      pc.addTrack(videoTrack, videoStream);
    } else {
      pc.addTransceiver('video', { direction: 'recvonly' });
    }
  }, []);

  // Bind local audio/video tracks cleanly onto transceivers after setRemoteDescription(offer)
  const bindLocalTracksToTransceivers = useCallback(async (pc: RTCPeerConnection) => {
    const stream = localStreamRef.current;
    const audioTrack = stream?.getAudioTracks()[0] || null;
    const activeScreenTrack = screenStreamRef.current?.getVideoTracks()[0] || null;
    const camTrack = stream?.getVideoTracks()[0] || null;
    const videoTrack = activeScreenTrack || camTrack;

    const transceivers = pc.getTransceivers();

    const audioTransceiver = transceivers.find(
      (t) => t.sender.track?.kind === 'audio' || t.receiver.track?.kind === 'audio'
    );
    if (audioTransceiver) {
      if (audioTrack) {
        if (audioTransceiver.sender.track?.id !== audioTrack.id) {
          await audioTransceiver.sender.replaceTrack(audioTrack).catch(() => {});
        }
        if (audioTransceiver.direction === 'recvonly' || audioTransceiver.direction === 'inactive') {
          audioTransceiver.direction = 'sendrecv';
        }
      }
    } else if (audioTrack && stream) {
      pc.addTrack(audioTrack, stream);
    }

    const videoTransceiver = transceivers.find(
      (t) => t.sender.track?.kind === 'video' || t.receiver.track?.kind === 'video'
    );
    if (videoTransceiver) {
      if (videoTrack) {
        if (videoTransceiver.sender.track?.id !== videoTrack.id) {
          await videoTransceiver.sender.replaceTrack(videoTrack).catch(() => {});
        }
        if (videoTransceiver.direction === 'recvonly' || videoTransceiver.direction === 'inactive') {
          videoTransceiver.direction = 'sendrecv';
        }
      }
    } else if (videoTrack) {
      const videoStream = activeScreenTrack
        ? screenStreamRef.current!
        : stream || new MediaStream([videoTrack]);
      pc.addTrack(videoTrack, videoStream);
    }
  }, []);

  const flushPendingIce = useCallback(async (pcKey: string, pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current[pcKey] || [];
    if (queued.length === 0) return;
    pendingIceRef.current[pcKey] = [];
    await Promise.all(
      queued.map((c) => pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {}))
    );
  }, []);

  const sendNegotiatedOffer = useCallback(
    async (
      pcKey: string,
      pc: RTCPeerConnection,
      current: CallSession,
      myUid: string,
      options?: RTCOfferOptions
    ) => {
      await enqueueSignaling(pcKey, async () => {
        if (pc.signalingState === 'closed') return;
        const offer = await pc.createOffer(options);
        await pc.setLocalDescription(offer);
        const payload = {
          type: offer.type,
          sdp: offer.sdp || '',
          senderId: myUid,
        };
        if (current.isGroup) {
          await callService.setPeerOffer(current.id, pcKey, payload);
        } else {
          await callService.setOffer(current.id, payload);
        }
      });
    },
    [enqueueSignaling]
  );

  // Attach ICE, track aggregation, and connection state handlers
  const attachPeerHandlers = useCallback(
    (
      pcKey: string,
      remoteUid: string,
      pc: RTCPeerConnection,
      onIce: (cand: RTCIceCandidateInit) => void
    ) => {
      peerRemoteUidRef.current[pcKey] = remoteUid;
      peerStatesRef.current[pcKey] = 'connecting';
      recomputeCallConnectionState();

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          onIce(e.candidate.toJSON());
        }
      };

      const inboundStream =
        remoteStreamMapRef.current[remoteUid] || new MediaStream();
      remoteStreamMapRef.current[remoteUid] = inboundStream;

      const emitRemoteStream = () => {
        const liveTracks = inboundStream
          .getTracks()
          .filter((t) => t.readyState !== 'ended');
        setRemoteStreams((prev) => ({
          ...prev,
          [remoteUid]: new MediaStream(liveTracks),
        }));
      };

      pc.ontrack = (e) => {
        const track = e.track;
        if (!track) return;

        inboundStream
          .getTracks()
          .filter((t) => t.kind === track.kind && t.readyState === 'ended')
          .forEach((dead) => inboundStream.removeTrack(dead));

        if (!inboundStream.getTracks().some((t) => t.id === track.id)) {
          inboundStream.addTrack(track);
        }

        track.onunmute = emitRemoteStream;
        track.onmute = emitRemoteStream;
        track.onended = emitRemoteStream;
        emitRemoteStream();
      };

      const handleStateChange = () => {
        const mapped = mapPeerStateToCallState(pc);
        peerStatesRef.current[pcKey] = mapped;
        recomputeCallConnectionState();

        if (mapped === 'failed' && !iceRestartAttemptedRef.current[pcKey]) {
          const current = activeCallRef.current;
          const myUid = auth.currentUser?.uid || user?.id;
          if (current && myUid && current.status === 'active') {
            iceRestartAttemptedRef.current[pcKey] = true;
            try {
              pc.restartIce();
              const isPolite = current.isGroup
                ? myUid < remoteUid
                : current.callerId === myUid;
              if (isPolite) {
                sendNegotiatedOffer(pcKey, pc, current, myUid, { iceRestart: true }).catch(
                  () => {}
                );
              }
            } catch {}
          }
        }
      };

      pc.oniceconnectionstatechange = handleStateChange;
      pc.onconnectionstatechange = handleStateChange;

      pcMapRef.current[pcKey] = pc;
    },
    [recomputeCallConnectionState, sendNegotiatedOffer, user?.id]
  );

  // Sync live call document updates (1:1 bidirectional renegotiation, group mesh, reactions, captions, end)
  const attachCallDocWatcher = useCallback(
    (callId: string, myUserId: string, isGroupCall: boolean, isCaller: boolean) => {
      if (unsubCallRef.current) unsubCallRef.current();

      const unsub = callService.subscribeCall(callId, async (updated) => {
        if (!updated) {
          cleanupCallResources();
          setActiveCall(null);
          return;
        }

        setActiveCall(updated);

        if (prevStatusRef.current === 'ringing' && updated.status === 'active') {
          playCallConnectedChime();
        }
        prevStatusRef.current = updated.status;

        if (
          updated.status === 'ended' ||
          updated.status === 'declined' ||
          updated.status === 'missed'
        ) {
          playCallEndedChime();
          const label =
            updated.status === 'declined'
              ? 'Call declined'
              : updated.status === 'missed'
              ? 'No answer'
              : 'Call ended';
          showSuccess(label);
          setTimeout(() => {
            cleanupCallResources();
            setActiveCall(null);
          }, 500);
          return;
        }

        // 1:1 Bidirectional Signaling
        if (!isGroupCall) {
          const pc = pcMapRef.current['direct'];
          if (pc && pc.signalingState !== 'closed') {
            const ans = updated.answer;
            const answerIsFromRemote = ans?.senderId
              ? ans.senderId !== myUserId
              : isCaller;

            if (
              ans?.sdp &&
              answerIsFromRemote &&
              ans.sdp !== lastAppliedAnswerSdpRef.current['direct']
            ) {
              enqueueSignaling('direct', async () => {
                if (
                  pc.signalingState === 'have-local-offer' &&
                  ans.sdp !== lastAppliedAnswerSdpRef.current['direct']
                ) {
                  lastAppliedAnswerSdpRef.current['direct'] = ans.sdp;
                  await pc.setRemoteDescription(new RTCSessionDescription(ans as any));
                  remoteDescSetRef.current['direct'] = true;
                  await flushPendingIce('direct', pc);
                }
              });
            }

            const off = updated.offer;
            const offerIsFromRemote = off?.senderId
              ? off.senderId !== myUserId
              : !isCaller;

            if (
              off?.sdp &&
              offerIsFromRemote &&
              off.sdp !== lastAppliedOfferSdpRef.current['direct']
            ) {
              enqueueSignaling('direct', async () => {
                if (
                  pc.signalingState === 'closed' ||
                  off.sdp === lastAppliedOfferSdpRef.current['direct']
                ) {
                  return;
                }
                const isPolite = !isCaller;
                if (pc.signalingState !== 'stable') {
                  if (!isPolite) return;
                  await pc.setLocalDescription({ type: 'rollback' } as any).catch(() => {});
                }
                lastAppliedOfferSdpRef.current['direct'] = off.sdp;
                await pc.setRemoteDescription(new RTCSessionDescription(off as any));
                remoteDescSetRef.current['direct'] = true;
                await bindLocalTracksToTransceivers(pc);
                await flushPendingIce('direct', pc);
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                await callService.setAnswer(callId, {
                  type: answer.type,
                  sdp: answer.sdp || '',
                  senderId: myUserId,
                });
              });
            }
          }
        }

        // Group Mesh Peer Discovery & Cleanup for active participants
        if (isGroupCall) {
          const activeSet = new Set(updated.activeParticipantIds || []);

          Object.keys(pcMapRef.current).forEach((pcKey) => {
            const remoteUid = peerRemoteUidRef.current[pcKey];
            if (remoteUid && !activeSet.has(remoteUid)) {
              cleanupPeerConnection(pcKey);
            }
          });

          if (activeSet.size > 1) {
            for (const otherUid of activeSet) {
              if (otherUid === myUserId) continue;
              const pairId = getPeerPairId(myUserId, otherUid);
              if (handledPeerPairsRef.current.has(pairId)) continue;
              handledPeerPairsRef.current.add(pairId);

              const amOfferer = myUserId < otherUid;
              const pc = new RTCPeerConnection(getIceConfig());

              attachPeerHandlers(pairId, otherUid, pc, (cand) => {
                callService.addPeerCandidate(callId, pairId, myUserId, cand).catch(() => {});
              });

              const unsubPeerIce = callService.subscribePeerCandidates(
                callId,
                pairId,
                myUserId,
                async (cand) => {
                  if (remoteDescSetRef.current[pairId]) {
                    await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
                  } else {
                    pendingIceRef.current[pairId] = [
                      ...(pendingIceRef.current[pairId] || []),
                      cand,
                    ];
                  }
                }
              );

              const unsubPeerDoc = callService.subscribePeerDoc(callId, pairId, (data) => {
                const ans = data.answer;
                const answerFromRemote = ans?.senderId
                  ? ans.senderId !== myUserId
                  : amOfferer;

                if (
                  ans?.sdp &&
                  answerFromRemote &&
                  ans.sdp !== lastAppliedAnswerSdpRef.current[pairId]
                ) {
                  enqueueSignaling(pairId, async () => {
                    if (
                      pc.signalingState === 'have-local-offer' &&
                      ans.sdp !== lastAppliedAnswerSdpRef.current[pairId]
                    ) {
                      lastAppliedAnswerSdpRef.current[pairId] = ans.sdp;
                      await pc.setRemoteDescription(new RTCSessionDescription(ans));
                      remoteDescSetRef.current[pairId] = true;
                      await flushPendingIce(pairId, pc);
                    }
                  });
                }

                const off = data.offer;
                const offerFromRemote = off?.senderId
                  ? off.senderId !== myUserId
                  : !amOfferer;

                if (
                  off?.sdp &&
                  offerFromRemote &&
                  off.sdp !== lastAppliedOfferSdpRef.current[pairId]
                ) {
                  enqueueSignaling(pairId, async () => {
                    if (
                      pc.signalingState === 'closed' ||
                      off.sdp === lastAppliedOfferSdpRef.current[pairId]
                    ) {
                      return;
                    }
                    const isPolite = !amOfferer;
                    if (pc.signalingState !== 'stable') {
                      if (!isPolite) return;
                      await pc.setLocalDescription({ type: 'rollback' } as any).catch(() => {});
                    }
                    lastAppliedOfferSdpRef.current[pairId] = off.sdp;
                    await pc.setRemoteDescription(new RTCSessionDescription(off));
                    remoteDescSetRef.current[pairId] = true;
                    await bindLocalTracksToTransceivers(pc);
                    await flushPendingIce(pairId, pc);
                    const ansLocal = await pc.createAnswer();
                    await pc.setLocalDescription(ansLocal);
                    await callService.setPeerAnswer(callId, pairId, {
                      type: ansLocal.type,
                      sdp: ansLocal.sdp || '',
                      senderId: myUserId,
                    });
                  });
                }
              });

              unsubByPcKeyRef.current[pairId] = [unsubPeerIce, unsubPeerDoc];

              if (amOfferer) {
                enqueueSignaling(pairId, async () => {
                  if (pc.signalingState === 'closed') return;
                  prepareOfferTransceivers(pc, localStreamRef.current);
                  const offer = await pc.createOffer();
                  await pc.setLocalDescription(offer);
                  await callService.setPeerOffer(callId, pairId, {
                    type: offer.type,
                    sdp: offer.sdp || '',
                    senderId: myUserId,
                  });
                });
              }
            }
          }
        }

        // Live Reaction Burst Sync
        if (updated.latestReaction && updated.latestReaction.id !== lastSeenReactionIdRef.current) {
          lastSeenReactionIdRef.current = updated.latestReaction.id;
          const reactionItem: FloatingCallReaction = {
            ...updated.latestReaction,
            xPercent: 18 + Math.floor(Math.random() * 64),
          };
          setFloatingReactions((prev) => [...prev.slice(-12), reactionItem]);
          if (soundEffectsEnabled) {
            playSoundboardChime(reactionItem.emoji);
          }
          setTimeout(() => {
            setFloatingReactions((prev) => prev.filter((r) => r.id !== reactionItem.id));
          }, 2600);
        }

        // Live Translated Captions Sync
        if (updated.latestCaption && updated.latestCaption.id !== lastSeenCaptionIdRef.current) {
          lastSeenCaptionIdRef.current = updated.latestCaption.id;
          setActiveCaption(updated.latestCaption);
        }
      });

      unsubCallRef.current = unsub;
    },
    [
      attachPeerHandlers,
      bindLocalTracksToTransceivers,
      cleanupCallResources,
      cleanupPeerConnection,
      enqueueSignaling,
      flushPendingIce,
      prepareOfferTransceivers,
      showSuccess,
      soundEffectsEnabled,
    ]
  );

  // ============================================================
  // Start Outgoing 1:1 or Group Call (Strictly 1 active call at a time)
  // ============================================================
  const startCall = useCallback(
    async (input: StartCallInput) => {
      if (!user) return;
      unlockCallAudioContext();
      if (activeCallRef.current) {
        showError('You already have an active call. End it or invite people to join it.');
        return;
      }

      // Acquire media and verify auth in parallel to cut call setup latency
      const authTask = auth.currentUser?.uid
        ? Promise.resolve(auth.currentUser)
        : waitForAuthReady();

      cleanupCallResources();
      setFacingMode('user');
      setIsVideoOff(input.type === 'audio');
      setCallConnectionState('connecting');

      const [fbUser, stream] = await Promise.all([
        authTask,
        acquireLocalMedia(input.type, 'user'),
      ]);

      if (!fbUser?.uid) {
        if (stream) stream.getTracks().forEach((t) => t.stop());
        setCallConnectionState('idle');
        showError('Your sign-in session is refreshing. Please sign in again to place calls.');
        return;
      }

      const callerUid = fbUser.uid;
      const filteredCalleeIds = Array.from(
        new Set(input.calleeIds.filter((id) => Boolean(id) && id !== callerUid))
      );
      if (filteredCalleeIds.length === 0) {
        if (stream) stream.getTracks().forEach((t) => t.stop());
        setCallConnectionState('idle');
        showError('No other family members available to call right now.');
        return;
      }

      if (stream) {
        localStreamRef.current = stream;
        setLocalStream(stream);
      }

      try {
        const myRealAvatar = resolveUploadedPhotoUrl(user.avatar || user.profileImage);
        const callerInfo: CallParticipantInfo = {
          id: callerUid,
          name: user.name || user.fullName || fbUser.displayName || 'You',
          avatar: myRealAvatar,
          muted: !stream || stream.getAudioTracks().length === 0,
          videoOff: input.type === 'audio' || !stream || stream.getVideoTracks().length === 0,
          joinedAt: new Date().toISOString(),
        };

        const cleanedDetails: Record<string, CallParticipantInfo> = {};
        Object.entries(input.participantDetails || {}).forEach(([pid, info]) => {
          cleanedDetails[pid] = {
            ...info,
            avatar: resolveUploadedPhotoUrl(info?.avatar),
          };
        });
        cleanedDetails[callerUid] = callerInfo;

        const effectiveFamilyId = input.familyId || 'direct';

        // Prepare direct personal chat parent doc concurrently while creating WebRTC offer
        const ensureDirectParentPromise =
          effectiveFamilyId === 'direct' && !input.isGroup && input.chatId && filteredCalleeIds[0]
            ? import('../services/personalChatService').then(({ personalChatService }) => {
                const targetUid = filteredCalleeIds[0];
                const targetDetails = cleanedDetails[targetUid];
                return personalChatService.ensureParentChatDocReady(
                  {
                    id: input.chatId,
                    familyId: 'direct',
                    isDirectExternal: true,
                    participantIds: [callerUid, targetUid].sort(),
                    participantDetails: {
                      [callerUid]: {
                        id: callerUid,
                        name: callerInfo.name,
                        avatar: callerInfo.avatar,
                      },
                      [targetUid]: {
                        id: targetUid,
                        name: targetDetails?.name || input.chatName || 'FamilyHub User',
                        avatar: targetDetails?.avatar || '',
                      },
                    },
                    unreadCounts: { [callerUid]: 0, [targetUid]: 0 },
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                  },
                  { ...user, id: callerUid }
                );
              })
            : Promise.resolve();

        let directPc: RTCPeerConnection | null = null;
        let offerPayload: { type: string; sdp: string; senderId: string } | undefined;
        const bufferedLocalIce: RTCIceCandidateInit[] = [];
        let createdCallId: string | null = null;

        if (!input.isGroup) {
          const targetId = filteredCalleeIds[0];
          directPc = new RTCPeerConnection(getIceConfig());
          prepareOfferTransceivers(directPc, stream);

          attachPeerHandlers('direct', targetId, directPc, (cand) => {
            if (createdCallId) {
              callService.addCandidate(createdCallId, callerUid, cand).catch(() => {});
            } else {
              bufferedLocalIce.push(cand);
            }
          });

          const offer = await directPc.createOffer();
          await directPc.setLocalDescription(offer);
          offerPayload = {
            type: offer.type,
            sdp: offer.sdp || '',
            senderId: callerUid,
          };
        }

        await ensureDirectParentPromise;

        const session = await callService.createCall({
          familyId: effectiveFamilyId,
          chatId: input.chatId,
          chatName: input.chatName,
          isGroup: input.isGroup,
          type: input.type,
          caller: {
            id: callerUid,
            name: callerInfo.name,
            avatar: callerInfo.avatar,
          },
          calleeIds: filteredCalleeIds,
          participantDetails: cleanedDetails,
          offer: offerPayload,
        });

        createdCallId = session.id;
        prevStatusRef.current = session.status;
        activeCallRef.current = session;
        setActiveCall(session);

        if (!input.isGroup && directPc) {
          if (bufferedLocalIce.length > 0) {
            const toFlush = bufferedLocalIce.splice(0, bufferedLocalIce.length);
            void Promise.all(
              toFlush.map((cand) =>
                callService.addCandidate(session.id, callerUid, cand).catch(() => {})
              )
            );
          }

          const unsubCand = callService.subscribeCandidates(session.id, callerUid, async (cand) => {
            if (remoteDescSetRef.current['direct']) {
              await directPc!.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
            } else {
              pendingIceRef.current['direct'] = [...(pendingIceRef.current['direct'] || []), cand];
            }
          });
          unsubSubListenersRef.current.push(unsubCand);
        }

        attachCallDocWatcher(session.id, callerUid, input.isGroup, true);
      } catch (err: any) {
        console.error('Failed to start call:', err);
        cleanupCallResources();
        showError(err?.message || 'Unable to start call right now.');
      }
    },
    [
      acquireLocalMedia,
      attachCallDocWatcher,
      attachPeerHandlers,
      cleanupCallResources,
      prepareOfferTransceivers,
      showError,
      user,
    ]
  );

  // ============================================================
  // Accept Incoming Call (Enforces single active call at a time)
  // ============================================================
  const acceptIncomingCall = useCallback(
    async (call: CallSession, options?: { audioOnly?: boolean }) => {
      if (!user) return;
      unlockCallAudioContext();
      ringtoneService.stopActivePlayback();
      const fbUser = await waitForAuthReady();
      const myUid = fbUser?.uid || user.id;
      if (!myUid) return;

      // Enforce 1 active call per user: cleanly close previous call before joining another
      const previousActive = activeCallRef.current;
      if (previousActive && previousActive.id !== call.id) {
        if (previousActive.isGroup && previousActive.activeParticipantIds.length > 2) {
          await callService.leaveGroupCall(previousActive.id, myUid);
        } else {
          await callService.endCall(previousActive.id, 'ended');
        }
      }

      const effectiveType: CallType = options?.audioOnly ? 'audio' : call.type;

      cleanupCallResources();
      setIncomingCall(null);
      setWaitingIncomingCall(null);
      void dismissIncomingCallNotification(call.id);
      setFacingMode('user');
      setIsVideoOff(effectiveType === 'audio');
      setCallConnectionState('connecting');

      const stream = await acquireLocalMedia(effectiveType, 'user');
      if (stream) {
        localStreamRef.current = stream;
        setLocalStream(stream);
      }

      const myInfo: CallParticipantInfo = {
        id: myUid,
        name: user.name || user.fullName || 'Member',
        avatar: resolveUploadedPhotoUrl(user.avatar || user.profileImage),
        muted: !stream || stream.getAudioTracks().length === 0,
        videoOff: effectiveType === 'audio' || !stream || stream.getVideoTracks().length === 0,
      };

      try {
        if (!call.isGroup) {
          const pc = new RTCPeerConnection(getIceConfig());

          attachPeerHandlers('direct', call.callerId, pc, (cand) => {
            callService.addCandidate(call.id, myUid, cand).catch(() => {});
          });

          const unsubCand = callService.subscribeCandidates(call.id, myUid, async (cand) => {
            if (remoteDescSetRef.current['direct']) {
              await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
            } else {
              pendingIceRef.current['direct'] = [...(pendingIceRef.current['direct'] || []), cand];
            }
          });
          unsubSubListenersRef.current.push(unsubCand);

          if (call.offer?.sdp) {
            await enqueueSignaling('direct', async () => {
              lastAppliedOfferSdpRef.current['direct'] = call.offer!.sdp;
              await pc.setRemoteDescription(new RTCSessionDescription(call.offer as any));
              remoteDescSetRef.current['direct'] = true;
              await bindLocalTracksToTransceivers(pc);
              await flushPendingIce('direct', pc);
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              await callService.answerCall(call.id, myUid, myInfo, {
                type: answer.type,
                sdp: answer.sdp || '',
                senderId: myUid,
              });
            });
          } else {
            await callService.answerCall(call.id, myUid, myInfo);
          }
        } else {
          await callService.answerCall(call.id, myUid, myInfo);
        }

        prevStatusRef.current = 'active';
        playCallConnectedChime();
        setActiveCall({
          ...call,
          status: 'active',
          activeParticipantIds: Array.from(new Set([...(call.activeParticipantIds || []), myUid])),
          participantDetails: {
            ...(call.participantDetails || {}),
            [myUid]: myInfo,
          },
        });
        attachCallDocWatcher(call.id, myUid, call.isGroup, false);
      } catch (err: any) {
        console.error('Accept call failed:', err);
        cleanupCallResources();
        showError(err?.message || 'Could not join call.');
      }
    },
    [
      acquireLocalMedia,
      attachCallDocWatcher,
      attachPeerHandlers,
      bindLocalTracksToTransceivers,
      cleanupCallResources,
      enqueueSignaling,
      flushPendingIce,
      showError,
      user,
    ]
  );

  // ============================================================
  // Decline / Switch / Hang Up
  // ============================================================
  const declineIncomingCall = useCallback(async (call: CallSession) => {
    declinedCallIdsRef.current.add(call.id);
    setIncomingCall(null);
    void dismissIncomingCallNotification(call.id);
    playCallEndedChime();
    if (!call.isGroup) {
      await callService.endCall(call.id, 'declined');
    }
  }, []);

  const declineWaitingCall = useCallback(async () => {
    const waiting = waitingCallRef.current;
    if (!waiting) return;
    declinedCallIdsRef.current.add(waiting.id);
    setWaitingIncomingCall(null);
    void dismissIncomingCallNotification(waiting.id);
    if (!waiting.isGroup) {
      await callService.endCall(waiting.id, 'declined');
    }
  }, []);

  const switchToWaitingCall = useCallback(async () => {
    const waiting = waitingCallRef.current;
    if (!waiting) return;
    setWaitingIncomingCall(null);
    await acceptIncomingCall(waiting);
  }, [acceptIncomingCall]);

  // Listen for Service Worker notification clicks (Answer / Decline from mobile notification shade)
  useEffect(() => {
    const unsubActions = subscribeCallNotificationActions(async (callId, action) => {
      const target =
        (incomingCallRef.current?.id === callId && incomingCallRef.current) ||
        (waitingCallRef.current?.id === callId && waitingCallRef.current) ||
        (await callService.getCallById(callId));

      if (!target) return;
      if (action === 'decline') {
        await declineIncomingCall(target);
      } else if (action === 'accept') {
        await acceptIncomingCall(target);
      }
    });

    // Also handle deep-link launch (?incomingCall=callId&callAction=accept|decline)
    if (typeof window !== 'undefined' && authReady && (auth.currentUser?.uid || user?.id)) {
      const params = new URLSearchParams(window.location.search);
      const deepCallId = params.get('incomingCall');
      const deepAction = params.get('callAction');
      if (deepCallId) {
        const cleanUrl = window.location.pathname + window.location.hash;
        window.history.replaceState({}, '', cleanUrl);
        void (async () => {
          const callDoc = await callService.getCallById(deepCallId);
          if (!callDoc || callDoc.status === 'ended' || callDoc.status === 'declined' || callDoc.status === 'missed') {
            return;
          }
          if (deepAction === 'decline') {
            await declineIncomingCall(callDoc);
          } else if (deepAction === 'accept') {
            await acceptIncomingCall(callDoc);
          } else {
            routeIncomingCallCandidate(callDoc);
          }
        })();
      }
    }

    return () => unsubActions();
  }, [acceptIncomingCall, authReady, declineIncomingCall, routeIncomingCallCandidate, user?.id]);

  // ============================================================
  // Invite / Add Participant to Existing Call
  // ============================================================
  const inviteParticipantToCall = useCallback(
    async (target: { id: string; name: string; avatar?: string }) => {
      const current = activeCallRef.current;
      const myUid = auth.currentUser?.uid || user?.id;
      if (!current || !myUid || !user) return;

      if (target.id === myUid) return;
      if ((current.activeParticipantIds || []).includes(target.id)) {
        showSuccess(`${target.name} is already in this call`);
        return;
      }

      const myName = user.name || user.fullName || 'Family Member';
      const cleanedTargetAvatar = resolveUploadedPhotoUrl(target.avatar);

      // Case A: Already an eligible family room call or callee is already listed on this group call
      const isFamilyGeneralRoom =
        current.isGroup &&
        current.familyId !== 'direct' &&
        current.chatId === `${current.familyId}_general`;
      const isAlreadyCallee = (current.calleeIds || []).includes(target.id);

      if (current.isGroup && (isFamilyGeneralRoom || isAlreadyCallee)) {
        try {
          await callService.inviteUserToCall({
            call: current,
            inviterUid: myUid,
            inviterName: myName,
            target: { ...target, avatar: cleanedTargetAvatar },
          });
          showSuccess(`Invited ${target.name} to join the call`);
        } catch (err: any) {
          showError(err?.message || `Could not invite ${target.name}.`);
        }
        return;
      }

      // Case B: 1:1 call or private group call needing an expanded group session
      try {
        const { personalChatService } = await import('../services/personalChatService');
        const existingUids = Array.from(
          new Set([
            current.callerId,
            ...(current.calleeIds || []),
            ...(current.activeParticipantIds || []),
          ])
        ).filter((id) => Boolean(id) && id !== myUid);

        const allCalleeUids = Array.from(new Set([...existingUids, target.id])).slice(0, 7);

        const selectedMembers = allCalleeUids.map((uid) => {
          if (uid === target.id) {
            return {
              id: target.id,
              name: target.name,
              avatar: cleanedTargetAvatar,
            };
          }
          const existing = current.participantDetails?.[uid];
          return {
            id: uid,
            name: existing?.name || 'Family Member',
            avatar: resolveUploadedPhotoUrl(existing?.avatar),
          };
        });

        const groupChat = await personalChatService.createPersonalGroup({
          familyId: current.familyId || 'direct',
          groupName:
            selectedMembers.map((m) => m.name.split(' ')[0]).slice(0, 3).join(', ') ||
            'Group Call',
          currentUser: user,
          selectedMembers,
        });

        const nextDetails: Record<string, CallParticipantInfo> = {
          ...(current.participantDetails || {}),
          [myUid]: {
            id: myUid,
            name: myName,
            avatar: resolveUploadedPhotoUrl(user.avatar || user.profileImage),
          },
          [target.id]: {
            id: target.id,
            name: target.name,
            avatar: cleanedTargetAvatar,
          },
        };

        // Transition cleanly to a single active Group Call with all participants
        await callService.endCall(current.id, 'ended');
        cleanupCallResources();
        activeCallRef.current = null;
        setActiveCall(null);

        await startCall({
          familyId: current.familyId || 'direct',
          chatId: groupChat.id,
          chatName: groupChat.groupName || 'Group Call',
          isGroup: true,
          type: current.type,
          calleeIds: allCalleeUids,
          participantDetails: nextDetails,
        });

        showSuccess(`Started group call with ${target.name}`);
      } catch (err: any) {
        showError(err?.message || `Could not add ${target.name} to the call.`);
      }
    },
    [cleanupCallResources, showError, showSuccess, startCall, user]
  );

  const hangUp = useCallback(async () => {
    const current = activeCallRef.current;
    const myUid = auth.currentUser?.uid || user?.id;
    playCallEndedChime();
    if (current && myUid) {
      if (current.isGroup && current.activeParticipantIds.length > 2) {
        await callService.leaveGroupCall(current.id, myUid);
      } else {
        const endStatus =
          current.status === 'ringing' && current.callerId === myUid ? 'missed' : 'ended';
        await callService.endCall(current.id, endStatus);
      }
    }
    cleanupCallResources();
    setActiveCall(null);
  }, [cleanupCallResources, user?.id]);

  // ============================================================
  // Live Media Controls (Mute, Speaker, Video, Flip Camera, Screen Share)
  // ============================================================
  const toggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !next;
      });
    }
    const myUid = auth.currentUser?.uid || user?.id;
    if (activeCallRef.current && myUid) {
      callService.updateParticipantMedia(activeCallRef.current.id, myUid, { muted: next });
    }
  };

  const toggleSpeakerMute = () => {
    setIsSpeakerMuted((prev) => !prev);
  };

  const setAudioOutputDevice = (deviceId: string) => {
    setSelectedAudioOutputId(deviceId);
  };

  const replaceOrAddTrackOnPeers = useCallback(
    async (kind: 'audio' | 'video', newTrack: MediaStreamTrack | null, ownerStream?: MediaStream | null) => {
      const current = activeCallRef.current;
      const myUid = auth.currentUser?.uid || user?.id;
      const entries = Object.entries(pcMapRef.current);

      for (const [pcKey, pc] of entries) {
        if (pc.signalingState === 'closed') continue;
        const transceiver = pc
          .getTransceivers()
          .find((t) => t.sender.track?.kind === kind || t.receiver.track?.kind === kind);

        if (transceiver) {
          await transceiver.sender.replaceTrack(newTrack).catch(() => {});
          if (newTrack && (transceiver.direction === 'recvonly' || transceiver.direction === 'inactive')) {
            transceiver.direction = 'sendrecv';
            if (current && myUid) {
              await sendNegotiatedOffer(pcKey, pc, current, myUid).catch(() => {});
            }
          }
        } else if (newTrack) {
          const streamToUse =
            ownerStream || localStreamRef.current || screenStreamRef.current || new MediaStream([newTrack]);
          pc.addTrack(newTrack, streamToUse);
          if (current && myUid) {
            await sendNegotiatedOffer(pcKey, pc, current, myUid).catch(() => {});
          }
        }
      }
    },
    [sendNegotiatedOffer, user?.id]
  );

  const toggleVideo = async () => {
    const nextOff = !isVideoOff;
    const myUid = auth.currentUser?.uid || user?.id;

    if (localStreamRef.current) {
      const videoTracks = localStreamRef.current.getVideoTracks();
      if (videoTracks.length > 0) {
        videoTracks.forEach((t) => {
          t.enabled = !nextOff;
        });
        setIsVideoOff(nextOff);
      } else if (!nextOff && navigator.mediaDevices?.getUserMedia) {
        try {
          let camStream: MediaStream;
          try {
            camStream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
            });
          } catch {
            camStream = await navigator.mediaDevices.getUserMedia({ video: true });
          }
          const camTrack = camStream.getVideoTracks()[0];
          if (camTrack) {
            camTrack.enabled = true;
            localStreamRef.current.addTrack(camTrack);
            const updatedStream = new MediaStream(localStreamRef.current.getTracks());
            localStreamRef.current = updatedStream;
            setLocalStream(updatedStream);
            void refreshMediaDevices();
            if (!screenStreamRef.current) {
              await replaceOrAddTrackOnPeers('video', camTrack, updatedStream);
            }
            setIsVideoOff(false);
          }
        } catch {
          showError('Camera permission unavailable.');
          return;
        }
      } else {
        setIsVideoOff(nextOff);
      }
    } else if (!nextOff && navigator.mediaDevices?.getUserMedia) {
      try {
        let camStream: MediaStream;
        try {
          camStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
          });
        } catch {
          camStream = await navigator.mediaDevices.getUserMedia({ video: true });
        }
        localStreamRef.current = camStream;
        setLocalStream(camStream);
        void refreshMediaDevices();
        const camTrack = camStream.getVideoTracks()[0];
        if (camTrack && !screenStreamRef.current) {
          await replaceOrAddTrackOnPeers('video', camTrack, camStream);
        }
        setIsVideoOff(false);
      } catch {
        showError('Camera permission unavailable.');
        return;
      }
    } else {
      setIsVideoOff(nextOff);
    }

    if (activeCallRef.current && myUid) {
      callService.updateParticipantMedia(activeCallRef.current.id, myUid, { videoOff: nextOff });
    }
  };

  // Fixed front/back camera switcher: stops current camera BEFORE acquiring next camera & cycles deviceId on desktop/multi-lens phones
  const flipCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      showError('Camera switching is not supported in this browser.');
      return;
    }

    const myUid = auth.currentUser?.uid || user?.id;
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    const currentVideoTrack = localStreamRef.current?.getVideoTracks()[0];
    const currentDeviceId = currentVideoTrack?.getSettings()?.deviceId;

    // 1. Enumerate available video devices before stopping
    let videoInputs: MediaDeviceInfo[] = [];
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      videoInputs = devices.filter((d) => d.kind === 'videoinput' && Boolean(d.deviceId));
      setHasMultipleCameras(videoInputs.length > 1);
    } catch {}

    // 2. Stop active camera track BEFORE requesting the other camera (mandatory on iOS/Android)
    const hadActiveCam = Boolean(localStreamRef.current?.getVideoTracks().length);
    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach((old) => {
        try {
          old.stop();
        } catch {}
        localStreamRef.current!.removeTrack(old);
      });
    }
    if (hadActiveCam) {
      await new Promise((r) => setTimeout(r, 40));
    }

    let newCam: MediaStream | null = null;
    try {
      // Attempt exact facingMode first (standard on mobile dual-camera devices)
      try {
        newCam = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { exact: nextFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        });
      } catch {
        newCam = null;
      }

      // If exact facingMode returned the same camera or failed, cycle explicit deviceId when 2+ cameras exist
      const acquiredDeviceId = newCam?.getVideoTracks()[0]?.getSettings()?.deviceId;
      if (
        (!newCam || (currentDeviceId && acquiredDeviceId === currentDeviceId)) &&
        videoInputs.length > 1
      ) {
        if (newCam) {
          newCam.getTracks().forEach((t) => t.stop());
          newCam = null;
        }
        const currentIdx = videoInputs.findIndex((d) => d.deviceId === currentDeviceId);
        const nextDevice = videoInputs[(currentIdx + 1) % videoInputs.length];
        if (nextDevice?.deviceId) {
          try {
            newCam = await navigator.mediaDevices.getUserMedia({
              video: {
                deviceId: { exact: nextDevice.deviceId },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
            });
          } catch {
            newCam = await navigator.mediaDevices.getUserMedia({
              video: { deviceId: { exact: nextDevice.deviceId } },
            });
          }
        }
      }

      // Non-exact facingMode fallback
      if (!newCam) {
        try {
          newCam = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: nextFacing },
          });
        } catch {
          newCam = await navigator.mediaDevices.getUserMedia({ video: true });
        }
      }

      const newTrack = newCam.getVideoTracks()[0];
      if (!newTrack) throw new Error('No video track acquired');
      newTrack.enabled = true;

      if (localStreamRef.current) {
        localStreamRef.current.addTrack(newTrack);
        const updatedStream = new MediaStream(localStreamRef.current.getTracks());
        localStreamRef.current = updatedStream;
        setLocalStream(updatedStream);
      } else {
        localStreamRef.current = newCam;
        setLocalStream(newCam);
      }

      if (!screenStreamRef.current) {
        await replaceOrAddTrackOnPeers('video', newTrack, localStreamRef.current);
      }

      const reportedFacing = newTrack.getSettings?.()?.facingMode;
      const resolvedFacing: 'user' | 'environment' =
        reportedFacing === 'environment' || reportedFacing === 'user'
          ? reportedFacing
          : nextFacing;

      setFacingMode(resolvedFacing);
      setIsVideoOff(false);
      if (activeCallRef.current && myUid) {
        callService.updateParticipantMedia(activeCallRef.current.id, myUid, { videoOff: false });
      }
    } catch {
      // Restore previous camera safely if switching failed
      try {
        const fallbackCam = await navigator.mediaDevices.getUserMedia({ video: true });
        const fallbackTrack = fallbackCam.getVideoTracks()[0];
        if (fallbackTrack) {
          if (localStreamRef.current) {
            localStreamRef.current.addTrack(fallbackTrack);
            const restored = new MediaStream(localStreamRef.current.getTracks());
            localStreamRef.current = restored;
            setLocalStream(restored);
          } else {
            localStreamRef.current = fallbackCam;
            setLocalStream(fallbackCam);
          }
          if (!screenStreamRef.current) {
            await replaceOrAddTrackOnPeers('video', fallbackTrack, localStreamRef.current);
          }
        }
      } catch {}
      showError('Could not switch camera — only one active camera available or permission denied.');
    }
  };

  const stopScreenShareInternal = useCallback(async () => {
    const myUid = auth.currentUser?.uid || user?.id;
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    setScreenStream(null);
    setIsScreenSharing(false);

    const camTrack = !isVideoOffRef.current
      ? localStreamRef.current?.getVideoTracks()[0] || null
      : null;
    await replaceOrAddTrackOnPeers('video', camTrack, localStreamRef.current);

    if (activeCallRef.current && myUid) {
      callService.updateParticipantMedia(activeCallRef.current.id, myUid, {
        screenSharing: false,
      });
    }
  }, [replaceOrAddTrackOnPeers, user?.id]);

  const toggleScreenShare = async () => {
    const myUid = auth.currentUser?.uid || user?.id;
    if (isScreenSharing) {
      await stopScreenShareInternal();
      return;
    }

    if (!navigator.mediaDevices || !('getDisplayMedia' in navigator.mediaDevices)) {
      showError('Screen sharing is not supported in this browser.');
      return;
    }

    try {
      let displayStream: MediaStream;
      try {
        displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 30 } },
          audio: false,
        });
      } catch (firstErr: any) {
        if (firstErr?.name === 'OverconstrainedError' || firstErr?.name === 'TypeError') {
          displayStream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: false,
          });
        } else {
          throw firstErr;
        }
      }

      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) return;

      screenStreamRef.current = displayStream;
      setScreenStream(displayStream);
      setIsScreenSharing(true);

      await replaceOrAddTrackOnPeers('video', screenTrack, displayStream);

      if (activeCallRef.current && myUid) {
        callService.updateParticipantMedia(activeCallRef.current.id, myUid, {
          screenSharing: true,
        });
      }

      screenTrack.onended = () => {
        stopScreenShareInternal().catch(() => {});
      };
    } catch (err: any) {
      const msg = String(err?.message || '').toLowerCase();
      if (
        err?.name === 'SecurityError' ||
        msg.includes('disallowed') ||
        msg.includes('permissions policy') ||
        msg.includes('feature policy')
      ) {
        showError('Screen sharing is blocked by embedded frame permissions. Open the app in a standalone tab to share your screen.');
      } else if (err?.name !== 'AbortError' && err?.name !== 'NotAllowedError') {
        showError('Could not start screen sharing on this device.');
      }
    }
  };

  const retryLocalMedia = async () => {
    const current = activeCallRef.current;
    const myUid = auth.currentUser?.uid || user?.id;
    if (!current) return;

    const wantVideo = current.type === 'video' && !isVideoOffRef.current;
    const newStream = await acquireLocalMedia(wantVideo ? 'video' : 'audio', facingMode);
    if (!newStream) return;

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
    }
    localStreamRef.current = newStream;
    setLocalStream(newStream);

    const audioTrack = newStream.getAudioTracks()[0] || null;
    const videoTrack = newStream.getVideoTracks()[0] || null;
    setIsMuted(!audioTrack);
    if (wantVideo) setIsVideoOff(!videoTrack);

    if (audioTrack) {
      await replaceOrAddTrackOnPeers('audio', audioTrack, newStream);
    }
    if (videoTrack && !screenStreamRef.current) {
      await replaceOrAddTrackOnPeers('video', videoTrack, newStream);
    }

    if (myUid) {
      callService.updateParticipantMedia(current.id, myUid, {
        muted: !audioTrack,
        videoOff: wantVideo ? !videoTrack : isVideoOffRef.current,
      });
    }
    showSuccess('Microphone connected');
  };

  const reconnectCall = async () => {
    const current = activeCallRef.current;
    const myUid = auth.currentUser?.uid || user?.id;
    if (!current || !myUid) return;

    setCallConnectionState('reconnecting');
    for (const [pcKey, pc] of Object.entries(pcMapRef.current)) {
      if (pc.signalingState === 'closed') continue;
      iceRestartAttemptedRef.current[pcKey] = true;
      try {
        pc.restartIce();
        await sendNegotiatedOffer(pcKey, pc, current, myUid, { iceRestart: true });
      } catch {}
    }
  };

  // ============================================================
  // Live Call Interactive Reactions & Translated Captions
  // ============================================================
  const sendReaction = async (emoji: string, label?: string) => {
    const current = activeCallRef.current;
    const myUid = auth.currentUser?.uid || user?.id;
    if (!current || !myUid) return;

    const reaction: CallReaction = {
      id: `rx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      emoji,
      label,
      senderId: myUid,
      senderName: user?.name || user?.fullName || 'Member',
      createdAt: Date.now(),
    };

    lastSeenReactionIdRef.current = reaction.id;
    const item: FloatingCallReaction = {
      ...reaction,
      xPercent: 18 + Math.floor(Math.random() * 64),
    };
    setFloatingReactions((prev) => [...prev.slice(-12), item]);
    if (soundEffectsEnabled) playSoundboardChime(emoji);
    setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((r) => r.id !== item.id));
    }, 2600);

    await callService.sendReaction(current.id, reaction);
  };

  const toggleCaptions = () => {
    const SpeechRec =
      typeof window !== 'undefined' &&
      ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

    if (!SpeechRec) {
      showError('Live speech captions require Chrome, Edge, or Safari speech support.');
      return;
    }

    if (captionsEnabled) {
      if (speechRecRef.current) {
        try {
          speechRecRef.current.stop();
        } catch {}
        speechRecRef.current = null;
      }
      setCaptionsEnabled(false);
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = false;
      rec.lang = 'en-US';
      rec.onresult = async (event: any) => {
        const lastIdx = event.results.length - 1;
        const transcript = event.results?.[lastIdx]?.[0]?.transcript?.trim();
        const current = activeCallRef.current;
        const myUid = auth.currentUser?.uid || user?.id;
        if (!transcript || !current || !myUid) return;

        let translatedText: string | undefined;
        if (autoTranslateCaptions) {
          try {
            const res = await aiService.sendMessage(
              [],
              `Translate concisely between English and Urdu (if English -> natural Roman Urdu, else English): "${transcript}"`,
              { systemInstruction: 'Return only the short translation.' }
            );
            translatedText = res.reply?.trim();
          } catch {}
        }

        const cap: CallCaption = {
          id: `cap_${Date.now()}`,
          senderId: myUid,
          senderName: user?.name || user?.fullName || 'Speaker',
          text: transcript,
          translatedText,
          createdAt: Date.now(),
        };
        lastSeenCaptionIdRef.current = cap.id;
        setActiveCaption(cap);
        callService.sendCaption(current.id, cap);
      };
      rec.onerror = () => {};
      rec.onend = () => {
        if (speechRecRef.current === rec && activeCallRef.current) {
          try {
            rec.start();
          } catch {}
        }
      };
      speechRecRef.current = rec;
      rec.start();
      setCaptionsEnabled(true);
    } catch {
      setCaptionsEnabled(false);
    }
  };

  return (
    <CallContext.Provider
      value={{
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
        startCall,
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
      }}
    >
      {children}
    </CallContext.Provider>
  );
};

export const useCall = () => {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error('useCall must be used within CallProvider');
  return ctx;
};
