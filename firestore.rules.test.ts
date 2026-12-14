import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import {
  initializeTestEnvironment,
  RulesTestEnvironment,
  assertSucceeds,
  assertFails,
} from '@firebase/rules-unit-testing';
import fs from 'node:fs';
import path from 'node:path';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  addDoc,
  query,
  where,
  orderBy,
  limit,
  arrayUnion,
  arrayRemove,
  increment,
  onSnapshot,
} from 'firebase/firestore';

const PROJECT_ID = 'family-hub-rules-test';

let testEnv: RulesTestEnvironment;

const FAMILY_ID = 'fam_alpha_1';
const USER_A = 'user_alice_uid';
const USER_B = 'user_bob_uid';
const USER_C_OUTSIDER = 'user_charlie_outsider_uid';
const USER_D_OTHER_FAMILY_MEMBER = 'user_dave_samefam_uid';

const CHAT_AB_ID = `pchat_${FAMILY_ID}_${USER_A}_${USER_B}`;
const DIRECT_CHAT_AB_ID = `pchat_direct_${USER_A}_${USER_B}`;
const CALL_AB_ID = 'call_1700000000_abc123';
const GROUP_CALL_ID = 'call_1700000001_grp456';

async function seedFamilyMembership() {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'families', FAMILY_ID), {
      id: FAMILY_ID,
      name: 'Alpha Family',
      createdBy: USER_A,
      status: 'active',
    });
    await setDoc(doc(db, 'familyMembers', `${FAMILY_ID}_${USER_A}`), {
      id: `${FAMILY_ID}_${USER_A}`,
      familyId: FAMILY_ID,
      userId: USER_A,
      role: 'owner',
      status: 'active',
    });
    await setDoc(doc(db, 'familyMembers', `${FAMILY_ID}_${USER_B}`), {
      id: `${FAMILY_ID}_${USER_B}`,
      familyId: FAMILY_ID,
      userId: USER_B,
      role: 'member',
      status: 'active',
    });
    await setDoc(doc(db, 'familyMembers', `${FAMILY_ID}_${USER_D_OTHER_FAMILY_MEMBER}`), {
      id: `${FAMILY_ID}_${USER_D_OTHER_FAMILY_MEMBER}`,
      familyId: FAMILY_ID,
      userId: USER_D_OTHER_FAMILY_MEMBER,
      role: 'member',
      status: 'active',
    });
  });
}

