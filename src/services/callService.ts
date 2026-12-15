import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  addDoc,
  onSnapshot,
  query,
  where,
  limit,
  arrayUnion,
  arrayRemove,
} from 'firebase/firestore';
import { auth, db, waitForAuthReady } from '../lib/firebase';
import {
  CallSession,
  CallType,
  CallStatus,
  CallParticipantInfo,
  CallReaction,
  CallCaption,
} from '../types';

function getEnvVar(key: string): string {
  try {
    const viteEnv = typeof import.meta !== 'undefined' ? (import.meta as any).env : undefined;
    if (viteEnv && typeof viteEnv[key] === 'string') return viteEnv[key].trim();
  } catch {}
  try {
    if (typeof process !== 'undefined' && process.env && typeof process.env[key] === 'string') {
      return process.env[key]!.trim();
    }
  } catch {}
  return '';
}

export function hasTurnServerConfigured(): boolean {
  const urls = getEnvVar('VITE_TURN_URLS') || getEnvVar('VITE_TURN_URL');
  return Boolean(urls);
}

export function getIceConfig(): RTCConfiguration {
  const iceServers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
  ];

  const rawTurnUrls = getEnvVar('VITE_TURN_URLS') || getEnvVar('VITE_TURN_URL');
  if (rawTurnUrls) {
    const turnUrls = rawTurnUrls
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    const username = getEnvVar('VITE_TURN_USERNAME');
    const credential = getEnvVar('VITE_TURN_CREDENTIAL');
    if (turnUrls.length > 0) {
      iceServers.push({
        urls: turnUrls.length === 1 ? turnUrls[0] : turnUrls,
        ...(username ? { username } : {}),
        ...(credential ? { credential } : {}),
      });
    }
  }

  return {
    iceServers,
    iceCandidatePoolSize: 10,
  };
}

export const ICE_SERVERS: RTCConfiguration = getIceConfig();

function sanitize<T extends Record<string, any>>(obj: T): T {
  if (!obj || typeof obj !== 'object') return obj;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      if (v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
        out[k] = sanitize(v);
      } else {
        out[k] = v;
      }
    }
  }
  return out as T;
}

export function getPeerPairId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('__');
}

export function resolveUploadedPhotoUrl(url?: string): string {
  const raw = (url || '').trim();
  if (!raw) return '';
  if (raw.includes('api.dicebear.com/7.x/initials')) return '';
  return raw;
}

// ============================================================
// Web Audio API Synthesized Ringtone & Fun Call Chimes
// ============================================================
let sharedAudioCtx: AudioContext | null = null;
function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function unlockCallAudioContext(): void {
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const buf = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
  } catch {}
}

export function playToneNote(
  freq: number,
  durationSec: number,
  delaySec = 0,
  gainVal = 0.08,
  type: OscillatorType = 'sine'
) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    const start = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);

    const attack = Math.min(0.03, durationSec * 0.22);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(gainVal, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + durationSec + 0.04);
  } catch {}
}

export function playRingtonePulse(isIncoming: boolean) {
  if (isIncoming) {
    // Soft, warm modern marimba-style harmonic arpeggio (C5 - E5 - G5 - B5)
    playToneNote(523.25, 0.42, 0.0, 0.11, 'sine');
    playToneNote(1046.5, 0.28, 0.0, 0.035, 'sine');
    playToneNote(659.25, 0.42, 0.14, 0.11, 'sine');
    playToneNote(783.99, 0.46, 0.28, 0.12, 'sine');
    playToneNote(987.77, 0.65, 0.42, 0.1, 'sine');
  } else {
    // Gentle outgoing ringback tone
    playToneNote(440, 0.55, 0, 0.055, 'sine');
    playToneNote(480, 0.55, 0.02, 0.045, 'sine');
  }
}

export function playCallConnectedChime() {
  playToneNote(523.25, 0.16, 0, 0.08, 'sine');
  playToneNote(659.25, 0.2, 0.08, 0.08, 'sine');
  playToneNote(783.99, 0.26, 0.16, 0.09, 'sine');
}

export function playCallEndedChime() {
  playToneNote(493.88, 0.16, 0, 0.075, 'sine');
  playToneNote(392.0, 0.26, 0.11, 0.075, 'sine');
}

