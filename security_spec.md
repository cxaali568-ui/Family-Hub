# Security Specification — Personal Chats & Real-Time Calls

## 1. Data Invariants

1. **Personal Chat Access (`personalChats/{chatId}`)**:
   - Every personal chat (1:1 or private group) MUST have `id == chatId`, a non-empty `familyId` (either a valid family ID or `'direct'`), and a bounded `participantIds` list (`2..50` UIDs).
   - Only authenticated users whose `request.auth.uid` is present in `participantIds` can `get`, `list`, `create`, or `update` that `personalChats/{chatId}` document.
   - For family-scoped chats (`familyId != 'direct'`), the creator MUST be an active member of `familyId` (`isFamilyMember(familyId)`).
   - `id`, `familyId`, `createdAt`, `createdBy`, `isGroup` are immutable after creation; in 1:1 chats `participantIds` is strictly immutable.

2. **Personal Chat Subcollections (`messages`, `typing`)**:
   - Access to `/personalChats/{chatId}/messages/{messageId}` and `/personalChats/{chatId}/typing/{userId}` MUST verify parent membership (`isPersonalChatParticipant(chatId)` via `exists()` + `get()` on `/personalChats/{chatId}`).
   - Message creation MUST enforce `senderId == request.auth.uid` and `chatId == chatId`.
   - Message text edits / delete-for-everyone are restricted to the original `senderId`; other participants may only update `readBy`, `readAt`, `status`, or `deletedFor`.
   - Typing/presence document writes MUST enforce `request.auth.uid == userId` AND `isPersonalChatParticipant(chatId)`.

3. **Call Sessions & WebRTC Signaling (`calls/{callId}` & subcollections)**:
   - Incoming calls query `where('calleeIds', 'array-contains', uid)` MUST evaluate cleanly against `allow list` (`request.auth.uid in resource.data.calleeIds || resource.data.callerId == request.auth.uid`) and reject any query not scoped to `request.auth.uid`.
   - Call creation MUST enforce `callerId == request.auth.uid`, `id == callId`, `activeParticipantIds == [request.auth.uid]`, `calleeIds` bounded (`1..50` and excluding caller), `status in ['ringing', 'active']`, and authorization against `familyId` (`isFamilyMember(familyId)`) or an existing `personalChats/{chatId}` where the caller is a participant.
   - Private 1:1 and private group calls (`chatId != familyId + '_general'`) are strictly restricted to call participants (`callerId`, `calleeIds`, `activeParticipantIds`). Only general family group room calls (`isGroup == true && chatId == familyId + '_general'`) allow any active member of `familyId` to read/join.
   - Once a call reaches a terminal status (`ended`, `declined`, `missed`), further updates are rejected.
   - ICE `candidates` enforce `senderId == request.auth.uid`; group mesh `peers/{peerId}` enforces `canAccessCallDoc(callId)` AND that `request.auth.uid` is one of the two peer endpoints in `peerId`.

## 2. The "Dirty Dozen" Payloads

1. **Unauthenticated List Query on `personalChats`**: Unauthenticated user runs `where('participantIds', 'array-contains', 'userA')` -> `PERMISSION_DENIED`.
2. **Cross-User Personal Chat List Scraping**: User C queries `personalChats` with `where('participantIds', 'array-contains', 'userA')` -> `PERMISSION_DENIED`.
3. **Unauthorized Direct Read of Private Chat**: User C calls `getDoc` on User A & User B's `personalChats/{chatId}` -> `PERMISSION_DENIED`.
4. **Shadow Chat Injection into Another Family**: User C creates `personalChats` with `familyId: 'famAB'` (where C is not a member) and `participantIds: ['userC', 'userA']` -> `PERMISSION_DENIED`.
5. **Fake Message Injection into Private Chat (`||` bypass test)**: User C attempts `setDoc` on `personalChats/{chatAB}/messages/{msgId}` with `senderId: 'userC'` -> `PERMISSION_DENIED`.
6. **Sender Impersonation in Message**: User A tries to write a message inside `chatAB` with `senderId: 'userB'` -> `PERMISSION_DENIED`.
7. **Unauthorized Typing Presence Snooping/Write**: User C reads or writes `personalChats/{chatAB}/typing/userC` -> `PERMISSION_DENIED`.
8. **Cross-User Incoming Calls List Scraping**: User C queries `calls` with `where('calleeIds', 'array-contains', 'userA')` -> `PERMISSION_DENIED`.
9. **Unauthorized Call Creation Spoofing `callerId` or External Family**: User C attempts `createCall` with `callerId: 'userA'` or `familyId: 'famAB'` -> `PERMISSION_DENIED`.
10. **Non-Participant Family Member Snooping on Private 1:1 Call**: User D (who IS in `famAB`, but NOT in 1:1 call between A and B) tries `getDoc` / `updateDoc` / reading `candidates` on A & B's private 1:1 call -> `PERMISSION_DENIED`.
11. **ICE Candidate Sender Spoofing**: User B writes an ICE candidate into `calls/{callAB}/candidates/{candId}` with `senderId: 'userA'` -> `PERMISSION_DENIED`.
12. **Terminal State Resurrection & Shadow Field Poisoning**: User A tries to update an `'ended'` call back to `'active'`, or adds `{ isAdmin: true }` shadow field on `personalChats` or `calls` -> `PERMISSION_DENIED`.