describe('Firestore Rules — Personal Chats & Calls (Two Authorized Users + One Unauthorized User)', () => {
  beforeAll(async () => {
    const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules,
        host: '127.0.0.1',
        port: 8080,
      },
    });
  });

  afterAll(async () => {
    if (testEnv) {
      await testEnv.cleanup();
    }
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seedFamilyMembership();
  });

  describe('1. Personal Chats (personalChats, messages, typing)', () => {
    it('allows Authorized User A & User B to create, list, read, update, message, type, and clear their 1:1 chat', async () => {
      const dbA = testEnv.authenticatedContext(USER_A, { email_verified: true }).firestore();
      const dbB = testEnv.authenticatedContext(USER_B, { email_verified: true }).firestore();
      const now = new Date().toISOString();

      // User A checks non-existent deterministic chat doc, then creates it
      await assertSucceeds(getDoc(doc(dbA, 'personalChats', CHAT_AB_ID)));
      await assertSucceeds(
        setDoc(doc(dbA, 'personalChats', CHAT_AB_ID), {
          id: CHAT_AB_ID,
          familyId: FAMILY_ID,
          participantIds: [USER_A, USER_B].sort(),
          participantDetails: {
            [USER_A]: { id: USER_A, name: 'Alice', avatar: '', email: 'a@example.com', role: 'owner' },
            [USER_B]: { id: USER_B, name: 'Bob', avatar: '', email: 'b@example.com', role: 'member' },
          },
          unreadCounts: { [USER_A]: 0, [USER_B]: 0 },
          createdAt: now,
          updatedAt: now,
        })
      );

      // User A and User B list their own personalChats (exact app query)
      const snapA = await assertSucceeds(
        getDocs(query(collection(dbA, 'personalChats'), where('participantIds', 'array-contains', USER_A)))
      );
      expect(snapA.size).toBe(1);

      const snapB = await assertSucceeds(
        getDocs(query(collection(dbB, 'personalChats'), where('participantIds', 'array-contains', USER_B)))
      );
      expect(snapB.size).toBe(1);

      // User A sends a message and updates parent chat summary
      const msgId = 'msg_1';
      await assertSucceeds(
        updateDoc(doc(dbA, 'personalChats', CHAT_AB_ID), {
          lastMessage: 'Assalam o Alaikum Bob',
          lastMessageAt: now,
          lastMessageSenderId: USER_A,
          lastMessageType: 'text',
          [`unreadCounts.${USER_A}`]: 0,
          [`unreadCounts.${USER_B}`]: increment(1),
          updatedAt: now,
        })
      );
      await assertSucceeds(
        setDoc(doc(dbA, 'personalChats', CHAT_AB_ID, 'messages', msgId), {
          id: msgId,
          chatId: CHAT_AB_ID,
          familyId: FAMILY_ID,
          participantIds: [USER_A, USER_B].sort(),
          senderId: USER_A,
          senderName: 'Alice',
          senderAvatar: '',
          recipientId: USER_B,
          text: 'Assalam o Alaikum Bob',
          type: 'text',
          createdAt: now,
          readBy: [USER_A],
          status: 'sent',
        })
      );

      // User B subscribes/lists messages and marks as read
      const msgsB = await assertSucceeds(
        getDocs(query(collection(dbB, 'personalChats', CHAT_AB_ID, 'messages'), orderBy('createdAt', 'desc'), limit(80)))
      );
      expect(msgsB.size).toBe(1);

      await assertSucceeds(
        updateDoc(doc(dbB, 'personalChats', CHAT_AB_ID, 'messages', msgId), {
          status: 'read',
          readAt: new Date().toISOString(),
          readBy: arrayUnion(USER_B),
        })
      );

      // User A & User B typing & presence
      await assertSucceeds(
        setDoc(doc(dbA, 'personalChats', CHAT_AB_ID, 'typing', USER_A), {
          userId: USER_A,
          userName: 'Alice',
          inChat: true,
          isTyping: true,
          updatedAt: new Date().toISOString(),
        })
      );
      await assertSucceeds(getDoc(doc(dbB, 'personalChats', CHAT_AB_ID, 'typing', USER_A)));

      // User A edits own message
      await assertSucceeds(
        updateDoc(doc(dbA, 'personalChats', CHAT_AB_ID, 'messages', msgId), {
          text: 'Assalam o Alaikum Bob!',
          editedAt: new Date().toISOString(),
        })
      );

      // User B updates chat preference
      await assertSucceeds(
        updateDoc(doc(dbB, 'personalChats', CHAT_AB_ID), {
          [`chatPreferences.${USER_B}.isPinned`]: true,
        })
      );
    });

    it('denies Unauthorized User C (and Unauthenticated) on all personalChats, messages, typing & Dirty Dozen payloads', async () => {
      const dbA = testEnv.authenticatedContext(USER_A, { email_verified: true }).firestore();
      const dbB = testEnv.authenticatedContext(USER_B, { email_verified: true }).firestore();
      const dbC = testEnv.authenticatedContext(USER_C_OUTSIDER, { email_verified: true }).firestore();
      const dbAnon = testEnv.unauthenticatedContext().firestore();
      const now = new Date().toISOString();

      await setDoc(doc(dbA, 'personalChats', CHAT_AB_ID), {
        id: CHAT_AB_ID,
        familyId: FAMILY_ID,
        participantIds: [USER_A, USER_B].sort(),
        unreadCounts: { [USER_A]: 0, [USER_B]: 0 },
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(dbA, 'personalChats', CHAT_AB_ID, 'messages', 'msg_secret'), {
        id: 'msg_secret',
        chatId: CHAT_AB_ID,
        familyId: FAMILY_ID,
        participantIds: [USER_A, USER_B].sort(),
        senderId: USER_A,
        senderName: 'Alice',
        recipientId: USER_B,
        text: 'Private secret message',
        type: 'text',
        createdAt: now,
        readBy: [USER_A],
        status: 'sent',
      });

      // Dirty Dozen #1: Unauthenticated list query
      await assertFails(
        getDocs(query(collection(dbAnon, 'personalChats'), where('participantIds', 'array-contains', USER_A)))
      );

      // Dirty Dozen #2: User C queries personalChats for User A's UID
      await assertFails(
        getDocs(query(collection(dbC, 'personalChats'), where('participantIds', 'array-contains', USER_A)))
      );

      // Dirty Dozen #3: User C directly reads A&B personal chat or messages
      await assertFails(getDoc(doc(dbC, 'personalChats', CHAT_AB_ID)));
      await assertFails(getDocs(collection(dbC, 'personalChats', CHAT_AB_ID, 'messages')));

      // Dirty Dozen #4: User C injects a personalChat claiming familyId of A&B
      await assertFails(
        setDoc(doc(dbC, 'personalChats', 'pchat_injected'), {
          id: 'pchat_injected',
          familyId: FAMILY_ID,
          participantIds: [USER_C_OUTSIDER, USER_A].sort(),
          unreadCounts: { [USER_C_OUTSIDER]: 0, [USER_A]: 0 },
          createdAt: now,
          updatedAt: now,
        })
      );

      // Dirty Dozen #5: User C injects message into A&B chat even with senderId == USER_C
      await assertFails(
        setDoc(doc(dbC, 'personalChats', CHAT_AB_ID, 'messages', 'msg_intrude'), {
          id: 'msg_intrude',
          chatId: CHAT_AB_ID,
          familyId: FAMILY_ID,
          participantIds: [USER_C_OUTSIDER, USER_A],
          senderId: USER_C_OUTSIDER,
          senderName: 'Charlie',
          recipientId: USER_A,
          text: 'Intrusion!',
          type: 'text',
          createdAt: now,
          readBy: [USER_C_OUTSIDER],
          status: 'sent',
        })
      );

      // Dirty Dozen #6: Authorized User B tries to spoof senderId as USER_A
      await assertFails(
        setDoc(doc(dbB, 'personalChats', CHAT_AB_ID, 'messages', 'msg_spoof'), {
          id: 'msg_spoof',
          chatId: CHAT_AB_ID,
          familyId: FAMILY_ID,
          participantIds: [USER_A, USER_B].sort(),
          senderId: USER_A,
          senderName: 'Alice',
          recipientId: USER_B,
          text: 'Spoofed!',
          type: 'text',
          createdAt: now,
          readBy: [USER_A],
          status: 'sent',
        })
      );

      // User B cannot edit User A's message text
      await assertFails(
        updateDoc(doc(dbB, 'personalChats', CHAT_AB_ID, 'messages', 'msg_secret'), {
          text: 'Tampered by Bob',
        })
      );

      // Dirty Dozen #7: User C cannot read/write typing indicators in A&B chat
      await assertFails(getDoc(doc(dbC, 'personalChats', CHAT_AB_ID, 'typing', USER_A)));
      await assertFails(
        setDoc(doc(dbC, 'personalChats', CHAT_AB_ID, 'typing', USER_C_OUTSIDER), {
          userId: USER_C_OUTSIDER,
          isTyping: true,
          updatedAt: now,
        })
      );

      // User C cannot delete or update A&B chat
      await assertFails(updateDoc(doc(dbC, 'personalChats', CHAT_AB_ID), { lastMessage: 'hacked' }));
      await assertFails(deleteDoc(doc(dbC, 'personalChats', CHAT_AB_ID)));

      // Dirty Dozen #12 (Shadow field poisoning on personalChats)
      await assertFails(
        updateDoc(doc(dbA, 'personalChats', CHAT_AB_ID), {
          isAdmin: true,
          updatedAt: now,
        })
      );
    });
  });

  describe('2. Real-Time Audio/Video Calls (calls, candidates, peers)', () => {
    it('allows Authorized User A to start a call, User B to list incoming calls, answer, exchange ICE candidates, send reactions/captions, and end call', async () => {
      const dbA = testEnv.authenticatedContext(USER_A, { email_verified: true }).firestore();
      const dbB = testEnv.authenticatedContext(USER_B, { email_verified: true }).firestore();
      const now = new Date().toISOString();

      // Ensure User B can have an active incoming calls listener BEFORE and AFTER call creation (exact app query!)
      const initialIncomingB = await assertSucceeds(
        getDocs(query(collection(dbB, 'calls'), where('calleeIds', 'array-contains', USER_B)))
      );
      expect(initialIncomingB.size).toBe(0);

      // User A starts 1:1 call to User B
      await assertSucceeds(
        setDoc(doc(dbA, 'calls', CALL_AB_ID), {
          id: CALL_AB_ID,
          familyId: FAMILY_ID,
          chatId: CHAT_AB_ID,
          chatName: 'Bob',
          isGroup: false,
          type: 'video',
          callerId: USER_A,
          callerName: 'Alice',
          callerAvatar: '',
          calleeIds: [USER_B],
          activeParticipantIds: [USER_A],
          participantDetails: {
            [USER_A]: { id: USER_A, name: 'Alice', muted: false, videoOff: false, joinedAt: now },
            [USER_B]: { id: USER_B, name: 'Bob' },
          },
          status: 'ringing',
          offer: { type: 'offer', sdp: 'v=0\r\no=- 123 2 IN IP4 127.0.0.1\r\n' },
          createdAt: now,
          updatedAt: now,
        })
      );

      // User B receives incoming call via exact query: where('calleeIds', 'array-contains', uid)
      const incomingB = await assertSucceeds(
        getDocs(query(collection(dbB, 'calls'), where('calleeIds', 'array-contains', USER_B)))
      );
      expect(incomingB.size).toBe(1);
      expect(incomingB.docs[0].data().callerId).toBe(USER_A);

      // User A & User B exchange ICE candidates
      await assertSucceeds(
        addDoc(collection(dbA, 'calls', CALL_AB_ID, 'candidates'), {
          senderId: USER_A,
          candidate: { candidate: 'candidate:1 1 UDP 2122252543 192.0.2.1 12345 typ host' },
          createdAt: Date.now(),
        })
      );

      // User B answers call
      await assertSucceeds(
        updateDoc(doc(dbB, 'calls', CALL_AB_ID), {
          status: 'active',
          startedAt: now,
          updatedAt: now,
          activeParticipantIds: arrayUnion(USER_B),
          [`participantDetails.${USER_B}`]: { id: USER_B, name: 'Bob', muted: false, videoOff: false, joinedAt: now },
          answer: { type: 'answer', sdp: 'v=0\r\no=- 456 2 IN IP4 127.0.0.1\r\n' },
        })
      );

      await assertSucceeds(
        addDoc(collection(dbB, 'calls', CALL_AB_ID, 'candidates'), {
          senderId: USER_B,
          candidate: { candidate: 'candidate:2 1 UDP 2122252543 192.0.2.2 54321 typ host' },
          createdAt: Date.now(),
        })
      );

      // User B reads candidates & call doc
      const candsB = await assertSucceeds(getDocs(collection(dbB, 'calls', CALL_AB_ID, 'candidates')));
      expect(candsB.size).toBe(2);

      // Live reaction & media toggle
      await assertSucceeds(
        updateDoc(doc(dbA, 'calls', CALL_AB_ID), {
          latestReaction: { id: 'rx_1', emoji: '❤️', senderId: USER_A, senderName: 'Alice', createdAt: Date.now() },
          updatedAt: new Date().toISOString(),
        })
      );

      // User B ends call
      await assertSucceeds(
        updateDoc(doc(dbB, 'calls', CALL_AB_ID), {
          status: 'ended',
          endedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        })
      );

      // Terminal state locking: cannot resurrect ended call back to active
      await assertFails(
        updateDoc(doc(dbA, 'calls', CALL_AB_ID), {
          status: 'active',
          updatedAt: new Date().toISOString(),
        })
      );
    });

    it('allows Authorized User A & User B to run Group Mesh Call peers & peer candidates, while blocking User C', async () => {
      const dbA = testEnv.authenticatedContext(USER_A, { email_verified: true }).firestore();
      const dbB = testEnv.authenticatedContext(USER_B, { email_verified: true }).firestore();
      const dbC = testEnv.authenticatedContext(USER_C_OUTSIDER, { email_verified: true }).firestore();
      const now = new Date().toISOString();
      const pairId = [USER_A, USER_B].sort().join('__');

      await assertSucceeds(
        setDoc(doc(dbA, 'calls', GROUP_CALL_ID), {
          id: GROUP_CALL_ID,
          familyId: FAMILY_ID,
          chatId: `${FAMILY_ID}_general`,
          chatName: 'Alpha Family',
          isGroup: true,
          type: 'video',
          callerId: USER_A,
          callerName: 'Alice',
          callerAvatar: '',
          calleeIds: [USER_B, USER_D_OTHER_FAMILY_MEMBER],
          activeParticipantIds: [USER_A],
          participantDetails: { [USER_A]: { id: USER_A, name: 'Alice' } },
          status: 'ringing',
          createdAt: now,
          updatedAt: now,
        })
      );

      await assertSucceeds(
        setDoc(doc(dbA, 'calls', GROUP_CALL_ID, 'peers', pairId), {
          offer: { type: 'offer', sdp: 'v=0...' },
          updatedAt: Date.now(),
        }, { merge: true })
      );
      await assertSucceeds(
        setDoc(doc(dbB, 'calls', GROUP_CALL_ID, 'peers', pairId), {
          answer: { type: 'answer', sdp: 'v=0...' },
          updatedAt: Date.now(),
        }, { merge: true })
      );
      await assertSucceeds(
        addDoc(collection(dbB, 'calls', GROUP_CALL_ID, 'peers', pairId, 'candidates'), {
          senderId: USER_B,
          candidate: { candidate: 'candidate:peer 1 UDP 1 192.0.2.5 9999 typ host' },
          createdAt: Date.now(),
        })
      );

      // Outsider C cannot read or write group call peers
      await assertFails(getDoc(doc(dbC, 'calls', GROUP_CALL_ID, 'peers', pairId)));
      await assertFails(
        setDoc(doc(dbC, 'calls', GROUP_CALL_ID, 'peers', pairId), {
          offer: { type: 'offer', sdp: 'evil' },
          updatedAt: Date.now(),
        })
      );
      // Even another family member D who is NOT part of pairId (USER_A__USER_B) cannot hijack their peer pair!
      const dbD = testEnv.authenticatedContext(USER_D_OTHER_FAMILY_MEMBER, { email_verified: true }).firestore();
      await assertFails(
        setDoc(doc(dbD, 'calls', GROUP_CALL_ID, 'peers', pairId), {
          offer: { type: 'offer', sdp: 'hijacked' },
          updatedAt: Date.now(),
        })
      );
    });

    it('denies Unauthorized User C (and non-participant D on private 1:1 calls) across Dirty Dozen call payloads', async () => {
      const dbA = testEnv.authenticatedContext(USER_A, { email_verified: true }).firestore();
      const dbB = testEnv.authenticatedContext(USER_B, { email_verified: true }).firestore();
      const dbC = testEnv.authenticatedContext(USER_C_OUTSIDER, { email_verified: true }).firestore();
      const dbD = testEnv.authenticatedContext(USER_D_OTHER_FAMILY_MEMBER, { email_verified: true }).firestore();
      const dbAnon = testEnv.unauthenticatedContext().firestore();
      const now = new Date().toISOString();

      await setDoc(doc(dbA, 'calls', CALL_AB_ID), {
        id: CALL_AB_ID,
        familyId: FAMILY_ID,
        chatId: CHAT_AB_ID,
        chatName: 'Bob',
        isGroup: false,
        type: 'audio',
        callerId: USER_A,
        callerName: 'Alice',
        callerAvatar: '',
        calleeIds: [USER_B],
        activeParticipantIds: [USER_A],
        participantDetails: { [USER_A]: { id: USER_A, name: 'Alice' } },
        status: 'ringing',
        createdAt: now,
        updatedAt: now,
      });

      // Unauthenticated cannot list or read calls
      await assertFails(getDocs(query(collection(dbAnon, 'calls'), where('calleeIds', 'array-contains', USER_B))));
      await assertFails(getDoc(doc(dbAnon, 'calls', CALL_AB_ID)));

      // Dirty Dozen #8: User C tries to list incoming calls for User B or list all calls
      await assertFails(getDocs(query(collection(dbC, 'calls'), where('calleeIds', 'array-contains', USER_B))));
      await assertFails(getDocs(collection(dbC, 'calls')));

      // Dirty Dozen #9: User C tries to forge callerId == USER_A or place a call inside FAMILY_ID
      await assertFails(
        setDoc(doc(dbC, 'calls', 'call_spoof_1'), {
          id: 'call_spoof_1',
          familyId: FAMILY_ID,
          chatId: CHAT_AB_ID,
          chatName: 'Spoof',
          isGroup: false,
          type: 'audio',
          callerId: USER_A,
          callerName: 'Alice',
          callerAvatar: '',
          calleeIds: [USER_B],
          activeParticipantIds: [USER_A],
          participantDetails: {},
          status: 'ringing',
          createdAt: now,
          updatedAt: now,
        })
      );
      await assertFails(
        setDoc(doc(dbC, 'calls', 'call_outsider_fam'), {
          id: 'call_outsider_fam',
          familyId: FAMILY_ID,
          chatId: CHAT_AB_ID,
          chatName: 'Intruder',
          isGroup: false,
          type: 'audio',
          callerId: USER_C_OUTSIDER,
          callerName: 'Charlie',
          callerAvatar: '',
          calleeIds: [USER_A],
          activeParticipantIds: [USER_C_OUTSIDER],
          participantDetails: {},
          status: 'ringing',
          createdAt: now,
          updatedAt: now,
        })
      );
      // User C also cannot cold-call User A via familyId: 'direct' without an existing personalChat
      await assertFails(
        setDoc(doc(dbC, 'calls', 'call_cold_direct'), {
          id: 'call_cold_direct',
          familyId: 'direct',
          chatId: `pchat_direct_${USER_A}_${USER_C_OUTSIDER}`,
          chatName: 'Alice',
          isGroup: false,
          type: 'audio',
          callerId: USER_C_OUTSIDER,
          callerName: 'Charlie',
          callerAvatar: '',
          calleeIds: [USER_A],
          activeParticipantIds: [USER_C_OUTSIDER],
          participantDetails: {},
          status: 'ringing',
          createdAt: now,
          updatedAt: now,
        })
      );

      // Dirty Dozen #10: Non-participant family member D CANNOT snoop on A&B's private 1:1 call!
      await assertFails(getDoc(doc(dbD, 'calls', CALL_AB_ID)));
      await assertFails(updateDoc(doc(dbD, 'calls', CALL_AB_ID), { status: 'ended', updatedAt: now }));
      await assertFails(getDocs(collection(dbD, 'calls', CALL_AB_ID, 'candidates')));

      // Outsider C cannot read, answer, end, or write candidates on A&B's call
      await assertFails(getDoc(doc(dbC, 'calls', CALL_AB_ID)));
      await assertFails(updateDoc(doc(dbC, 'calls', CALL_AB_ID), { status: 'active', updatedAt: now }));
      await assertFails(deleteDoc(doc(dbC, 'calls', CALL_AB_ID)));
      await assertFails(
        addDoc(collection(dbC, 'calls', CALL_AB_ID, 'candidates'), {
          senderId: USER_C_OUTSIDER,
          candidate: { candidate: 'evil' },
          createdAt: Date.now(),
        })
      );

      // Dirty Dozen #11: User B cannot spoof senderId as USER_A in ICE candidates
      await assertFails(
        addDoc(collection(dbB, 'calls', CALL_AB_ID, 'candidates'), {
          senderId: USER_A,
          candidate: { candidate: 'spoof' },
          createdAt: Date.now(),
        })
      );

      // Dirty Dozen #12: Shadow field poisoning on calls update
      await assertFails(
        updateDoc(doc(dbA, 'calls', CALL_AB_ID), {
          hijackField: 'evil',
          updatedAt: now,
        })
      );
    });

    it('allows Authorized Direct External contacts with an existing personalChats doc to place & answer direct calls', async () => {
      const dbA = testEnv.authenticatedContext(USER_A, { email_verified: true }).firestore();
      const dbB = testEnv.authenticatedContext(USER_B, { email_verified: true }).firestore();
      const now = new Date().toISOString();

      await assertSucceeds(
        setDoc(doc(dbA, 'personalChats', DIRECT_CHAT_AB_ID), {
          id: DIRECT_CHAT_AB_ID,
          familyId: 'direct',
          isDirectExternal: true,
          participantIds: [USER_A, USER_B].sort(),
          unreadCounts: { [USER_A]: 0, [USER_B]: 0 },
          createdAt: now,
          updatedAt: now,
        })
      );

      const directCallId = 'call_direct_123';
      await assertSucceeds(
        setDoc(doc(dbA, 'calls', directCallId), {
          id: directCallId,
          familyId: 'direct',
          chatId: DIRECT_CHAT_AB_ID,
          chatName: 'Bob',
          isGroup: false,
          type: 'audio',
          callerId: USER_A,
          callerName: 'Alice',
          callerAvatar: '',
          calleeIds: [USER_B],
          activeParticipantIds: [USER_A],
          participantDetails: { [USER_A]: { id: USER_A, name: 'Alice' } },
          status: 'ringing',
          createdAt: now,
          updatedAt: now,
        })
      );

      const incomingB = await assertSucceeds(
        getDocs(query(collection(dbB, 'calls'), where('calleeIds', 'array-contains', USER_B)))
      );
      expect(incomingB.size).toBe(1);
    });

    it('supports Private Group personalChats, Private Group calls (isolating non-participant D), and real-time onSnapshot listeners', async () => {
      const dbA = testEnv.authenticatedContext(USER_A, { email_verified: true }).firestore();
      const dbB = testEnv.authenticatedContext(USER_B, { email_verified: true }).firestore();
      const dbC = testEnv.authenticatedContext(USER_C_OUTSIDER, { email_verified: true }).firestore();
      const dbD = testEnv.authenticatedContext(USER_D_OTHER_FAMILY_MEMBER, { email_verified: true }).firestore();
      const now = new Date().toISOString();

      // 1. Real-time onSnapshot listeners for User A & User B (exact app queries)
      const chatsA: string[] = [];
      const incomingCallsB: string[] = [];

      const unsubChatsA = onSnapshot(
        query(collection(dbA, 'personalChats'), where('participantIds', 'array-contains', USER_A)),
        (snap) => {
          chatsA.splice(0, chatsA.length, ...snap.docs.map((d) => d.id));
        }
      );
      const unsubCallsB = onSnapshot(
        query(collection(dbB, 'calls'), where('calleeIds', 'array-contains', USER_B)),
        (snap) => {
          incomingCallsB.splice(0, incomingCallsB.length, ...snap.docs.map((d) => d.id));
        }
      );

      // Unauthorized User C's onSnapshot listener targeting User A's chats / User B's incoming calls MUST fail with permission-denied
      const cChatError = await new Promise<string>((resolve) => {
        const unsub = onSnapshot(
          query(collection(dbC, 'personalChats'), where('participantIds', 'array-contains', USER_A)),
          () => { unsub(); resolve('ALLOWED'); },
          (err) => { unsub(); resolve(err.code); }
        );
      });
      expect(cChatError).toBe('permission-denied');

      const cCallError = await new Promise<string>((resolve) => {
        const unsub = onSnapshot(
          query(collection(dbC, 'calls'), where('calleeIds', 'array-contains', USER_B)),
          () => { unsub(); resolve('ALLOWED'); },
          (err) => { unsub(); resolve(err.code); }
        );
      });
      expect(cCallError).toBe('permission-denied');

      // 2. Private Group Chat between A and B (D is in same family, NOT in group)
      const privGrpId = 'pchat_priv_grp_1';
      await assertSucceeds(
        setDoc(doc(dbA, 'personalChats', privGrpId), {
          id: privGrpId,
          familyId: FAMILY_ID,
          isGroup: true,
          groupName: 'Parents Private',
          createdBy: USER_A,
          participantIds: [USER_A, USER_B],
          unreadCounts: { [USER_A]: 0, [USER_B]: 0 },
          createdAt: now,
          updatedAt: now,
        })
      );

      // Same-family member D CANNOT read or message A&B's private group
      await assertFails(getDoc(doc(dbD, 'personalChats', privGrpId)));
      await assertFails(
        setDoc(doc(dbD, 'personalChats', privGrpId, 'messages', 'msg_d_snoop'), {
          id: 'msg_d_snoop',
          chatId: privGrpId,
          familyId: FAMILY_ID,
          senderId: USER_D_OTHER_FAMILY_MEMBER,
          text: 'Snooping!',
          createdAt: now,
        })
      );

      // Private group call between A and B: D is DENIED even though D is in FAMILY_ID!
      const privCallId = 'call_priv_grp_1';
      await assertSucceeds(
        setDoc(doc(dbA, 'calls', privCallId), {
          id: privCallId,
          familyId: FAMILY_ID,
          chatId: privGrpId,
          chatName: 'Parents Private',
          isGroup: true,
          type: 'video',
          callerId: USER_A,
          callerName: 'Alice',
          calleeIds: [USER_B],
          activeParticipantIds: [USER_A],
          status: 'ringing',
          createdAt: now,
          updatedAt: now,
        })
      );
      await assertFails(getDoc(doc(dbD, 'calls', privCallId)));

      // General Family Room call (`familyId + '_general'`): same-family member D CAN read/join, outsider C CANNOT
      const famRoomCallId = 'call_fam_general_1';
      await assertSucceeds(
        setDoc(doc(dbA, 'calls', famRoomCallId), {
          id: famRoomCallId,
          familyId: FAMILY_ID,
          chatId: `${FAMILY_ID}_general`,
          chatName: 'Alpha Family',
          isGroup: true,
          type: 'audio',
          callerId: USER_A,
          callerName: 'Alice',
          calleeIds: [USER_B, USER_D_OTHER_FAMILY_MEMBER],
          activeParticipantIds: [USER_A],
          status: 'ringing',
          createdAt: now,
          updatedAt: now,
        })
      );
      await assertSucceeds(getDoc(doc(dbD, 'calls', famRoomCallId)));
      await assertFails(getDoc(doc(dbC, 'calls', famRoomCallId)));

      // Wait briefly for authorized listeners to receive snapshots
      await new Promise((r) => setTimeout(r, 150));
      expect(chatsA).toContain(privGrpId);
      expect(incomingCallsB).toContain(privCallId);

      // Non-creator B can leave the private group cleanly via arrayRemove(USER_B)
      await assertSucceeds(
        updateDoc(doc(dbB, 'personalChats', privGrpId), {
          participantIds: arrayRemove(USER_B),
          updatedAt: new Date().toISOString(),
        })
      );

      // Private group chats cannot use familyId: 'direct'
      await assertFails(
        setDoc(doc(dbA, 'personalChats', 'pchat_bad_direct_group'), {
          id: 'pchat_bad_direct_group',
          familyId: 'direct',
          isGroup: true,
          groupName: 'Invalid Direct Group',
          createdBy: USER_A,
          participantIds: [USER_A, USER_B],
          unreadCounts: { [USER_A]: 0, [USER_B]: 0 },
          createdAt: now,
          updatedAt: now,
        })
      );

      unsubChatsA();
      unsubCallsB();
    });
  });

  describe('3. Family Chat Rooms (chatRooms, messages, typing)', () => {
    const FAMILY_B_ID = 'fam_beta_2';
    const ROOM_A_ID = `${FAMILY_ID}_general`;

    beforeEach(async () => {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'families', FAMILY_B_ID), {
          id: FAMILY_B_ID,
          name: 'Beta Family',
          createdBy: USER_C_OUTSIDER,
          status: 'active',
        });
        await setDoc(doc(db, 'familyMembers', `${FAMILY_B_ID}_${USER_C_OUTSIDER}`), {
          id: `${FAMILY_B_ID}_${USER_C_OUTSIDER}`,
          familyId: FAMILY_B_ID,
          userId: USER_C_OUTSIDER,
          role: 'owner',
          status: 'active',
        });
      });
    });

    it('allows authorized family members to create, read, message, react, and type while blocking outsiders and cross-family attacks', async () => {
      const dbA = testEnv.authenticatedContext(USER_A, { email_verified: true }).firestore();
      const dbB = testEnv.authenticatedContext(USER_B, { email_verified: true }).firestore();
      const dbC = testEnv.authenticatedContext(USER_C_OUTSIDER, { email_verified: true }).firestore();
      const dbAnon = testEnv.unauthenticatedContext().firestore();
      const now = new Date().toISOString();

      // Authorized owner A creates family chat room
      await assertSucceeds(
        setDoc(doc(dbA, 'chatRooms', ROOM_A_ID), {
          id: ROOM_A_ID,
          familyId: FAMILY_ID,
          type: 'family',
          name: 'Alpha Chat',
          createdBy: USER_A,
          createdAt: now,
          isGeneral: true,
        })
      );

      // Authorized member B lists family rooms, sends message, writes typing
      const roomsB = await assertSucceeds(
        getDocs(query(collection(dbB, 'chatRooms'), where('familyId', '==', FAMILY_ID)))
      );
      expect(roomsB.size).toBe(1);

      await assertSucceeds(
        setDoc(doc(dbB, 'chatRooms', ROOM_A_ID, 'messages', 'msg_fam_1'), {
          id: 'msg_fam_1',
          chatRoomId: ROOM_A_ID,
          familyId: FAMILY_ID,
          senderId: USER_B,
          senderName: 'Bob',
          text: 'Hello family!',
          createdAt: now,
        })
      );
      await assertSucceeds(
        setDoc(doc(dbB, 'chatRooms', ROOM_A_ID, 'typing', USER_B), {
          userId: USER_B,
          isTyping: true,
          updatedAt: now,
        })
      );

      // User A can react/pin User B's message
      await assertSucceeds(
        updateDoc(doc(dbA, 'chatRooms', ROOM_A_ID, 'messages', 'msg_fam_1'), {
          isPinned: true,
          pinnedBy: USER_A,
          pinnedAt: now,
        })
      );

      // Unauthenticated user CANNOT read chatRooms
      await assertFails(getDoc(doc(dbAnon, 'chatRooms', ROOM_A_ID)));

      // Cross-family outsider C CANNOT create a room claiming Alpha's familyId even with createdBy: USER_C
      await assertFails(
        setDoc(doc(dbC, 'chatRooms', 'room_hijack_alpha'), {
          id: 'room_hijack_alpha',
          familyId: FAMILY_ID,
          type: 'family',
          name: 'Injected Room',
          createdBy: USER_C_OUTSIDER,
          createdAt: now,
        })
      );

      // Cross-family outsider C CANNOT read/list Alpha rooms, messages, or write typing indicators
      await assertFails(getDoc(doc(dbC, 'chatRooms', ROOM_A_ID)));
      await assertFails(
        getDocs(query(collection(dbC, 'chatRooms'), where('familyId', '==', FAMILY_ID)))
      );
      await assertFails(getDocs(collection(dbC, 'chatRooms', ROOM_A_ID, 'messages')));
      await assertFails(
        setDoc(doc(dbC, 'chatRooms', ROOM_A_ID, 'messages', 'msg_intrude'), {
          id: 'msg_intrude',
          chatRoomId: ROOM_A_ID,
          familyId: FAMILY_ID,
          senderId: USER_C_OUTSIDER,
          text: 'Intrusion',
          createdAt: now,
        })
      );
      await assertFails(
        setDoc(doc(dbC, 'chatRooms', ROOM_A_ID, 'typing', USER_C_OUTSIDER), {
          userId: USER_C_OUTSIDER,
          isTyping: true,
          updatedAt: now,
        })
      );

      // Regular member B cannot update/delete room config; admin A cannot move room to another familyId
      await assertFails(updateDoc(doc(dbB, 'chatRooms', ROOM_A_ID), { name: 'Renamed' }));
      await assertFails(updateDoc(doc(dbA, 'chatRooms', ROOM_A_ID), { familyId: FAMILY_B_ID }));

      // Admin A CANNOT rewrite member B's message to arbitrary non-deleted text
      await assertFails(
        updateDoc(doc(dbA, 'chatRooms', ROOM_A_ID, 'messages', 'msg_fam_1'), {
          text: 'Forged text by admin',
          updatedAt: now,
        })
      );

      // Admin A CAN soft-delete member B's message via chatService.deleteMessage moderation payload
      await assertSucceeds(
        updateDoc(doc(dbA, 'chatRooms', ROOM_A_ID, 'messages', 'msg_fam_1'), {
          text: 'This message was deleted.',
          deletedAt: now,
          attachments: null,
          replyTo: null,
          reactions: {},
          updatedAt: now,
        })
      );

      // Regular member B CANNOT forge a 'system' notice
      await assertFails(
        setDoc(doc(dbB, 'chatRooms', ROOM_A_ID, 'messages', 'sys_spoof'), {
          id: 'sys_spoof',
          chatRoomId: ROOM_A_ID,
          senderId: 'system',
          senderName: 'System',
          text: 'Fake system alert',
          type: 'system',
          createdAt: now,
          isSystem: true,
        })
      );

      // Admin A CAN delete messages and write the Clear-for-Everyone system notice
      await assertSucceeds(deleteDoc(doc(dbA, 'chatRooms', ROOM_A_ID, 'messages', 'msg_fam_1')));
      await assertSucceeds(
        setDoc(doc(dbA, 'chatRooms', ROOM_A_ID, 'messages', 'sys_cleared_1'), {
          id: 'sys_cleared_1',
          chatRoomId: ROOM_A_ID,
          senderId: 'system',
          senderName: 'System',
          text: 'Chat was cleared by Alice.',
          type: 'system',
          createdAt: now,
          isSystem: true,
        })
      );
    });
  });

  describe('4. Family Invites & Membership Privilege Escalation Prevention', () => {
    const INVITE_OPEN_CODE = 'FAM-8K4P-29XQ';
    const INVITE_EMAIL_CODE = 'FAM-7M2N-44ZT';
    const USER_E_INVITEE = 'user_eve_invitee_uid';

    it('restricts invite enumeration/creation/mutation and blocks cross-family owner self-promotion', async () => {
      const dbA = testEnv.authenticatedContext(USER_A, { email: 'alice@example.com', email_verified: true }).firestore();
      const dbB = testEnv.authenticatedContext(USER_B, { email: 'bob@example.com', email_verified: true }).firestore();
      const dbC = testEnv.authenticatedContext(USER_C_OUTSIDER, { email: 'charlie@example.com', email_verified: true }).firestore();
      const dbE = testEnv.authenticatedContext(USER_E_INVITEE, { email: 'eve@example.com', email_verified: true }).firestore();
      const now = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 86400000).toISOString();

      // Admin/Owner A creates an open invite keyed by unguessable inviteCode and an email-targeted invite
      await assertSucceeds(
        setDoc(doc(dbA, 'familyInvites', INVITE_OPEN_CODE), {
          id: INVITE_OPEN_CODE,
          familyId: FAMILY_ID,
          familyName: 'Alpha Family',
          invitedBy: USER_A,
          inviteCode: INVITE_OPEN_CODE,
          role: 'member',
          status: 'pending',
          expiresAt,
          createdAt: now,
        })
      );

      await assertSucceeds(
        setDoc(doc(dbA, 'familyInvites', INVITE_EMAIL_CODE), {
          id: INVITE_EMAIL_CODE,
          familyId: FAMILY_ID,
          familyName: 'Alpha Family',
          invitedBy: USER_A,
          inviteCode: INVITE_EMAIL_CODE,
          email: 'eve@example.com',
          role: 'admin',
          status: 'pending',
          expiresAt,
          createdAt: now,
        })
      );

      // Admin A can list familyInvites for FAMILY_ID; Outsider C CANNOT list them
      const invitesA = await assertSucceeds(
        getDocs(query(collection(dbA, 'familyInvites'), where('familyId', '==', FAMILY_ID)))
      );
      expect(invitesA.size).toBe(2);

      await assertFails(
        getDocs(query(collection(dbC, 'familyInvites'), where('familyId', '==', FAMILY_ID)))
      );
      await assertFails(getDocs(collection(dbC, 'familyInvites')));

      // Non-admin member B CANNOT create invites for FAMILY_ID; Outsider C CANNOT create cross-family invites
      await assertFails(
        setDoc(doc(dbB, 'familyInvites', 'FAM-9999-BBBB'), {
          id: 'FAM-9999-BBBB',
          familyId: FAMILY_ID,
          invitedBy: USER_B,
          inviteCode: 'FAM-9999-BBBB',
          role: 'member',
          status: 'pending',
          expiresAt,
          createdAt: now,
        })
      );
      await assertFails(
        setDoc(doc(dbC, 'familyInvites', 'FAM-8888-CCCC'), {
          id: 'FAM-8888-CCCC',
          familyId: FAMILY_ID,
          invitedBy: USER_C_OUTSIDER,
          inviteCode: 'FAM-8888-CCCC',
          role: 'owner',
          status: 'pending',
          expiresAt,
          createdAt: now,
        })
      );

      // Wrong-email Outsider C CANNOT read/accept Eve's email-restricted invite
      await assertFails(getDoc(doc(dbC, 'familyInvites', INVITE_EMAIL_CODE)));
      await assertFails(
        updateDoc(doc(dbC, 'familyInvites', INVITE_EMAIL_CODE), {
          status: 'accepted',
          acceptedBy: USER_C_OUTSIDER,
          updatedAt: now,
        })
      );

      // Secret-code holder D (authenticated, knows exact unguessable doc ID INVITE_OPEN_CODE) CAN getDoc open invite,
      // while CANNOT list collection
      const USER_F_CODE_HOLDER = 'user_frank_holder_uid';
      const dbF = testEnv.authenticatedContext(USER_F_CODE_HOLDER, { email: 'frank@example.com', email_verified: true }).firestore();
      await assertFails(getDocs(collection(dbF, 'familyInvites')));
      const openSnap = await assertSucceeds(getDoc(doc(dbF, 'familyInvites', INVITE_OPEN_CODE)));
      expect(openSnap.data()?.familyId).toBe(FAMILY_ID);

      // CRITICAL: Outsider C CANNOT read Alpha's family doc (contains inviteCode) or self-assign owner in familyMembers!
      await assertFails(getDoc(doc(dbC, 'families', FAMILY_ID)));
      await assertFails(getDocs(collection(dbC, 'families')));
      await assertFails(
        setDoc(doc(dbC, 'familyMembers', `${FAMILY_ID}_${USER_C_OUTSIDER}`), {
          id: `${FAMILY_ID}_${USER_C_OUTSIDER}`,
          familyId: FAMILY_ID,
          userId: USER_C_OUTSIDER,
          role: 'owner',
          status: 'active',
        })
      );
      // Outsider C CANNOT use Eve's email-bound inviteId to join Alpha either
      await assertFails(
        setDoc(doc(dbC, 'familyMembers', `${FAMILY_ID}_${USER_C_OUTSIDER}`), {
          id: `${FAMILY_ID}_${USER_C_OUTSIDER}`,
          familyId: FAMILY_ID,
          userId: USER_C_OUTSIDER,
          role: 'admin',
          status: 'active',
          inviteId: INVITE_EMAIL_CODE,
        })
      );

      // Legitimate invitee Eve CAN look up her targeted invite, join with matching inviteId/role, read family, and mark accepted
      const eveInvSnap = await assertSucceeds(getDoc(doc(dbE, 'familyInvites', INVITE_EMAIL_CODE)));
      expect(eveInvSnap.exists()).toBe(true);

      // Invitee cannot tamper with role/familyId on invite update
      await assertFails(
        updateDoc(doc(dbE, 'familyInvites', INVITE_EMAIL_CODE), {
          role: 'owner',
          status: 'accepted',
          acceptedBy: USER_E_INVITEE,
        })
      );

      // Invitee creates membership using matching inviteId and role ('admin')
      await assertSucceeds(
        setDoc(doc(dbE, 'familyMembers', `${FAMILY_ID}_${USER_E_INVITEE}`), {
          id: `${FAMILY_ID}_${USER_E_INVITEE}`,
          familyId: FAMILY_ID,
          userId: USER_E_INVITEE,
          role: 'admin',
          status: 'active',
          inviteId: INVITE_EMAIL_CODE,
        })
      );
      // Now Eve can read Alpha family doc & mark invite accepted
      await assertSucceeds(getDoc(doc(dbE, 'families', FAMILY_ID)));
      await assertSucceeds(
        updateDoc(doc(dbE, 'familyInvites', INVITE_EMAIL_CODE), {
          status: 'accepted',
          acceptedBy: USER_E_INVITEE,
          updatedAt: now,
        })
      );

      // Admin Eve CANNOT promote anyone (or self) to 'owner'
      await assertFails(
        updateDoc(doc(dbE, 'familyMembers', `${FAMILY_ID}_${USER_B}`), {
          role: 'owner',
          updatedAt: now,
        })
      );
    });
  });

  describe('5. Remaining Collections Audit (Family Subcollections, Chats State, Logs, Notifications, Personal Records, Users)', () => {
    it('enforces access control and privacy boundaries across all remaining collections', async () => {
      const dbA = testEnv.authenticatedContext(USER_A, { email: 'alice@example.com', email_verified: true }).firestore();
      const dbB = testEnv.authenticatedContext(USER_B, { email: 'bob@example.com', email_verified: true }).firestore();
      const dbC = testEnv.authenticatedContext(USER_C_OUTSIDER, { email: 'charlie@example.com', email_verified: true }).firestore();
      const now = new Date().toISOString();

      // 5a. Families subcollections: photoFavorites, memberProfiles, budgets (incl. delete!)
      await assertSucceeds(
        setDoc(doc(dbA, 'families', FAMILY_ID, 'budgets', 'budget_jan'), {
          id: 'budget_jan',
          familyId: FAMILY_ID,
          month: '2026-01',
          limit: 2000,
        })
      );
      await assertSucceeds(deleteDoc(doc(dbA, 'families', FAMILY_ID, 'budgets', 'budget_jan')));

      await assertFails(
        setDoc(doc(dbC, 'families', FAMILY_ID, 'photoFavorites', `${USER_C_OUTSIDER}_p1`), {
          id: `${USER_C_OUTSIDER}_p1`,
          familyId: FAMILY_ID,
          userId: USER_C_OUTSIDER,
          photoId: 'p1',
        })
      );
      await assertFails(
        setDoc(doc(dbC, 'families', FAMILY_ID, 'memberProfiles', `prof_${USER_C_OUTSIDER}`), {
          id: `prof_${USER_C_OUTSIDER}`,
          familyId: FAMILY_ID,
          userId: USER_C_OUTSIDER,
          fullName: 'Intruder',
        })
      );

      // 5b. chatMembers & chatReadStates
      const roomId = `${FAMILY_ID}_general`;
      await assertSucceeds(
        setDoc(doc(dbB, 'chatMembers', `${roomId}_${USER_B}`), {
          id: `${roomId}_${USER_B}`,
          chatRoomId: roomId,
          familyId: FAMILY_ID,
          userId: USER_B,
          joinedAt: now,
          status: 'active',
        })
      );
      await assertFails(
        setDoc(doc(dbC, 'chatMembers', `${roomId}_${USER_C_OUTSIDER}`), {
          id: `${roomId}_${USER_C_OUTSIDER}`,
          chatRoomId: roomId,
          familyId: FAMILY_ID,
          userId: USER_C_OUTSIDER,
          status: 'active',
        })
      );
      await assertFails(getDocs(query(collection(dbC, 'chatMembers'), where('familyId', '==', FAMILY_ID))));

      await assertSucceeds(
        setDoc(doc(dbB, 'chatReadStates', `${roomId}_${USER_B}`), {
          id: `${roomId}_${USER_B}`,
          chatRoomId: roomId,
          familyId: FAMILY_ID,
          userId: USER_B,
          lastReadMessageId: 'msg_1',
          lastReadAt: now,
        })
      );
      await assertFails(
        updateDoc(doc(dbC, 'chatReadStates', `${roomId}_${USER_B}`), {
          userId: USER_B,
          lastReadMessageId: 'tampered',
        })
      );

      // 5c. activityLogs (family-scoped, immutable)
      await assertSucceeds(
        setDoc(doc(dbA, 'activityLogs', 'act_1'), {
          id: 'act_1',
          familyId: FAMILY_ID,
          actorUserId: USER_A,
          actorName: 'Alice',
          action: 'created family',
          entityType: 'family',
          createdAt: now,
        })
      );
      await assertFails(
        setDoc(doc(dbC, 'activityLogs', 'act_spoof'), {
          id: 'act_spoof',
          familyId: FAMILY_ID,
          actorUserId: USER_C_OUTSIDER,
          actorName: 'Charlie',
          action: 'fake log',
          entityType: 'family',
          createdAt: now,
        })
      );
      await assertFails(deleteDoc(doc(dbA, 'activityLogs', 'act_1')));

      // 5d. notifications (recipient-only read, authorized creators only)
      await assertSucceeds(
        setDoc(doc(dbA, 'notifications', 'notif_1'), {
          id: 'notif_1',
          recipientUserId: USER_B,
          familyId: FAMILY_ID,
          type: 'system',
          title: 'Welcome',
          message: 'Hello Bob',
          createdAt: now,
          readAt: null,
        })
      );
      // Recipient B can read & mark readAt, CANNOT tamper title
      await assertSucceeds(updateDoc(doc(dbB, 'notifications', 'notif_1'), { readAt: now }));
      await assertFails(updateDoc(doc(dbB, 'notifications', 'notif_1'), { title: 'Tampered' }));
      // Outsider C CANNOT read Bob's notification or spam Alpha family notifications
      await assertFails(getDoc(doc(dbC, 'notifications', 'notif_1')));
      await assertFails(
        setDoc(doc(dbC, 'notifications', 'notif_spam'), {
          id: 'notif_spam',
          recipientUserId: USER_B,
          familyId: FAMILY_ID,
          type: 'system',
          title: 'Spam',
          message: 'Phish',
          createdAt: now,
        })
      );
      // Personal chat notification allowed ONLY to chat participant (B), blocked for non-participant (C)
      await assertSucceeds(
        setDoc(doc(dbA, 'personalChats', DIRECT_CHAT_AB_ID), {
          id: DIRECT_CHAT_AB_ID,
          familyId: 'direct',
          participantIds: [USER_A, USER_B].sort(),
          unreadCounts: { [USER_A]: 0, [USER_B]: 0 },
          createdAt: now,
          updatedAt: now,
        })
      );
      await assertSucceeds(
        setDoc(doc(dbA, 'notifications', 'notif_pchat_b'), {
          id: 'notif_pchat_b',
          recipientUserId: USER_B,
          familyId: null,
          type: 'new_message',
          relatedEntityType: 'personal_chat',
          relatedEntityId: DIRECT_CHAT_AB_ID,
          title: 'Direct Message',
          message: 'Hi Bob',
          createdAt: now,
        })
      );
      await assertFails(
        setDoc(doc(dbA, 'notifications', 'notif_pchat_c'), {
          id: 'notif_pchat_c',
          recipientUserId: USER_C_OUTSIDER,
          familyId: null,
          type: 'new_message',
          relatedEntityType: 'personal_chat',
          relatedEntityId: DIRECT_CHAT_AB_ID,
          title: 'Spam Non-Participant',
          message: 'Hi Charlie',
          createdAt: now,
        })
      );

      // 5e. familyJoinRequests (requester + targeted admin only)
      // Owner Alice registers her own private profile & exact email lookup index (Option B flow)
      await assertSucceeds(
        setDoc(doc(dbA, 'users', USER_A), {
          id: USER_A,
          name: 'Alice',
          email: 'alice@example.com',
          phone: '+1 555 111 2222',
        })
      );
      await assertSucceeds(
        setDoc(doc(dbA, 'userLookupByEmail', 'alice@example.com'), {
          uid: USER_A,
          displayName: 'Alice',
          avatar: '',
          updatedAt: now,
        })
      );
      await assertSucceeds(
        setDoc(doc(dbB, 'users', USER_B), {
          id: USER_B,
          name: 'Bob',
          email: 'bob@example.com',
        })
      );

      // Outsider Charlie resolves admin email via exact lookup (ForgotCodeModal flow) before sending request
      const aliceLookup = await assertSucceeds(getDoc(doc(dbC, 'userLookupByEmail', 'alice@example.com')));
      expect(aliceLookup.data()?.uid).toBe(USER_A);

      await assertSucceeds(
        setDoc(doc(dbC, 'familyJoinRequests', 'req_1'), {
          id: 'req_1',
          userId: USER_C_OUTSIDER,
          userName: 'Charlie',
          userEmail: 'charlie@example.com',
          familyId: null,
          targetAdminEmail: 'alice@example.com',
          status: 'pending',
          createdAt: now,
        })
      );
      // Outsider C can link a code_request notification referencing own req_1 to matched admin Alice
      await assertSucceeds(
        setDoc(doc(dbC, 'notifications', 'notif_req_1'), {
          id: 'notif_req_1',
          recipientUserId: USER_A,
          type: 'code_request',
          relatedEntityType: 'familyJoinRequest',
          relatedEntityId: 'req_1',
          title: 'Code Request',
          message: 'Need invite',
          createdAt: now,
        })
      );
      // Outsider C CANNOT abuse code_request to notify unrelated Bob when targetAdminEmail is Alice
      await assertFails(
        setDoc(doc(dbC, 'notifications', 'notif_req_spoof'), {
          id: 'notif_req_spoof',
          recipientUserId: USER_B,
          type: 'code_request',
          relatedEntityType: 'familyJoinRequest',
          relatedEntityId: 'req_1',
          title: 'Fake Request Spam',
          message: 'Spoofed recipient',
          createdAt: now,
        })
      );
      // Bob (not targeted admin, req_1 has familyId: null) CANNOT approve req_1; Alice (matched email) CAN
      await assertFails(updateDoc(doc(dbB, 'familyJoinRequests', 'req_1'), { status: 'approved', updatedAt: now }));
      await assertSucceeds(updateDoc(doc(dbA, 'familyJoinRequests', 'req_1'), { status: 'approved', updatedAt: now }));

      // 5f. Strictly private personal records (personalExpenses, personalNotes)
      await assertSucceeds(
        setDoc(doc(dbA, 'personalExpenses', 'pexp_1'), {
          id: 'pexp_1',
          ownerId: USER_A,
          amount: 100,
          createdAt: now,
        })
      );
      await assertFails(getDoc(doc(dbB, 'personalExpenses', 'pexp_1')));
      await assertFails(getDoc(doc(dbC, 'personalExpenses', 'pexp_1')));
    });

    it('blocks all Option A cross-user abuse vectors (dummy-family notifications & calls, removed member resurrection, createdBy hijacks, spoofed familyIds, invalid group chats)', async () => {
      const dbA = testEnv.authenticatedContext(USER_A, { email: 'alice@example.com', email_verified: true }).firestore();
      const dbB = testEnv.authenticatedContext(USER_B, { email: 'bob@example.com', email_verified: true }).firestore();
      const dbC = testEnv.authenticatedContext(USER_C_OUTSIDER, { email: 'charlie@example.com', email_verified: true }).firestore();
      const dbD = testEnv.authenticatedContext(USER_D_OTHER_FAMILY_MEMBER, { email: 'dave@example.com', email_verified: true }).firestore();
      const now = new Date().toISOString();

      // 1. Dummy-family notification phishing blocked; legitimate member_removed notification allowed
      await assertSucceeds(
        setDoc(doc(dbC, 'families', 'fam_attacker'), {
          id: 'fam_attacker',
          name: 'Attacker Family',
          createdBy: USER_C_OUTSIDER,
          status: 'active',
        })
      );
      await assertFails(
        setDoc(doc(dbC, 'notifications', 'notif_phish_1'), {
          id: 'notif_phish_1',
          recipientUserId: USER_B,
          familyId: 'fam_attacker',
          type: 'system',
          title: 'Fake Prize',
          message: 'Click link',
          createdAt: now,
        })
      );
      // Admin A marks D as 'removed' and sends 'member_removed' notification (allowed), then D cannot resurrect self
      await assertSucceeds(
        updateDoc(doc(dbA, 'familyMembers', `${FAMILY_ID}_${USER_D_OTHER_FAMILY_MEMBER}`), {
          status: 'removed',
          updatedAt: now,
        })
      );
      await assertSucceeds(
        setDoc(doc(dbA, 'notifications', 'notif_removed_d'), {
          id: 'notif_removed_d',
          recipientUserId: USER_D_OTHER_FAMILY_MEMBER,
          familyId: FAMILY_ID,
          type: 'member_removed',
          title: 'Removed',
          message: 'Removed from family',
          createdAt: now,
        })
      );
      await assertFails(
        updateDoc(doc(dbD, 'familyMembers', `${FAMILY_ID}_${USER_D_OTHER_FAMILY_MEMBER}`), {
          status: 'active',
          updatedAt: now,
        })
      );
      await assertFails(
        updateDoc(doc(dbD, 'familyMembers', `${FAMILY_ID}_${USER_D_OTHER_FAMILY_MEMBER}`), {
          userName: 'Sneaky Dave',
          updatedAt: now,
        })
      );
      await assertFails(deleteDoc(doc(dbD, 'familyMembers', `${FAMILY_ID}_${USER_D_OTHER_FAMILY_MEMBER}`)));
      await assertFails(getDoc(doc(dbD, 'families', FAMILY_ID)));

      // 2. createdBy / uploadedById / userId / familyId tampering blocked across family subcollections
      await assertSucceeds(
        setDoc(doc(dbA, 'families', FAMILY_ID, 'medicalProfiles', 'med_1'), {
          id: 'med_1',
          familyId: FAMILY_ID,
          memberName: 'Alice',
          createdBy: USER_A,
        })
      );
      await assertFails(
        updateDoc(doc(dbB, 'families', FAMILY_ID, 'medicalProfiles', 'med_1'), {
          createdBy: USER_B,
        })
      );
      await assertFails(deleteDoc(doc(dbB, 'families', FAMILY_ID, 'medicalProfiles', 'med_1')));
      await assertSucceeds(
        setDoc(doc(dbA, 'families', FAMILY_ID, 'medicalProfiles', 'med_1', 'allergies', 'all_1'), {
          id: 'all_1',
          familyId: FAMILY_ID,
          allergen: 'Peanuts',
        })
      );
      await assertFails(
        setDoc(doc(dbB, 'families', FAMILY_ID, 'medicalProfiles', 'med_1', 'allergies', 'all_spoof'), {
          id: 'all_spoof',
          familyId: 'fam_attacker',
          allergen: 'Spoofed',
        })
      );
      await assertSucceeds(deleteDoc(doc(dbA, 'families', FAMILY_ID, 'medicalProfiles', 'med_1', 'allergies', 'all_1')));

      await assertSucceeds(
        setDoc(doc(dbA, 'families', FAMILY_ID, 'bills', 'bill_1'), {
          id: 'bill_1',
          familyId: FAMILY_ID,
          title: 'Electric',
          createdBy: USER_A,
        })
      );
      await assertFails(updateDoc(doc(dbB, 'families', FAMILY_ID, 'bills', 'bill_1'), { createdBy: USER_B }));
      await assertFails(deleteDoc(doc(dbB, 'families', FAMILY_ID, 'bills', 'bill_1')));
      await assertSucceeds(deleteDoc(doc(dbA, 'families', FAMILY_ID, 'bills', 'bill_1')));

      await assertSucceeds(
        setDoc(doc(dbA, 'families', FAMILY_ID, 'documents', 'doc_1'), {
          id: 'doc_1',
          familyId: FAMILY_ID,
          title: 'Passport',
          uploadedById: USER_A,
        })
      );
      await assertFails(updateDoc(doc(dbB, 'families', FAMILY_ID, 'documents', 'doc_1'), { uploadedById: USER_B }));
      await assertFails(deleteDoc(doc(dbB, 'families', FAMILY_ID, 'documents', 'doc_1')));

      await assertSucceeds(
        setDoc(doc(dbB, 'families', FAMILY_ID, 'memberProfiles', `mp_${USER_B}`), {
          id: `mp_${USER_B}`,
          familyId: FAMILY_ID,
          userId: USER_B,
          fullName: 'Bob',
        })
      );
      await assertFails(
        updateDoc(doc(dbB, 'families', FAMILY_ID, 'memberProfiles', `mp_${USER_B}`), {
          userId: USER_A,
        })
      );

      // 3. Calls calleeIds cross-user injection blocked
      await assertFails(
        setDoc(doc(dbC, 'calls', 'call_phish_1'), {
          id: 'call_phish_1',
          familyId: 'fam_attacker',
          chatId: 'pchat_fake',
          isGroup: false,
          type: 'audio',
          callerId: USER_C_OUTSIDER,
          calleeIds: [USER_B],
          activeParticipantIds: [USER_C_OUTSIDER],
          status: 'ringing',
          createdAt: now,
          updatedAt: now,
        })
      );
      await assertFails(
        setDoc(doc(dbA, 'calls', 'call_1on1_outsider'), {
          id: 'call_1on1_outsider',
          familyId: FAMILY_ID,
          chatId: `pchat_${FAMILY_ID}_${USER_A}_${USER_C_OUTSIDER}`,
          isGroup: false,
          type: 'audio',
          callerId: USER_A,
          calleeIds: [USER_C_OUTSIDER],
          activeParticipantIds: [USER_A],
          status: 'ringing',
          createdAt: now,
          updatedAt: now,
        })
      );
      await assertFails(
        setDoc(doc(dbA, 'calls', 'call_general_outsider'), {
          id: 'call_general_outsider',
          familyId: FAMILY_ID,
          chatId: `${FAMILY_ID}_general`,
          isGroup: true,
          type: 'video',
          callerId: USER_A,
          calleeIds: [USER_B, USER_C_OUTSIDER],
          activeParticipantIds: [USER_A],
          status: 'ringing',
          createdAt: now,
          updatedAt: now,
        })
      );

      // 4. personalChats group createdBy & unique participantIds enforcement
      await assertFails(
        setDoc(doc(dbA, 'personalChats', 'pchat_grp_missing_creator'), {
          id: 'pchat_grp_missing_creator',
          familyId: FAMILY_ID,
          isGroup: true,
          groupName: 'No Creator',
          participantIds: [USER_A, USER_B],
          createdAt: now,
          updatedAt: now,
        })
      );
      await assertFails(
        setDoc(doc(dbA, 'personalChats', 'pchat_dup_self'), {
          id: 'pchat_dup_self',
          familyId: FAMILY_ID,
          participantIds: [USER_A, USER_A],
          createdAt: now,
          updatedAt: now,
        })
      );
    });
  });

  describe('6. Option B — Strict /users Privacy, Private Contact Aliases, & Zero-PII Directory/Lookup Indexes', () => {
    it('keeps /users and /users/{uid}/private strictly owner-only while preserving search, contact matching, ForgotCodeModal, and contactAliases', async () => {
      const dbA = testEnv.authenticatedContext(USER_A, { email: 'alice@example.com', email_verified: true }).firestore();
      const dbB = testEnv.authenticatedContext(USER_B, { email: 'bob@example.com', email_verified: true }).firestore();
      const dbC = testEnv.authenticatedContext(USER_C_OUTSIDER, { email: 'charlie@example.com', email_verified: true }).firestore();
      const dbAnon = testEnv.unauthenticatedContext().firestore();
      const now = new Date().toISOString();

      // 1. /users/{uid}: owner can create/read/update private profile (email, phone, lastLoginAt); other users & queries denied!
      await assertSucceeds(
        setDoc(doc(dbA, 'users', USER_A), {
          id: USER_A,
          name: 'Alice Khan',
          email: 'alice@example.com',
          phone: '+1 555 234 5678',
          phoneNormalized: '15552345678',
          status: 'online',
          lastLoginAt: now,
        })
      );
      const aProfileSnap = await assertSucceeds(getDoc(doc(dbA, 'users', USER_A)));
      expect(aProfileSnap.data()?.phoneNormalized).toBe('15552345678');

      // Cross-user get, list, and write on /users are strictly denied
      await assertFails(getDoc(doc(dbB, 'users', USER_A)));
      await assertFails(getDoc(doc(dbC, 'users', USER_A)));
      await assertFails(getDoc(doc(dbAnon, 'users', USER_A)));
      await assertFails(getDocs(collection(dbB, 'users')));
      await assertFails(getDocs(query(collection(dbC, 'users'), where('email', '==', 'alice@example.com'))));
      await assertFails(setDoc(doc(dbB, 'users', USER_A), { id: USER_A, name: 'Hacked Alice' }));
      await assertFails(setDoc(doc(dbB, 'users', USER_B), { id: USER_A, name: 'Spoofed ID' }));

      // 2. /users/{uid}/private/preferences (contactAliases): owner-only read/write
      await assertSucceeds(
        setDoc(doc(dbA, 'users', USER_A, 'private', 'preferences'), {
          contactAliases: { [USER_B]: 'Brother Bob' },
          updatedAt: now,
        })
      );
      const aliasSnapA = await assertSucceeds(getDoc(doc(dbA, 'users', USER_A, 'private', 'preferences')));
      expect(aliasSnapA.data()?.contactAliases?.[USER_B]).toBe('Brother Bob');
      await assertFails(getDoc(doc(dbB, 'users', USER_A, 'private', 'preferences')));
      await assertFails(getDoc(doc(dbC, 'users', USER_A, 'private', 'preferences')));
      await assertFails(
        setDoc(doc(dbB, 'users', USER_A, 'private', 'preferences'), {
          contactAliases: { [USER_C_OUTSIDER]: 'Hijacked' },
        })
      );

      // 3. /userDirectory: allows zero-PII name search with limit <= 30, blocks PII fields & unbounded scans
      await assertSucceeds(
        setDoc(doc(dbA, 'userDirectory', USER_A), {
          id: USER_A,
          name: 'Alice Khan',
          nameLower: 'alice khan',
          avatar: '',
          updatedAt: now,
        })
      );
      await assertFails(
        setDoc(doc(dbA, 'userDirectory', USER_A), {
          id: USER_A,
          name: 'Alice Khan',
          nameLower: 'alice khan',
          email: 'alice@example.com',
          updatedAt: now,
        })
      );
      await assertFails(setDoc(doc(dbC, 'userDirectory', USER_A), { id: USER_A, name: 'Evil', nameLower: 'evil' }));

      const dirHitsB = await assertSucceeds(
        getDocs(
          query(
            collection(dbB, 'userDirectory'),
            where('nameLower', '>=', 'alice'),
            where('nameLower', '<=', 'alice\uf8ff'),
            limit(25)
          )
        )
      );
      expect(dirHitsB.size).toBe(1);
      expect(dirHitsB.docs[0].data().email).toBeUndefined();
      // Unbounded or limit > 30 list queries on userDirectory are denied
      await assertFails(getDocs(collection(dbC, 'userDirectory')));
      await assertFails(getDocs(query(collection(dbC, 'userDirectory'), limit(31))));

      // 4. /userLookupByEmail: exact getDoc allowed, collection list blocked, email ownership verified
      await assertSucceeds(
        setDoc(doc(dbA, 'userLookupByEmail', 'alice@example.com'), {
          uid: USER_A,
          displayName: 'Alice Khan',
          avatar: '',
          updatedAt: now,
        })
      );
      await assertFails(
        setDoc(doc(dbC, 'userLookupByEmail', 'alice@example.com'), {
          uid: USER_C_OUTSIDER,
          displayName: 'Hijacked',
          avatar: '',
          updatedAt: now,
        })
      );
      await assertFails(
        setDoc(doc(dbA, 'userLookupByEmail', 'alice@example.com'), {
          uid: USER_A,
          displayName: 'Alice',
          phone: '15552345678',
        })
      );
      const emailHitB = await assertSucceeds(getDoc(doc(dbB, 'userLookupByEmail', 'alice@example.com')));
      expect(emailHitB.data()?.uid).toBe(USER_A);
      await assertFails(getDocs(collection(dbC, 'userLookupByEmail')));

      // 5. /userLookupByPhone: exact getDoc allowed, collection list blocked, hijacking & non-digit keys blocked
      await assertSucceeds(
        setDoc(doc(dbA, 'userLookupByPhone', '15552345678'), {
          uid: USER_A,
          displayName: 'Alice Khan',
          avatar: '',
          updatedAt: now,
        })
      );
      await assertSucceeds(
        setDoc(doc(dbA, 'userLookupByPhone', '5552345678'), {
          uid: USER_A,
          displayName: 'Alice Khan',
          avatar: '',
          updatedAt: now,
        })
      );
      await assertFails(
        setDoc(doc(dbA, 'userLookupByPhone', 'not-digits'), {
          uid: USER_A,
          displayName: 'Alice Khan',
        })
      );
      await assertFails(
        setDoc(doc(dbC, 'userLookupByPhone', '15552345678'), {
          uid: USER_C_OUTSIDER,
          displayName: 'Hijacked Phone',
        })
      );
      await assertFails(deleteDoc(doc(dbC, 'userLookupByPhone', '15552345678')));
      const phoneHitB = await assertSucceeds(getDoc(doc(dbB, 'userLookupByPhone', '5552345678')));
      expect(phoneHitB.data()?.uid).toBe(USER_A);
      await assertFails(getDocs(collection(dbC, 'userLookupByPhone')));
    });
  });
});