export function playSoundboardChime(emoji: string) {
  switch (emoji) {
    case '❤️':
    case '🥰':
    case '😘':
    case '🫶':
      playToneNote(659.25, 0.18, 0, 0.075, 'sine');
      playToneNote(880.0, 0.22, 0.09, 0.08, 'sine');
      playToneNote(1174.66, 0.28, 0.18, 0.065, 'sine');
      break;
    case '😂':
    case '🤣':
      playToneNote(523.25, 0.09, 0, 0.07, 'triangle');
      playToneNote(659.25, 0.09, 0.07, 0.075, 'triangle');
      playToneNote(783.99, 0.09, 0.14, 0.075, 'triangle');
      playToneNote(1046.5, 0.14, 0.21, 0.08, 'triangle');
      break;
    case '👏':
      playToneNote(440, 0.07, 0, 0.06, 'triangle');
      playToneNote(554.37, 0.07, 0.08, 0.065, 'triangle');
      playToneNote(659.25, 0.11, 0.16, 0.075, 'triangle');
      break;
    case '🎉':
    case '🥳':
    case '🤩':
      playToneNote(523.25, 0.12, 0, 0.075, 'triangle');
      playToneNote(659.25, 0.12, 0.08, 0.075, 'triangle');
      playToneNote(783.99, 0.12, 0.16, 0.075, 'triangle');
      playToneNote(1046.5, 0.26, 0.24, 0.09, 'triangle');
      break;
    case '🔥':
    case '🤯':
      playToneNote(587.33, 0.11, 0, 0.075, 'triangle');
      playToneNote(880.0, 0.15, 0.07, 0.085, 'sine');
      playToneNote(1174.66, 0.22, 0.14, 0.075, 'sine');
      break;
    case '😭':
      playToneNote(587.33, 0.14, 0, 0.065, 'sine');
      playToneNote(493.88, 0.16, 0.11, 0.06, 'sine');
      playToneNote(392.0, 0.22, 0.22, 0.055, 'sine');
      break;
    case '🫂':
      playToneNote(440.0, 0.18, 0, 0.065, 'sine');
      playToneNote(659.25, 0.24, 0.1, 0.07, 'sine');
      break;
    default:
      playToneNote(740, 0.16, 0, 0.065, 'sine');
      break;
  }
}

