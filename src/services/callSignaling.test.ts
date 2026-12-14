import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  getIceConfig,
  hasTurnServerConfigured,
  getPeerPairId,
  resolveUploadedPhotoUrl,
} from './callService';
import { isPushNotificationSupported } from './pushNotificationService';

describe('WebRTC Call ICE & Signaling Helpers', () => {
  afterEach(() => {
    delete process.env.VITE_TURN_URLS;
    delete process.env.VITE_TURN_URL;
    delete process.env.VITE_TURN_USERNAME;
    delete process.env.VITE_TURN_CREDENTIAL;
  });

  it('provides redundant STUN servers and iceCandidatePoolSize without requiring TURN', () => {
    const cfg = getIceConfig();
    expect(hasTurnServerConfigured()).toBe(false);
    expect(cfg.iceCandidatePoolSize).toBe(10);
    expect(cfg.iceServers?.length).toBeGreaterThanOrEqual(5);
  });

  it('includes configured TURN relay servers with credentials when VITE_TURN_URLS is set', () => {
    process.env.VITE_TURN_URLS = 'turn:relay.example.com:80,turns:relay.example.com:443?transport=tcp';
    process.env.VITE_TURN_USERNAME = 'test-user';
    process.env.VITE_TURN_CREDENTIAL = 'test-pass';

    const cfg = getIceConfig();
    expect(hasTurnServerConfigured()).toBe(true);
    const turnEntry = cfg.iceServers?.find((s) => s.username === 'test-user');
    expect(turnEntry).toEqual({
      urls: [
        'turn:relay.example.com:80',
        'turns:relay.example.com:443?transport=tcp',
      ],
      username: 'test-user',
      credential: 'test-pass',
    });
  });

  it('computes deterministic pair IDs for group mesh peers', () => {
    expect(getPeerPairId('uid_b', 'uid_a')).toBe('uid_a__uid_b');
    expect(getPeerPairId('uid_a', 'uid_b')).toBe('uid_a__uid_b');
  });

  it('keeps real uploaded profile photos and filters out DiceBear initials placeholders', () => {
    expect(resolveUploadedPhotoUrl('https://firebasestorage.googleapis.com/v0/b/app/o/avatar.jpg')).toBe(
      'https://firebasestorage.googleapis.com/v0/b/app/o/avatar.jpg'
    );
    expect(resolveUploadedPhotoUrl('data:image/jpeg;base64,abc123')).toBe('data:image/jpeg;base64,abc123');
    expect(resolveUploadedPhotoUrl('https://api.dicebear.com/7.x/initials/svg?seed=Ali')).toBe('');
    expect(resolveUploadedPhotoUrl('')).toBe('');
    expect(resolveUploadedPhotoUrl(undefined)).toBe('');
    expect(typeof isPushNotificationSupported()).toBe('boolean');
  });

  it('simulates 1:1 ICE candidate buffering, callee transceiver binding, and bidirectional renegotiation', async () => {
    // Lightweight RTCPeerConnection mock verifying pre-createCall ICE buffering & transceiver reuse
    type Transceiver = {
      kind: 'audio' | 'video';
      direction: RTCRtpTransceiverDirection;
      sender: { track: { id: string; kind: 'audio' | 'video' } | null; replaceTrack: ReturnType<typeof vi.fn> };
      receiver: { track: { kind: 'audio' | 'video' } };
    };

    const createMockPc = () => {
      const transceivers: Transceiver[] = [];
      let signalingState: RTCSignalingState = 'stable';
      const pc: any = {
        onicecandidate: null as ((e: { candidate: { toJSON: () => RTCIceCandidateInit } | null }) => void) | null,
        ontrack: null,
        get signalingState() {
          return signalingState;
        },
        addTransceiver: vi.fn((kind: 'audio' | 'video', init?: { direction?: RTCRtpTransceiverDirection }) => {
          const t: Transceiver = {
            kind,
            direction: init?.direction || 'sendrecv',
            sender: { track: null, replaceTrack: vi.fn(async (trk) => { t.sender.track = trk; }) },
            receiver: { track: { kind } },
          };
          transceivers.push(t);
          return t;
        }),
        addTrack: vi.fn((track: { id: string; kind: 'audio' | 'video' }) => {
          const t: Transceiver = {
            kind: track.kind,
            direction: 'sendrecv',
            sender: { track, replaceTrack: vi.fn(async (trk) => { t.sender.track = trk; }) },
            receiver: { track: { kind: track.kind } },
          };
          transceivers.push(t);
          return t.sender;
        }),
        getTransceivers: () => transceivers,
        createOffer: vi.fn(async () => ({ type: 'offer', sdp: `v=0\r\nm=audio\r\nm=video\r\n${Math.random()}` })),
        createAnswer: vi.fn(async () => ({ type: 'answer', sdp: `v=0\r\nm=audio\r\nm=video\r\n${Math.random()}` })),
        setLocalDescription: vi.fn(async (desc: RTCSessionDescriptionInit) => {
          signalingState = desc.type === 'offer' ? 'have-local-offer' : 'stable';
          // Simulate browser immediately emitting host ICE candidate on setLocalDescription
          if (desc.type === 'offer' && pc.onicecandidate) {
            pc.onicecandidate({ candidate: { toJSON: () => ({ candidate: 'candidate:1 1 udp 123 192.168.1.2 5000 typ host' }) } });
          }
        }),
        setRemoteDescription: vi.fn(async (desc: RTCSessionDescriptionInit) => {
          if (desc.type === 'offer') {
            signalingState = 'have-remote-offer';
            if (transceivers.length === 0) {
              pc.addTransceiver('audio', { direction: 'recvonly' });
              pc.addTransceiver('video', { direction: 'recvonly' });
            }
          } else {
            signalingState = 'stable';
          }
        }),
      };
      return pc;
    };

    const callerPc = createMockPc();
    const bufferedIce: RTCIceCandidateInit[] = [];
    let callId: string | null = null;
    const sentToFirestore: RTCIceCandidateInit[] = [];

    // 1. Caller attaches ICE listener BEFORE setLocalDescription
    callerPc.onicecandidate = (e: any) => {
      if (e.candidate) {
        if (callId) sentToFirestore.push(e.candidate.toJSON());
        else bufferedIce.push(e.candidate.toJSON());
      }
    };
    callerPc.addTrack({ id: 'mic-1', kind: 'audio' });
    callerPc.addTransceiver('video', { direction: 'recvonly' });

    const offer = await callerPc.createOffer();
    await callerPc.setLocalDescription(offer);

    // Buffered before Firestore createCall completes
    expect(bufferedIce).toHaveLength(1);
    expect(sentToFirestore).toHaveLength(0);

    // Flush once callId resolves
    callId = 'call_123';
    sentToFirestore.push(...bufferedIce.splice(0));
    expect(sentToFirestore).toHaveLength(1);

    // 2. Callee accepts offer -> sets remote desc -> binds audio track onto existing audio transceiver
    const calleePc = createMockPc();
    await calleePc.setRemoteDescription(offer);
    const calleeAudioTransceiver = calleePc.getTransceivers().find((t: Transceiver) => t.kind === 'audio');
    await calleeAudioTransceiver.sender.replaceTrack({ id: 'callee-mic-1', kind: 'audio' });
    calleeAudioTransceiver.direction = 'sendrecv';

    const answer = await calleePc.createAnswer();
    await calleePc.setLocalDescription(answer);
    await callerPc.setRemoteDescription(answer);

    expect(callerPc.signalingState).toBe('stable');
    expect(calleePc.signalingState).toBe('stable');
    expect(calleeAudioTransceiver.sender.replaceTrack).toHaveBeenCalledTimes(1);

    // 3. Callee enables screen share mid-call -> reuses video transceiver & sends offer with senderId !== callerUid
    const calleeVideoTransceiver = calleePc.getTransceivers().find((t: Transceiver) => t.kind === 'video');
    await calleeVideoTransceiver.sender.replaceTrack({ id: 'screen-1', kind: 'video' });
    calleeVideoTransceiver.direction = 'sendrecv';
    const renegotiateOffer = { ...(await calleePc.createOffer()), senderId: 'callee_uid' };
    await calleePc.setLocalDescription(renegotiateOffer);

    // Caller accepts callee's renegotiation offer because senderId !== caller_uid
    expect(renegotiateOffer.senderId).not.toBe('caller_uid');
    await callerPc.setRemoteDescription(renegotiateOffer);
    const renegotiateAnswer = { ...(await callerPc.createAnswer()), senderId: 'caller_uid' };
    await callerPc.setLocalDescription(renegotiateAnswer);
    await calleePc.setRemoteDescription(renegotiateAnswer);

    expect(callerPc.signalingState).toBe('stable');
    expect(calleePc.signalingState).toBe('stable');
  });
});