// ============================================================
// Firestore Call Signaling API
// ============================================================
export const callService = {
  async createCall(params: {
    familyId: string;
    chatId: string;
    chatName: string;
    isGroup: boolean;
    type: CallType;
    caller: { id: string; name: string; avatar?: string };
    calleeIds: string[];
    participantDetails: Record<string, CallParticipantInfo>;
    offer?: { type: string; sdp: string; senderId?: string };
  }): Promise<CallSession> {
    const fbUser = await waitForAuthReady();
    if (!fbUser?.uid) {
      throw new Error('Authentication session not ready. Please refresh or sign in again to place calls.');
    }

    const authoritativeCallerId = fbUser.uid;
    const callId = `call_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const now = new Date().toISOString();

    const sanitizedCalleeIds = Array.from(
      new Set(params.calleeIds.filter((id) => Boolean(id) && id !== authoritativeCallerId))
    ).slice(0, 50);

    if (sanitizedCalleeIds.length === 0) {
      throw new Error('No eligible call recipients selected.');
    }

    const session: CallSession = sanitize({
      id: callId,
      familyId: params.familyId || 'direct',
      chatId: params.chatId,
      chatName: params.chatName,
      isGroup: params.isGroup,
      type: params.type,
      callerId: authoritativeCallerId,
      callerName: params.caller.name || fbUser.displayName || 'Family Member',
      callerAvatar: params.caller.avatar || '',
      calleeIds: sanitizedCalleeIds,
      activeParticipantIds: [authoritativeCallerId],
      participantDetails: params.participantDetails,
      status: 'ringing',
      ...(params.offer
        ? {
            offer: sanitize({
              type: params.offer.type,
              sdp: params.offer.sdp,
              senderId: params.offer.senderId || authoritativeCallerId,
            }),
          }
        : {}),
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'calls', callId), session);
    return session;
  },

  async setOffer(callId: string, offer: { type: string; sdp: string; senderId?: string }): Promise<void> {
    await updateDoc(doc(db, 'calls', callId), {
      offer: sanitize({
        type: offer.type,
        sdp: offer.sdp,
        senderId: offer.senderId,
      }),
      updatedAt: new Date().toISOString(),
    });
  },

  async setAnswer(callId: string, answer: { type: string; sdp: string; senderId?: string }): Promise<void> {
    await updateDoc(doc(db, 'calls', callId), {
      answer: sanitize({
        type: answer.type,
        sdp: answer.sdp,
        senderId: answer.senderId,
      }),
      updatedAt: new Date().toISOString(),
    });
  },

  async answerCall(
    callId: string,
    userId: string,
    participantInfo: CallParticipantInfo,
    answer?: { type: string; sdp: string; senderId?: string }
  ): Promise<void> {
    const fbUser = await waitForAuthReady();
    const uid = fbUser?.uid || userId;
    const now = new Date().toISOString();
    const updates: Record<string, any> = {
      status: 'active',
      startedAt: now,
      updatedAt: now,
      activeParticipantIds: arrayUnion(uid),
      [`participantDetails.${uid}`]: sanitize({ ...participantInfo, id: uid, joinedAt: now }),
    };
    if (answer) {
      updates.answer = sanitize({
        type: answer.type,
        sdp: answer.sdp,
        senderId: answer.senderId || uid,
      });
    }
    await updateDoc(doc(db, 'calls', callId), updates);
  },

  async updateParticipantMedia(
    callId: string,
    userId: string,
    updates: Partial<CallParticipantInfo>
  ): Promise<void> {
    const patch: Record<string, any> = { updatedAt: new Date().toISOString() };
    for (const [k, v] of Object.entries(updates)) {
      if (v !== undefined) {
        patch[`participantDetails.${userId}.${k}`] = v;
      }
    }
    await updateDoc(doc(db, 'calls', callId), patch).catch(() => {});
  },

  async leaveGroupCall(callId: string, userId: string): Promise<void> {
    await updateDoc(doc(db, 'calls', callId), {
      activeParticipantIds: arrayRemove(userId),
      updatedAt: new Date().toISOString(),
    }).catch(() => {});
  },

  async endCall(callId: string, status: CallStatus = 'ended'): Promise<void> {
    const now = new Date().toISOString();
    await updateDoc(doc(db, 'calls', callId), {
      status,
      endedAt: now,
      updatedAt: now,
    }).catch(() => {});
  },

  async addCandidate(
    callId: string,
    senderId: string,
    candidate: RTCIceCandidateInit
  ): Promise<void> {
    await addDoc(collection(db, 'calls', callId, 'candidates'), {
      senderId,
      candidate: JSON.parse(JSON.stringify(candidate)),
      createdAt: Date.now(),
    });
  },

  subscribeCandidates(
    callId: string,
    currentUserId: string,
    onRemoteCandidate: (cand: RTCIceCandidateInit) => void
  ) {
    const seenIds = new Set<string>();
    return onSnapshot(
      collection(db, 'calls', callId, 'candidates'),
      (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type === 'added' && !seenIds.has(change.doc.id)) {
            seenIds.add(change.doc.id);
            const data = change.doc.data();
            if (data.senderId !== currentUserId && data.candidate) {
              onRemoteCandidate(data.candidate);
            }
          }
        });
      },
      (err) => console.warn('ICE candidate subscription notice:', err)
    );
  },

  // Peer-to-peer mesh signaling for multi-participant Group Calls
  async setPeerOffer(
    callId: string,
    pairId: string,
    offer: { type: string; sdp: string; senderId?: string }
  ) {
    await setDoc(
      doc(db, 'calls', callId, 'peers', pairId),
      {
        offer: sanitize({
          type: offer.type,
          sdp: offer.sdp,
          senderId: offer.senderId,
        }),
        updatedAt: Date.now(),
      },
      { merge: true }
    );
  },

  async setPeerAnswer(
    callId: string,
    pairId: string,
    answer: { type: string; sdp: string; senderId?: string }
  ) {
    await setDoc(
      doc(db, 'calls', callId, 'peers', pairId),
      {
        answer: sanitize({
          type: answer.type,
          sdp: answer.sdp,
          senderId: answer.senderId,
        }),
        updatedAt: Date.now(),
      },
      { merge: true }
    );
  },

  subscribePeerDoc(
    callId: string,
    pairId: string,
    onData: (data: {
      offer?: { type: RTCSdpType; sdp: string; senderId?: string };
      answer?: { type: RTCSdpType; sdp: string; senderId?: string };
    }) => void
  ) {
    return onSnapshot(
      doc(db, 'calls', callId, 'peers', pairId),
      (snap) => {
        if (snap.exists()) {
          onData(snap.data() as any);
        }
      },
      (err) => console.warn('Peer signaling error:', err)
    );
  },

  async addPeerCandidate(
    callId: string,
    pairId: string,
    senderId: string,
    candidate: RTCIceCandidateInit
  ) {
    await addDoc(collection(db, 'calls', callId, 'peers', pairId, 'candidates'), {
      senderId,
      candidate: JSON.parse(JSON.stringify(candidate)),
      createdAt: Date.now(),
    });
  },

  subscribePeerCandidates(
    callId: string,
    pairId: string,
    currentUserId: string,
    onRemoteCandidate: (cand: RTCIceCandidateInit) => void
  ) {
    const seenIds = new Set<string>();
    return onSnapshot(
      collection(db, 'calls', callId, 'peers', pairId, 'candidates'),
      (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type === 'added' && !seenIds.has(change.doc.id)) {
            seenIds.add(change.doc.id);
            const data = change.doc.data();
            if (data.senderId !== currentUserId && data.candidate) {
              onRemoteCandidate(data.candidate);
            }
          }
        });
      },
      (err) => console.warn('Peer ICE subscription notice:', err)
    );
  },

  async sendReaction(callId: string, reaction: CallReaction): Promise<void> {
    await updateDoc(doc(db, 'calls', callId), {
      latestReaction: sanitize(reaction),
      updatedAt: new Date().toISOString(),
    }).catch(() => {});
  },

  async sendCaption(callId: string, caption: CallCaption): Promise<void> {
    await updateDoc(doc(db, 'calls', callId), {
      latestCaption: sanitize(caption),
      updatedAt: new Date().toISOString(),
    }).catch(() => {});
  },

  subscribeCall(callId: string, onUpdate: (call: CallSession | null) => void) {
    return onSnapshot(
      doc(db, 'calls', callId),
      (snap) => {
        if (!snap.exists()) {
          onUpdate(null);
        } else {
          onUpdate(snap.data() as CallSession);
        }
      },
      (err) => console.warn('Call doc subscription error:', err)
    );
  },

  async getCallById(callId: string): Promise<CallSession | null> {
    if (!callId) return null;
    try {
      const snap = await getDoc(doc(db, 'calls', callId));
      return snap.exists() ? (snap.data() as CallSession) : null;
    } catch (err) {
      console.warn('getCallById error:', err);
      return null;
    }
  },

  async fetchParticipantAvatars(uids: string[]): Promise<Record<string, string>> {
    const unique = Array.from(new Set(uids.filter(Boolean)));
    const result: Record<string, string> = {};
    await Promise.all(
      unique.map(async (uid) => {
        try {
          const snap = await getDoc(doc(db, 'userDirectory', uid));
          if (snap.exists()) {
            const raw = resolveUploadedPhotoUrl((snap.data() as any)?.avatar);
            if (raw) result[uid] = raw;
          }
        } catch {}
      })
    );
    return result;
  },

  async inviteUserToCall(params: {
    call: CallSession;
    inviterUid: string;
    inviterName: string;
    target: { id: string; name: string; avatar?: string };
  }): Promise<void> {
    const { call, inviterUid, inviterName, target } = params;
    const now = new Date().toISOString();
    const cleanedAvatar = resolveUploadedPhotoUrl(target.avatar);

    await updateDoc(doc(db, 'calls', call.id), {
      [`participantDetails.${target.id}`]: sanitize({
        id: target.id,
        name: target.name || 'Family Member',
        avatar: cleanedAvatar,
      }),
      updatedAt: now,
    }).catch(() => {});

    const notifId = `callinv_${call.id}_${target.id}_${Date.now()}`;
    const payload: Record<string, any> = {
      id: notifId,
      recipientUserId: target.id,
      type: 'family_event',
      title: `${inviterName} invited you to a ${call.type === 'video' ? 'video' : 'voice'} call`,
      message: call.chatName ? `Join "${call.chatName}" on FamilyHub` : 'Tap to join call',
      relatedEntityType: 'call',
      relatedEntityId: call.id,
      createdAt: now,
      readAt: null,
    };

    if (call.familyId && call.familyId !== 'direct') {
      payload.familyId = call.familyId;
    } else if (call.chatId) {
      payload.relatedEntityType = 'personal_chat';
      payload.relatedEntityId = call.chatId;
      payload.callId = call.id;
    }

    await setDoc(doc(db, 'notifications', notifId), sanitize(payload));
  },

  subscribeCallInvites(
    userId: string,
    onInviteCallIds: (callIds: string[]) => void
  ) {
    const uid = auth.currentUser?.uid || userId;
    if (!uid) {
      onInviteCallIds([]);
      return () => {};
    }

    const q = query(
      collection(db, 'notifications'),
      where('recipientUserId', '==', uid)
    );

    return onSnapshot(
      q,
      (snap) => {
        const nowMs = Date.now();
        const ids: string[] = [];
        snap.docs.forEach((d) => {
          const data = d.data() as any;
          if (data.readAt) return;
          const callId =
            data.relatedEntityType === 'call'
              ? data.relatedEntityId
              : typeof data.callId === 'string'
              ? data.callId
              : null;
          if (!callId) return;
          const createdMs = new Date(data.createdAt).getTime();
          if (!isNaN(createdMs) && nowMs - createdMs < 90_000) {
            ids.push(callId);
          }
        });
        onInviteCallIds(Array.from(new Set(ids)));
      },
      (err) => console.warn('Call invite subscription notice:', err)
    );
  },

  subscribeIncomingCalls(
    _userId: string,
    onIncoming: (calls: CallSession[]) => void,
    onError?: (err: any) => void
  ) {
    const uid = auth.currentUser?.uid;
    if (!uid) {
      onIncoming([]);
      return () => {};
    }

    // Single-field query avoids composite index & matches security rules cleanly
    const q = query(
      collection(db, 'calls'),
      where('calleeIds', 'array-contains', uid)
    );

    return onSnapshot(
      q,
      (snap) => {
        const nowMs = Date.now();
        const activeRinging = snap.docs
          .map((d) => d.data() as CallSession)
          .filter((c) => {
            if (c.status !== 'ringing') return false;
            if (c.callerId === uid) return false;
            const createdMs = new Date(c.createdAt).getTime();
            // Ignore stale ringing calls older than 90 seconds
            return !isNaN(createdMs) && nowMs - createdMs < 90_000;
          })
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

        onIncoming(activeRinging);
      },
      (err) => {
        console.warn('Incoming calls listener notice:', err);
        if (onError) onError(err);
      }
    );
  },

  subscribeRecentCalls(
    _userId: string,
    onCalls: (calls: CallSession[]) => void
  ): () => void {
    const uid = auth.currentUser?.uid || _userId;
    if (!uid) {
      onCalls([]);
      return () => {};
    }

    let outgoingList: CallSession[] = [];
    let incomingList: CallSession[] = [];

    const mergeAndEmit = () => {
      const byId = new Map<string, CallSession>();
      [...outgoingList, ...incomingList].forEach((c) => {
        if (c?.id) byId.set(c.id, c);
      });
      const sorted = Array.from(byId.values())
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 40);
      onCalls(sorted);
    };

    const qOutgoing = query(
      collection(db, 'calls'),
      where('callerId', '==', uid),
      limit(30)
    );
    const qIncoming = query(
      collection(db, 'calls'),
      where('calleeIds', 'array-contains', uid),
      limit(30)
    );

    const unsubOut = onSnapshot(
      qOutgoing,
      (snap) => {
        outgoingList = snap.docs.map((d) => d.data() as CallSession);
        mergeAndEmit();
      },
      () => {}
    );

    const unsubIn = onSnapshot(
      qIncoming,
      (snap) => {
        incomingList = snap.docs.map((d) => d.data() as CallSession);
        mergeAndEmit();
      },
      () => {}
    );

    return () => {
      unsubOut();
      unsubIn();
    };
  },
};
