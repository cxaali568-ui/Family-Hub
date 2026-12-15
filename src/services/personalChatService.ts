import {
  collection,
  doc,
  setDoc,
  getDoc,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  Timestamp,
  getDocs,
  where,
  writeBatch,
  increment,
  arrayUnion,
  arrayRemove,
} from 'firebase/firestore';
import {
  ref,
  uploadBytesResumable,
  getDownloadURL,
} from 'firebase/storage';
import { auth, db, storage, waitForAuthReady } from '../lib/firebase';
import {
  assertFirestoreDocSizeSafe,
  fileToSafeDataUrl,
} from '../utils/mediaUploadSafety';
import {
  PersonalChat,
  PersonalMessage,
  PersonalChatParticipant,
  Attachment,
  User,
  AppNotification,
  ChatItemPreference,
} from '../types';

/**
 * Recursively removes any undefined values from an object to ensure
 * Firestore operations never fail with "Unsupported field value: undefined".
 * Preserves FieldValue instances (increment, serverTimestamp, arrayUnion, etc.) unmodified.
 */
function sanitizeFirestorePayload<T extends Record<string, any>>(obj: T): T {
  if (!obj || typeof obj !== 'object') return obj;
  const clean: Record<string, any> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined) {
      if (
        val !== null &&
        typeof val === 'object' &&
        !Array.isArray(val) &&
        !(val instanceof Date) &&
        !(val instanceof Timestamp) &&
        !('_methodName' in (val as any)) &&
        !(val.constructor && val.constructor.name && (val.constructor.name.includes('FieldValue') || val.constructor.name.includes('Transform')))
      ) {
        clean[key] = sanitizeFirestorePayload(val);
      } else {
        clean[key] = val;
      }
    }
  }
  return clean as T;
}

class PersonalChatService {
  /**
   * Deterministically computes the unique personal chat ID between two family members.
   * Guarantees that only ONE conversation can ever exist between any pair of users in a family.
   */
  getPersonalChatId(familyId: string, userAId: string, userBId: string): string {
    const sorted = [userAId, userBId].sort();
    return `pchat_${familyId}_${sorted[0]}_${sorted[1]}`;
  }

  /**
   * Ensures a personalChats/{chatId} parent document exists in Firestore before attaching
   * subcollection listeners (messages, typing), preventing Missing/Insufficient Permissions race conditions.
   */
  async ensureParentChatDocReady(chat: PersonalChat, currentUser: User): Promise<void> {
    if (!chat?.id) return;
    try {
      const fbUser = await waitForAuthReady();
      const myUid = fbUser?.uid;
      if (!myUid) return;

      const chatDocRef = doc(db, 'personalChats', chat.id);
      const snap = await getDoc(chatDocRef);
      if (snap.exists()) return;

      const participantIds = Array.from(
        new Set([...(chat.participantIds || []), myUid].filter(Boolean))
      ).sort();
      if (participantIds.length < 2) return;
      const now = new Date().toISOString();

      await setDoc(
        chatDocRef,
        sanitizeFirestorePayload({
          id: chat.id,
          familyId: chat.familyId || 'direct',
          ...(chat.isGroup
            ? {
                isGroup: true,
                groupName: chat.groupName || 'Private Group',
                createdBy: chat.createdBy || myUid,
              }
            : {}),
          ...(chat.isDirectExternal ? { isDirectExternal: true } : {}),
          participantIds,
          participantDetails: chat.participantDetails || {
            [myUid]: {
              id: myUid,
              name: currentUser.name || currentUser.fullName || 'You',
              avatar: currentUser.avatar || currentUser.profileImage || '',
              email: currentUser.email || '',
              role: currentUser.roleInFamily || 'Member',
            },
          },
          unreadCounts: chat.unreadCounts || { [myUid]: 0 },
          createdAt: chat.createdAt || now,
          updatedAt: now,
        }),
        { merge: true }
      );
    } catch (err) {
      console.warn('ensureParentChatDocReady notice:', err);
    }
  }

  /**
   * Ensures the personal chat room document exists in Firestore.
   * Supports both same-family members and external FamilyHub contacts found via phone/email.
   */
  async ensurePersonalChatExists(params: {
    familyId: string;
    currentUser: User;
    otherMember: {
      id: string;
      name: string;
      avatar?: string;
      email?: string;
      phone?: string;
      role?: string;
    };
    isDirectExternal?: boolean;
  }): Promise<PersonalChat> {
    const { familyId, currentUser, otherMember, isDirectExternal } = params;
    const fbUser = await waitForAuthReady();
    const myUid = fbUser?.uid || currentUser.id;
    const effectiveFamilyId = isDirectExternal ? 'direct' : familyId;
    const chatId = this.getPersonalChatId(effectiveFamilyId, myUid, otherMember.id);
    const chatDocRef = doc(db, 'personalChats', chatId);

    const buildParticipantDetails = (existing?: Record<string, PersonalChatParticipant>) => ({
      ...(existing || {}),
      [myUid]: {
        id: myUid,
        name: currentUser.name || currentUser.fullName || 'Family Member',
        avatar: currentUser.avatar || currentUser.profileImage || '',
        email: currentUser.email || '',
        role: currentUser.roleInFamily || 'Member',
      },
      [otherMember.id]: {
        id: otherMember.id,
        name: otherMember.name || 'FamilyHub User',
        avatar: otherMember.avatar || '',
        email: otherMember.email || '',
        role: otherMember.role || 'Member',
      },
    });

    try {
      const snap = await getDoc(chatDocRef);
      if (snap.exists()) {
        const existingData = snap.data() as PersonalChat;
        const updatedDetails = buildParticipantDetails(existingData.participantDetails);

        await updateDoc(chatDocRef, {
          participantDetails: sanitizeFirestorePayload(updatedDetails),
          updatedAt: new Date().toISOString(),
        }).catch(() => {});

        return {
          ...existingData,
          id: snap.id,
          participantDetails: updatedDetails,
        };
      }

      const now = new Date().toISOString();
      const newChat: PersonalChat = {
        id: chatId,
        familyId: effectiveFamilyId,
        ...(isDirectExternal ? { isDirectExternal: true } : {}),
        participantIds: [myUid, otherMember.id].sort(),
        participantDetails: buildParticipantDetails(),
        unreadCounts: {
          [myUid]: 0,
          [otherMember.id]: 0,
        },
        createdAt: now,
        updatedAt: now,
      };

      await setDoc(chatDocRef, sanitizeFirestorePayload(newChat));
      return newChat;
    } catch (err: any) {
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        console.error('Failed to ensure personal chat exists in Firestore:', err);
        throw err;
      }
      return {
        id: chatId,
        familyId: effectiveFamilyId,
        ...(isDirectExternal ? { isDirectExternal: true } : {}),
        participantIds: [myUid, otherMember.id].sort(),
        participantDetails: buildParticipantDetails(),
        unreadCounts: { [myUid]: 0, [otherMember.id]: 0 },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }
  }

  /**
   * Creates a new Private Group Chat with selected family members.
   */
  async createPersonalGroup(params: {
    familyId: string;
    groupName: string;
    currentUser: User;
    selectedMembers: Array<{ id: string; name: string; avatar?: string; email?: string; role?: string }>;
  }): Promise<PersonalChat> {
    const { familyId, groupName, currentUser, selectedMembers } = params;
    const fbUser = await waitForAuthReady();
    const creatorId = fbUser?.uid || currentUser.id;
    const groupDocRef = doc(collection(db, 'personalChats'));
    const chatId = groupDocRef.id;
    const now = new Date().toISOString();

    const participantIdsSet = new Set<string>([creatorId]);
    const participantDetails: Record<string, PersonalChatParticipant> = {
      [creatorId]: {
        id: creatorId,
        name: currentUser.name || currentUser.fullName || 'You',
        avatar: currentUser.avatar || currentUser.profileImage || '',
        email: currentUser.email || '',
        role: currentUser.roleInFamily || 'Member',
      },
    };
    const unreadCounts: Record<string, number> = { [creatorId]: 0 };

    selectedMembers.forEach((m) => {
      if (m.id && m.id !== creatorId) {
        participantIdsSet.add(m.id);
        participantDetails[m.id] = {
          id: m.id,
          name: m.name || 'Family Member',
          avatar: m.avatar || '',
          email: m.email || '',
          role: m.role || 'Member',
        };
        unreadCounts[m.id] = 0;
      }
    });

    const newGroup: PersonalChat = {
      id: chatId,
      familyId,
      isGroup: true,
      groupName: groupName.trim() || 'Private Group',
      createdBy: creatorId,
      participantIds: Array.from(participantIdsSet),
      participantDetails,
      unreadCounts,
      lastMessage: `Group "${groupName.trim() || 'Private Group'}" created`,
      lastMessageAt: now,
      lastMessageSenderId: creatorId,
      lastMessageType: 'text',
      createdAt: now,
      updatedAt: now,
    };

    await setDoc(groupDocRef, sanitizeFirestorePayload(newGroup));
    return newGroup;
  }

  /**
   * Renames a personal group chat.
   */
  async renamePersonalGroup(chatId: string, newName: string): Promise<void> {
    if (!chatId || !newName.trim()) return;
    const chatDocRef = doc(db, 'personalChats', chatId);
    await updateDoc(chatDocRef, {
      groupName: newName.trim(),
      updatedAt: new Date().toISOString(),
    });
  }

  /**
   * Deletes a personal chat / group (or leaves group if participant).
   */
  async deleteOrLeavePersonalChat(params: {
    chatId: string;
    currentUserId: string;
    isGroup?: boolean;
    createdBy?: string;
  }): Promise<void> {
    const { chatId, currentUserId, isGroup, createdBy } = params;
    const uid = auth.currentUser?.uid || currentUserId;
    if (!chatId || !uid) return;

    try {
      localStorage.removeItem(`familyhub_pchat_${chatId}`);
      localStorage.removeItem(`familyhub_pchat_cleared_${chatId}_${uid}`);
      if (currentUserId && currentUserId !== uid) {
        localStorage.removeItem(`familyhub_pchat_cleared_${chatId}_${currentUserId}`);
      }
    } catch {}

    const chatDocRef = doc(db, 'personalChats', chatId);
    try {
      if (!isGroup || createdBy === uid || createdBy === currentUserId || !createdBy) {
        // Delete messages first in batch, then parent chat doc
        const messagesCol = collection(db, 'personalChats', chatId, 'messages');
        const snap = await getDocs(query(messagesCol, limit(500)));
        if (!snap.empty) {
          const batch = writeBatch(db);
          snap.docs.forEach((d) => batch.delete(d.ref));
          await batch.commit();
        }
        await deleteDoc(chatDocRef);
      } else {
        // Non-creator member leaves the group
        await updateDoc(chatDocRef, {
          participantIds: arrayRemove(uid),
          updatedAt: new Date().toISOString(),
        });
      }
    } catch (err) {
      console.warn('Could not remove/leave personal chat:', err);
      throw err;
    }
  }

  /**
   * Real-time subscription to all personal chats for the current user in this family.
   * Single-field index on `participantIds` array-contains ensures zero composite index issues.
   */
  subscribeUserPersonalChats(
    familyId: string,
    currentUserId: string,
    callback: (chats: PersonalChat[]) => void,
    onError?: (err: Error) => void
  ): () => void {
    const authUid = auth.currentUser?.uid;
    if (!authUid || !currentUserId || !familyId) {
      callback([]);
      return () => {};
    }

    const q = query(
      collection(db, 'personalChats'),
      where('participantIds', 'array-contains', authUid)
    );

    return onSnapshot(
      q,
      (snapshot) => {
        const chats: PersonalChat[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as PersonalChat;
          if (
            data.familyId === familyId ||
            data.familyId === 'direct' ||
            data.isDirectExternal === true
          ) {
            chats.push({
              ...data,
              id: docSnap.id,
            });
          }
        });

        // Sort descending by last message timestamp (most recent first)
        chats.sort((a, b) => {
          const timeA = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : new Date(a.createdAt).getTime();
          const timeB = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : new Date(b.createdAt).getTime();
          return timeB - timeA;
        });

        callback(chats);
      },
      (err) => {
        console.warn("Error subscribing to personal chats:", err);
        if (onError) onError(err);
      }
    );
  }

  /**
   * Real-time subscription to messages inside a specific personal 1:1 chat with pagination.
   */
  /**
   * Real-time subscription to messages inside a specific personal 1:1 chat with pagination & offline caching.
   */
  subscribePersonalMessages(
    chatId: string,
    messageLimit: number,
    callback: (messages: PersonalMessage[]) => void,
    onError?: (err: Error) => void
  ): () => void {
    if (!chatId) {
      callback([]);
      return () => {};
    }

    // Immediately deliver cached messages from localStorage if available
    try {
      const cached = localStorage.getItem(`familyhub_pchat_${chatId}`);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          callback(parsed);
        }
      }
    } catch {}

    const messagesCol = collection(db, 'personalChats', chatId, 'messages');
    const q = query(messagesCol, orderBy('createdAt', 'desc'), limit(messageLimit));

    return onSnapshot(
      q,
      (snapshot) => {
        const list: PersonalMessage[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          let createdAtStr = new Date().toISOString();
          if (data.createdAt) {
            if (data.createdAt instanceof Timestamp) {
              createdAtStr = data.createdAt.toDate().toISOString();
            } else if (typeof data.createdAt === 'string') {
              createdAtStr = data.createdAt;
            } else if (typeof data.createdAt.toDate === 'function') {
              createdAtStr = data.createdAt.toDate().toISOString();
            }
          }

          list.push({
            id: docSnap.id,
            chatId: data.chatId || chatId,
            familyId: data.familyId,
            senderId: data.senderId,
            senderName: data.senderName,
            senderAvatar: data.senderAvatar || '',
            recipientId: data.recipientId,
            text: data.text || '',
            type: data.type || 'text',
            attachments: Array.isArray(data.attachments) ? data.attachments : [],
            createdAt: createdAtStr,
            editedAt: data.editedAt || undefined,
            deletedAt: data.deletedAt || undefined,
            deletedFor: Array.isArray(data.deletedFor) ? data.deletedFor : [],
            readAt: data.readAt || null,
            readBy: data.readBy || [data.senderId],
            status: data.status || (data.readBy?.length > 1 ? 'read' : 'sent'),
          });
        });

        // Sort chronologically ascending (oldest to newest) for chat stream
        list.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

        // Cache latest list in localStorage
        try {
          localStorage.setItem(`familyhub_pchat_${chatId}`, JSON.stringify(list));
        } catch {}

        callback(list);
      },
      (err) => {
        console.warn("Personal chat firestore subscription fallback:", err);
        // Fallback to cached messages
        try {
          const cached = localStorage.getItem(`familyhub_pchat_${chatId}`);
          if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed)) callback(parsed);
          }
        } catch {}
        if (onError) onError(err);
      }
    );
  }

  /**
   * Sends a private one-to-one message to Firestore.
   */
  async sendPersonalMessage(params: {
    chatId: string;
    familyId: string;
    sender: User;
    recipient: {
      id: string;
      name: string;
    };
    participantIds?: string[];
    text: string;
    attachments?: Attachment[];
    type?: 'text' | 'image' | 'voice' | 'file';
  }): Promise<string> {
    const { chatId, familyId, sender, recipient, text, attachments } = params;
    const fbUser = await waitForAuthReady();
    const senderId = fbUser?.uid || sender.id;
    const messagesCol = collection(db, 'personalChats', chatId, 'messages');
    const newDocRef = doc(messagesCol);
    const messageId = newDocRef.id;

    const messageType =
      params.type ||
      (attachments?.length
        ? attachments[0].fileType === 'image'
          ? 'image'
          : attachments[0].fileType === 'audio'
          ? 'voice'
          : 'file'
        : 'text');
    const now = new Date().toISOString();

    const cleanAttachments = (attachments || []).map((att) => ({
      id: att.id || `att-${Date.now()}`,
      fileName: att.fileName || 'Attachment',
      fileType: att.fileType || 'file',
      fileSize: typeof att.fileSize === 'number' ? att.fileSize : 0,
      url: att.url || '',
      previewUrl: att.previewUrl || att.url || '',
      ...(att.stickerMeta ? { stickerMeta: att.stickerMeta } : {}),
      ...(att.viewOnce ? { viewOnce: true } : {}),
    }));

    const recipientId = recipient.id;
    const baseParticipants =
      params.participantIds && params.participantIds.length > 0
        ? params.participantIds
        : [senderId, recipientId].filter((id) => Boolean(id) && id !== 'group');
    const participantIds = Array.from(new Set([...baseParticipants, senderId])).sort();

    const firstAtt = attachments?.[0];
    const summaryText = text.trim()
      ? text.trim()
      : firstAtt?.fileType === 'sticker'
      ? `🎭 ${firstAtt.stickerMeta?.caption || 'Sticker'}`
      : firstAtt?.fileType === 'video'
      ? '🎥 Video'
      : messageType === 'image'
      ? '📷 Photo'
      : messageType === 'voice'
      ? '🎤 Voice message'
      : '📎 File attachment';

    const chatDocRef = doc(db, 'personalChats', chatId);

    // Ensure parent conversation document exists before writing message subcollection
    const unreadInit: Record<string, number> = { [senderId]: 0 };
    participantIds.forEach((pid) => {
      if (pid !== senderId && pid !== 'group') {
        unreadInit[pid] = 1;
      }
    });

    const newMsgData: Record<string, any> = {
      id: messageId,
      chatId,
      familyId: familyId || 'direct',
      participantIds,
      senderId,
      senderName: sender.name || sender.fullName || 'Family Member',
      senderAvatar: sender.avatar || sender.profileImage || '',
      recipientId,
      text: text ? text.trim() : '',
      type: messageType,
      createdAt: now,
      readBy: [senderId],
      status: 'sent',
    };

    if (cleanAttachments.length > 0) {
      newMsgData.attachments = cleanAttachments;
    }

    const cleanMsgPayload = sanitizeFirestorePayload(newMsgData);

    // 1. Update or bootstrap parent conversation summary document
    try {
      const updatePayload: Record<string, any> = {
        lastMessage: summaryText,
        lastMessageAt: now,
        lastMessageSenderId: senderId,
        lastMessageType: messageType,
        [`unreadCounts.${senderId}`]: 0,
        updatedAt: now,
      };
      participantIds.forEach((pid) => {
        if (pid !== senderId && pid !== 'group') {
          updatePayload[`unreadCounts.${pid}`] = increment(1);
        }
      });
      await updateDoc(chatDocRef, updatePayload);
    } catch {
      await setDoc(
        chatDocRef,
        sanitizeFirestorePayload({
          id: chatId,
          familyId: familyId || 'direct',
          participantIds,
          lastMessage: summaryText,
          lastMessageAt: now,
          lastMessageSenderId: senderId,
          lastMessageType: messageType,
          unreadCounts: unreadInit,
          participantDetails: {
            [senderId]: {
              id: senderId,
              name: sender.name || sender.fullName || 'You',
              avatar: sender.avatar || sender.profileImage || '',
            },
            ...(recipientId && recipientId !== 'group'
              ? {
                  [recipientId]: {
                    id: recipientId,
                    name: recipient.name || 'Family Member',
                    avatar: '',
                  },
                }
              : {}),
          },
          createdAt: now,
          updatedAt: now,
        }),
        { merge: true }
      );
    }

    assertFirestoreDocSizeSafe(cleanMsgPayload);

    // 2. Commit message document to Firestore (surface errors if online rather than silently faking!)
    try {
      await setDoc(newDocRef, cleanMsgPayload);
    } catch (setErr) {
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        throw setErr;
      }
    }

    // Cache locally for instant reload
    try {
      const cacheKey = `familyhub_pchat_${chatId}`;
      const existing = localStorage.getItem(cacheKey);
      const list = existing ? JSON.parse(existing) : [];
      if (Array.isArray(list)) {
        list.push({
          ...cleanMsgPayload,
          attachments: cleanAttachments,
        });
        localStorage.setItem(cacheKey, JSON.stringify(list));
      }
    } catch {}

    // Trigger in-app notifications for recipient(s) asynchronously (supports both 1:1 & personal groups)
    const notifyTargets = participantIds.filter((pid) => pid && pid !== senderId && pid !== 'group');
    notifyTargets.forEach((targetUid) => {
      this.sendPersonalMessageNotification({
        familyId,
        chatId,
        sender,
        recipientId: targetUid,
        previewText: summaryText,
      });
    });

    return messageId;
  }

  /**
   * Marks unread messages in a personal or private group chat as read by current user.
   */
  async markChatAsRead(chatId: string, currentUserId: string): Promise<void> {
    const uid = auth.currentUser?.uid || currentUserId;
    if (!chatId || !uid) return;
    try {
      const chatDocRef = doc(db, 'personalChats', chatId);
      await updateDoc(chatDocRef, {
        [`unreadCounts.${uid}`]: 0,
      }).catch(() => {});

      // Single-field query (no composite index needed) + works for both 1:1 and group chats
      const messagesCol = collection(db, 'personalChats', chatId, 'messages');
      const unreadQ = query(
        messagesCol,
        where('status', '==', 'sent'),
        limit(50)
      );

      const snap = await getDocs(unreadQ);
      const toMark = snap.docs.filter((d) => {
        const data = d.data();
        const readBy: string[] = Array.isArray(data.readBy) ? data.readBy : [];
        return data.senderId !== uid && !readBy.includes(uid);
      });

      if (toMark.length > 0) {
        const batch = writeBatch(db);
        const now = new Date().toISOString();
        toMark.forEach((d) => {
          batch.update(d.ref, {
            status: 'read',
            readAt: now,
            readBy: arrayUnion(uid),
          });
        });
        await batch.commit();
      }
    } catch (err) {
      console.warn("Could not mark personal chat as read:", err);
    }
  }

  /**
   * Uploads file attachment for personal chat with progress and resilient fallback.
   */
  async uploadPersonalFile(params: {
    familyId: string;
    chatId: string;
    file: File;
    onProgress?: (percent: number) => void;
  }): Promise<Attachment> {
    const { familyId, chatId, file, onProgress } = params;
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const isImage = file.type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext);
    const isVideo = file.type.startsWith('video/') || ['mp4', 'webm', 'mov', 'm4v', 'mkv'].includes(ext);
    const fileType: Attachment['fileType'] = isImage ? 'image' : isVideo ? 'video' : 'document';
    const cleanFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `families/${familyId}/personalChats/${chatId}/${Date.now()}_${cleanFileName}`;
    const storageRef = ref(storage, storagePath);

    return new Promise((resolve, reject) => {
      const uploadTask = uploadBytesResumable(storageRef, file, {
        contentType: file.type || undefined,
      });

      uploadTask.on(
        'state_changed',
        (snapshot) => {
          if (snapshot.totalBytes > 0) {
            const progress = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
            if (onProgress) onProgress(progress);
          }
        },
        async (error) => {
          console.warn('Personal chat storage upload error, trying compressed safe fallback:', error);
          const safeDataUrl = await fileToSafeDataUrl(file);
          if (safeDataUrl) {
            resolve({
              id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              fileName: file.name,
              fileType,
              fileSize: file.size,
              url: safeDataUrl,
              previewUrl: isImage ? safeDataUrl : '',
            });
            return;
          }
          reject(new Error(`Could not upload "${file.name}". Check your network and tap Retry.`));
        },
        async () => {
          try {
            const downloadUrl = await getDownloadURL(uploadTask.snapshot.ref);
            resolve({
              id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              fileName: file.name,
              fileType,
              fileSize: file.size,
              url: downloadUrl,
              previewUrl: isImage ? downloadUrl : '',
            });
          } catch (err) {
            reject(err);
          }
        }
      );
    });
  }

  /**
   * Uploads voice note recording for personal chat with progress and resilient fallback.
   */
  async uploadPersonalVoice(params: {
    familyId: string;
    chatId: string;
    blob: Blob;
    durationSeconds: number;
    onProgress?: (percent: number) => void;
  }): Promise<Attachment> {
    const { familyId, chatId, blob, durationSeconds, onProgress } = params;
    const rawType = (blob.type || 'audio/webm').toLowerCase();
    const cleanContentType = rawType.split(';')[0].trim() || 'audio/webm';
    const ext =
      rawType.includes('mp4') || rawType.includes('m4a')
        ? 'm4a'
        : rawType.includes('ogg')
        ? 'ogg'
        : rawType.includes('aac')
        ? 'aac'
        : rawType.includes('mpeg') || rawType.includes('mp3')
        ? 'mp3'
        : 'webm';
    const fileName = `Voice Note (${Math.max(1, Math.round(durationSeconds))}s).${ext}`;
    const storagePath = `families/${familyId}/personalChats/${chatId}/voice_${Date.now()}.${ext}`;
    const storageRef = ref(storage, storagePath);

    return new Promise((resolve, reject) => {
      const uploadTask = uploadBytesResumable(storageRef, blob, {
        contentType: cleanContentType,
      });

      uploadTask.on(
        'state_changed',
        (snapshot) => {
          if (snapshot.totalBytes > 0) {
            const progress = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
            if (onProgress) onProgress(progress);
          }
        },
        async (error) => {
          console.warn("Storage upload error for personal voice message, checking fallback:", error);
          if (blob.size > 700 * 1024) {
            reject(new Error('Voice note upload failed. Check your connection and try again.'));
            return;
          }
          try {
            const reader = new FileReader();
            reader.onload = () => {
              const dataUrl = reader.result as string;
              resolve({
                id: `att-voice-${Date.now()}`,
                fileName,
                fileType: 'audio',
                fileSize: blob.size,
                url: dataUrl,
                previewUrl: '',
              });
            };
            reader.onerror = () => reject(error);
            reader.readAsDataURL(blob);
          } catch {
            reject(error);
          }
        },
        async () => {
          try {
            const downloadUrl = await getDownloadURL(uploadTask.snapshot.ref);
            resolve({
              id: `att-voice-${Date.now()}`,
              fileName,
              fileType: 'audio',
              fileSize: blob.size,
              url: downloadUrl,
              previewUrl: '',
            });
          } catch (err) {
            reject(err);
          }
        }
      );
    });
  }

  /**
   * Edits sender's own message in personal chat.
   */
  async editPersonalMessage(chatId: string, messageId: string, newText: string, userId: string): Promise<void> {
    if (!chatId || !messageId || !newText.trim()) return;
    const trimmed = newText.trim();
    const now = new Date().toISOString();

    // Update local cache
    try {
      const cacheKey = `familyhub_pchat_${chatId}`;
      const existing = localStorage.getItem(cacheKey);
      if (existing) {
        const list = JSON.parse(existing);
        if (Array.isArray(list)) {
          const updated = list.map((m: PersonalMessage) =>
            m.id === messageId ? { ...m, text: trimmed, editedAt: now } : m
          );
          localStorage.setItem(cacheKey, JSON.stringify(updated));
        }
      }
    } catch {}

    const msgDocRef = doc(db, 'personalChats', chatId, 'messages', messageId);
    await updateDoc(msgDocRef, {
      text: trimmed,
      editedAt: now,
    });
  }

  /**
   * Deletes/hides a message only for the current user ("Delete for Me").
   */
  async deletePersonalMessageForMe(chatId: string, messageId: string, userId: string): Promise<void> {
    const uid = auth.currentUser?.uid || userId;
    if (!chatId || !messageId || !uid) return;

    // Update local cache
    try {
      const cacheKey = `familyhub_pchat_${chatId}`;
      const existing = localStorage.getItem(cacheKey);
      if (existing) {
        const list = JSON.parse(existing);
        if (Array.isArray(list)) {
          const updated = list.map((m: PersonalMessage) =>
            m.id === messageId ? { ...m, deletedFor: [...(m.deletedFor || []), uid] } : m
          );
          localStorage.setItem(cacheKey, JSON.stringify(updated));
        }
      }
    } catch {}

    const msgDocRef = doc(db, 'personalChats', chatId, 'messages', messageId);
    try {
      await updateDoc(msgDocRef, {
        deletedFor: arrayUnion(uid),
      });
    } catch (err) {
      console.warn('Could not persist personal deleteForMe:', err);
    }
  }

  /**
   * Deletes a message for all participants ("Delete for Everyone").
   */
  async deletePersonalMessageForEveryone(chatId: string, messageId: string): Promise<void> {
    if (!chatId || !messageId) return;
    const now = new Date().toISOString();

    // Update local cache
    try {
      const cacheKey = `familyhub_pchat_${chatId}`;
      const existing = localStorage.getItem(cacheKey);
      if (existing) {
        const list = JSON.parse(existing);
        if (Array.isArray(list)) {
          const updated = list.map((m: PersonalMessage) =>
            m.id === messageId
              ? { ...m, text: 'This message was deleted.', deletedAt: now, attachments: [] }
              : m
          );
          localStorage.setItem(cacheKey, JSON.stringify(updated));
        }
      }
    } catch {}

    const msgDocRef = doc(db, 'personalChats', chatId, 'messages', messageId);
    await updateDoc(msgDocRef, {
      text: 'This message was deleted.',
      deletedAt: now,
      attachments: [],
    });
  }

  /**
   * Clears conversation history ONLY for the current user ("Clear for Me").
   */
  async clearPersonalChatForMe(chatId: string, currentUserId: string): Promise<string> {
    const uid = auth.currentUser?.uid || currentUserId;
    const now = new Date().toISOString();
    try {
      localStorage.setItem(`familyhub_pchat_cleared_${chatId}_${uid}`, now);
    } catch {}

    if (chatId && uid) {
      const chatDocRef = doc(db, 'personalChats', chatId);
      try {
        await updateDoc(chatDocRef, {
          [`clearedAtByUser.${uid}`]: now,
          [`unreadCounts.${uid}`]: 0,
        });
      } catch (err) {
        console.warn('Could not persist clearPersonalChatForMe:', err);
      }
    }
    return now;
  }

  getLocalClearedAt(chatId: string, userId: string): string | null {
    const uid = auth.currentUser?.uid || userId;
    if (!chatId || !uid) return null;
    try {
      return localStorage.getItem(`familyhub_pchat_cleared_${chatId}_${uid}`);
    } catch {
      return null;
    }
  }

  /**
   * Clears all messages in a personal chat for ALL participants ("Clear for Everyone").
   */
  async clearPersonalChatMessages(chatId: string, currentUserId: string): Promise<void> {
    if (!chatId) return;
    const uid = auth.currentUser?.uid || currentUserId;
    try {
      localStorage.removeItem(`familyhub_pchat_${chatId}`);
    } catch {}

    try {
      const messagesCol = collection(db, 'personalChats', chatId, 'messages');
      const snap = await getDocs(query(messagesCol, limit(500)));
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));

      const chatDocRef = doc(db, 'personalChats', chatId);
      batch.update(chatDocRef, {
        lastMessage: 'Conversation history cleared',
        lastMessageAt: new Date().toISOString(),
        [`unreadCounts.${uid}`]: 0,
        updatedAt: new Date().toISOString(),
      });

      await batch.commit();
    } catch (err) {
      console.error("Could not clear personal chat messages:", err);
      throw err;
    }
  }

  /**
   * Updates typing indicator in personal chat with automatic expiration.
   */
  async setPersonalTyping(chatId: string, currentUser: User, isTyping: boolean): Promise<void> {
    const uid = auth.currentUser?.uid || currentUser?.id;
    if (!chatId || !uid) return;
    const typingDocRef = doc(db, 'personalChats', chatId, 'typing', uid);

    try {
      if (isTyping) {
        await setDoc(typingDocRef, {
          userId: uid,
          userName: currentUser.name || 'Member',
          isTyping: true,
          updatedAt: serverTimestamp(),
        }, { merge: true });
      } else {
        await setDoc(typingDocRef, {
          isTyping: false,
          updatedAt: serverTimestamp(),
        }, { merge: true });
      }
    } catch {
      // Non-blocking
    }
  }

  /**
   * Sets real-time active in-chat presence for personal chat.
   * Cleans up automatically on tab switch or navigation.
   */
  async setPersonalInChatPresence(chatId: string, currentUser: User, inChat: boolean): Promise<void> {
    const uid = auth.currentUser?.uid || currentUser?.id;
    if (!chatId || !uid) return;
    const typingDocRef = doc(db, 'personalChats', chatId, 'typing', uid);

    try {
      if (inChat) {
        await setDoc(typingDocRef, {
          userId: uid,
          userName: currentUser.name || 'Member',
          inChat: true,
          updatedAt: serverTimestamp(),
        }, { merge: true });
      } else {
        await updateDoc(typingDocRef, {
          inChat: false,
          isTyping: false,
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-blocking
    }
  }

  /**
   * Subscribes to real-time online presence of the other participant in personal chat.
   * Only returns true if they are actively in the chat within 35 seconds.
   */
  subscribePersonalPresence(
    chatId: string,
    otherUserId: string,
    callback: (isOnline: boolean) => void
  ): () => void {
    if (!chatId || !otherUserId) {
      callback(false);
      return () => {};
    }

    const typingDocRef = doc(db, 'personalChats', chatId, 'typing', otherUserId);
    return onSnapshot(typingDocRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        let isFresh = false;
        if (data.inChat === true || data.isTyping === true) {
          const now = Date.now();
          if (data.updatedAt instanceof Timestamp) {
            isFresh = now - data.updatedAt.toMillis() < 35000;
          } else if (typeof data.updatedAt === 'string') {
            const ms = new Date(data.updatedAt).getTime();
            isFresh = !isNaN(ms) && (now - ms) < 35000;
          }
        }
        callback(Boolean(isFresh));
      } else {
        callback(false);
      }
    }, () => callback(false));
  }

  /**
   * Subscribes to typing status of the other participant in personal chat with freshness verification.
   */
  subscribePersonalTyping(
    chatId: string,
    otherUserId: string,
    callback: (isOtherTyping: boolean) => void
  ): () => void {
    if (!chatId || !otherUserId) {
      callback(false);
      return () => {};
    }

    const typingDocRef = doc(db, 'personalChats', chatId, 'typing', otherUserId);
    return onSnapshot(typingDocRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        let isFresh = false;
        if (data.isTyping) {
          const now = Date.now();
          if (data.updatedAt instanceof Timestamp) {
            isFresh = now - data.updatedAt.toMillis() < 12000;
          } else if (typeof data.updatedAt === 'string') {
            const ms = new Date(data.updatedAt).getTime();
            isFresh = !isNaN(ms) && (now - ms) < 12000;
          }
        }
        callback(Boolean(data.isTyping && isFresh));
      } else {
        callback(false);
      }
    }, () => callback(false));
  }

  /**
   * Updates per-user WhatsApp chat preference (pin, archive, mute, favourite, mark as unread).
   */
  async updateChatPreference(
    chatId: string,
    userId: string,
    updates: Partial<ChatItemPreference>
  ): Promise<void> {
    const uid = auth.currentUser?.uid || userId;
    if (!chatId || !uid) return;
    const chatDocRef = doc(db, 'personalChats', chatId);
    const payload: Record<string, any> = {};
    Object.entries(updates).forEach(([key, val]) => {
      if (val !== undefined) {
        payload[`chatPreferences.${uid}.${key}`] = val;
      }
    });
    if (updates.markedUnread === false) {
      payload[`unreadCounts.${uid}`] = 0;
    }
    try {
      await updateDoc(chatDocRef, payload);
    } catch (err) {
      console.warn('Could not persist chat preference update:', err);
    }
  }

  /**
   * Local + synced preference store for the main Family Group chat row.
   */
  getFamilyChatPrefs(chatRoomId: string, userId: string): ChatItemPreference {
    if (!chatRoomId || !userId) return {};
    try {
      const raw = localStorage.getItem(`familyhub_fchat_prefs_${chatRoomId}_${userId}`);
      return raw ? (JSON.parse(raw) as ChatItemPreference) : {};
    } catch {
      return {};
    }
  }

  setFamilyChatPrefs(
    chatRoomId: string,
    userId: string,
    updates: Partial<ChatItemPreference>
  ): ChatItemPreference {
    const current = this.getFamilyChatPrefs(chatRoomId, userId);
    const next = { ...current, ...updates };
    try {
      localStorage.setItem(`familyhub_fchat_prefs_${chatRoomId}_${userId}`, JSON.stringify(next));
    } catch {}
    return next;
  }

  /**
   * Normalizes a phone string to digits only for reliable international/local matching.
   */
  normalizePhone(raw?: string): string {
    return (raw || '').replace(/\D/g, '');
  }

  /**
   * Checks whether two phone numbers match (supports full digits or last 9-10 digits).
   */
  phoneNumbersMatch(a?: string, b?: string): boolean {
    const na = this.normalizePhone(a);
    const nb = this.normalizePhone(b);
    if (!na || !nb || na.length < 7 || nb.length < 7) return false;
    if (na === nb) return true;
    const tailLen = Math.min(10, na.length, nb.length);
    if (tailLen < 7) return false;
    return na.slice(-tailLen) === nb.slice(-tailLen);
  }

  /**
   * Searches registered FamilyHub users via privacy-safe exact email/phone lookup docs
   * and bounded public display-name directory queries (never scans /users PII).
   */
  async findUsersByPhoneOrEmail(queryStr: string, currentUserId: string): Promise<User[]> {
    const trimmed = queryStr.trim();
    if (!trimmed) return [];
    const lower = trimmed.toLowerCase();
    const digits = this.normalizePhone(trimmed);

    const resultsMap = new Map<string, User>();

    const mergeFoundUser = (uid: string, patch: Partial<User>) => {
      if (!uid || uid === currentUserId) return;
      const existing = resultsMap.get(uid);
      if (existing) {
        resultsMap.set(uid, {
          ...existing,
          ...patch,
          email: patch.email || existing.email || '',
          phone: patch.phone || existing.phone,
        });
      } else {
        const displayName = patch.name || patch.fullName || 'FamilyHub User';
        resultsMap.set(uid, {
          id: uid,
          name: displayName,
          fullName: displayName,
          email: patch.email || '',
          phone: patch.phone,
          avatar: patch.avatar || '',
          status: 'offline',
          createdAt: patch.createdAt || '',
        });
      }
    };

    try {
      const lookupTasks: Promise<void>[] = [];

      // 1. Exact email lookup when input resembles an email
      if (lower.includes('@') && !lower.includes('/')) {
        lookupTasks.push(
          getDoc(doc(db, 'userLookupByEmail', lower))
            .then((snap) => {
              if (snap.exists()) {
                const data = snap.data() as { uid?: string; displayName?: string; avatar?: string; updatedAt?: string };
                if (data.uid) {
                  mergeFoundUser(data.uid, {
                    name: data.displayName || 'FamilyHub User',
                    fullName: data.displayName || 'FamilyHub User',
                    email: lower,
                    avatar: data.avatar || '',
                    createdAt: data.updatedAt || '',
                  });
                }
              }
            })
            .catch(() => {})
        );
      }

      // 2. Exact phone lookup(s) when input has 7-15 digits
      if (/^[0-9]{7,15}$/.test(digits)) {
        const phoneKeys = new Set<string>([digits]);
        if (digits.length > 10) {
          const tail10 = digits.slice(-10);
          if (/^[0-9]{10}$/.test(tail10)) phoneKeys.add(tail10);
        }
        for (const phoneKey of phoneKeys) {
          lookupTasks.push(
            getDoc(doc(db, 'userLookupByPhone', phoneKey))
              .then((snap) => {
                if (snap.exists()) {
                  const data = snap.data() as { uid?: string; displayName?: string; avatar?: string; updatedAt?: string };
                  if (data.uid) {
                    mergeFoundUser(data.uid, {
                      name: data.displayName || 'FamilyHub User',
                      fullName: data.displayName || 'FamilyHub User',
                      phone: trimmed,
                      avatar: data.avatar || '',
                      createdAt: data.updatedAt || '',
                    });
                  }
                }
              })
              .catch(() => {})
          );
        }
      }

      // 3. Bounded display-name prefix query on /userDirectory (rules require limit <= 30)
      if (!lower.includes('@') && digits.length < 7) {
        lookupTasks.push(
          getDocs(
            query(
              collection(db, 'userDirectory'),
              where('nameLower', '>=', lower),
              where('nameLower', '<=', `${lower}\uf8ff`),
              limit(25)
            )
          )
            .then((dirSnap) => {
              dirSnap.forEach((docSnap) => {
                const d = docSnap.data() as { id?: string; name?: string; avatar?: string; updatedAt?: string };
                const uid = d.id || docSnap.id;
                mergeFoundUser(uid, {
                  name: d.name || 'FamilyHub User',
                  fullName: d.name || 'FamilyHub User',
                  avatar: d.avatar || '',
                  createdAt: d.updatedAt || '',
                });
              });
            })
            .catch(() => {})
        );
      }

      await Promise.allSettled(lookupTasks);
    } catch (err) {
      console.warn('User directory search notice:', err);
    }

    return Array.from(resultsMap.values());
  }

  /**
   * Matches a list of device contacts (from Contact Picker API or .vcf import)
   * against registered FamilyHub users via exact email & phone lookup indexes.
   */
  async matchDeviceContacts(
    contacts: Array<{ name: string; phones: string[]; emails: string[] }>,
    currentUserId: string
  ): Promise<{
    matched: Array<{ contactName: string; user: User }>;
    unmatched: Array<{ name: string; phone?: string; email?: string }>;
  }> {
    const emailMap = new Map<string, User>();
    const phoneMap = new Map<string, User>();

    const emailKeys = new Set<string>();
    const phoneKeys = new Set<string>();

    for (const c of contacts) {
      for (const rawEmail of c.emails) {
        const emailKey = rawEmail.trim().toLowerCase();
        if (emailKey && emailKey.includes('@') && !emailKey.includes('/')) {
          emailKeys.add(emailKey);
        }
      }
      for (const rawPhone of c.phones) {
        const digits = this.normalizePhone(rawPhone);
        if (/^[0-9]{7,15}$/.test(digits)) {
          phoneKeys.add(digits);
          if (digits.length > 10) {
            const tail10 = digits.slice(-10);
            if (/^[0-9]{10}$/.test(tail10)) phoneKeys.add(tail10);
          }
        }
      }
    }

    const fetchInBatches = async <T>(items: T[], batchSize: number, runner: (item: T) => Promise<void>) => {
      for (let i = 0; i < items.length; i += batchSize) {
        await Promise.allSettled(items.slice(i, i + batchSize).map(runner));
      }
    };

    try {
      await fetchInBatches(Array.from(emailKeys), 25, async (emailKey) => {
        try {
          const snap = await getDoc(doc(db, 'userLookupByEmail', emailKey));
          if (!snap.exists()) return;
          const data = snap.data() as { uid?: string; displayName?: string; avatar?: string; updatedAt?: string };
          if (!data.uid || data.uid === currentUserId) return;
          emailMap.set(emailKey, {
            id: data.uid,
            name: data.displayName || 'FamilyHub User',
            fullName: data.displayName || 'FamilyHub User',
            email: emailKey,
            avatar: data.avatar || '',
            status: 'offline',
            createdAt: data.updatedAt || '',
          });
        } catch {
          // Ignore individual lookup denial/error
        }
      });

      await fetchInBatches(Array.from(phoneKeys), 25, async (phoneKey) => {
        try {
          const snap = await getDoc(doc(db, 'userLookupByPhone', phoneKey));
          if (!snap.exists()) return;
          const data = snap.data() as { uid?: string; displayName?: string; avatar?: string; updatedAt?: string };
          if (!data.uid || data.uid === currentUserId) return;
          phoneMap.set(phoneKey, {
            id: data.uid,
            name: data.displayName || 'FamilyHub User',
            fullName: data.displayName || 'FamilyHub User',
            email: '',
            phone: phoneKey,
            avatar: data.avatar || '',
            status: 'offline',
            createdAt: data.updatedAt || '',
          });
        } catch {
          // Ignore individual lookup denial/error
        }
      });
    } catch (err) {
      console.warn('Could not query lookup indexes for contact matching:', err);
    }

    const matched: Array<{ contactName: string; user: User }> = [];
    const seenUserIds = new Set<string>();
    const unmatched: Array<{ name: string; phone?: string; email?: string }> = [];

    for (const c of contacts) {
      let foundUser: User | undefined;

      for (const rawEmail of c.emails) {
        const emailKey = rawEmail.trim().toLowerCase();
        if (emailKey && emailMap.has(emailKey)) {
          foundUser = emailMap.get(emailKey);
          break;
        }
      }

      if (!foundUser) {
        for (const rawPhone of c.phones) {
          const digits = this.normalizePhone(rawPhone);
          const tail10 = digits.length > 10 ? digits.slice(-10) : '';
          const hit = (digits && phoneMap.get(digits)) || (tail10 && phoneMap.get(tail10));
          if (hit) {
            foundUser = { ...hit, phone: rawPhone.trim() || hit.phone };
            break;
          }
        }
      }

      if (foundUser) {
        if (!seenUserIds.has(foundUser.id)) {
          seenUserIds.add(foundUser.id);
          matched.push({ contactName: c.name || foundUser.name, user: foundUser });
        }
      } else {
        unmatched.push({
          name: c.name || c.phones[0] || c.emails[0] || 'Contact',
          phone: c.phones[0],
          email: c.emails[0],
        });
      }
    }

    return { matched, unmatched };
  }

  /**
   * Helper to broadcast in-app notification to the recipient of a personal message.
   */
  private async sendPersonalMessageNotification(params: {
    familyId: string;
    chatId: string;
    sender: User;
    recipientId: string;
    previewText: string;
  }): Promise<void> {
    if (!params.recipientId || params.recipientId === 'group') return;
    try {
      const notifRef = doc(collection(db, 'notifications'));
      const notif: Record<string, any> = {
        id: notifRef.id,
        recipientUserId: params.recipientId,
        familyId: params.familyId && params.familyId !== 'direct' ? params.familyId : null,
        type: 'new_message',
        title: `💬 ${params.sender.name || 'Private Message'}`,
        message: params.previewText.slice(0, 100),
        relatedEntityType: 'personal_chat',
        relatedEntityId: params.chatId,
        createdAt: new Date().toISOString(),
        readAt: null,
      };
      await setDoc(notifRef, notif);
    } catch (err) {
      console.warn('Could not send personal message notification:', err);
    }
  }

  // ============================================================
  // Custom Contact Aliases (User-defined saved names in Chat Profile Info)
  // ============================================================

  getContactAliases(userId: string): Record<string, string> {
    if (!userId || typeof localStorage === 'undefined') return {};
    try {
      const raw = localStorage.getItem(`familyhub_contact_aliases_${userId}`);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  async loadContactAliases(userId: string): Promise<Record<string, string>> {
    const uid = auth.currentUser?.uid || userId;
    if (!uid) return {};
    const cached = this.getContactAliases(uid);
    try {
      const [privSnap, legacySnap] = await Promise.all([
        getDoc(doc(db, 'users', uid, 'private', 'preferences')),
        getDoc(doc(db, 'users', uid)).catch(() => null),
      ]);

      const privAliases = privSnap.exists() ? privSnap.data()?.contactAliases : undefined;
      const legacyAliases = legacySnap && legacySnap.exists() ? legacySnap.data()?.contactAliases : undefined;

      if (
        (privAliases && typeof privAliases === 'object') ||
        (legacyAliases && typeof legacyAliases === 'object')
      ) {
        const merged = {
          ...cached,
          ...(legacyAliases && typeof legacyAliases === 'object' ? legacyAliases : {}),
          ...(privAliases && typeof privAliases === 'object' ? privAliases : {}),
        };
        // Auto-migrate legacy users/{uid}.contactAliases into users/{uid}/private/preferences
        if (legacyAliases && typeof legacyAliases === 'object' && (!privSnap.exists() || !privAliases)) {
          setDoc(
            doc(db, 'users', uid, 'private', 'preferences'),
            {
              contactAliases: merged,
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          ).catch(() => {});
        }
        try {
          localStorage.setItem(`familyhub_contact_aliases_${uid}`, JSON.stringify(merged));
        } catch {}
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('familyhub:aliases-updated'));
        }
        return merged;
      }
    } catch (err) {
      console.warn('Could not load contact aliases:', err);
    }
    return cached;
  }

  async setContactAlias(
    userId: string,
    targetUserId: string,
    customName: string
  ): Promise<Record<string, string>> {
    const uid = auth.currentUser?.uid || userId;
    if (!uid || !targetUserId) return {};

    const trimmed = customName.trim();
    const current = { ...this.getContactAliases(uid) };
    if (trimmed) {
      current[targetUserId] = trimmed;
    } else {
      delete current[targetUserId];
    }

    try {
      localStorage.setItem(`familyhub_contact_aliases_${uid}`, JSON.stringify(current));
    } catch {}

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('familyhub:aliases-updated', { detail: { targetUserId, customName: trimmed } })
      );
    }

    try {
      await setDoc(
        doc(db, 'users', uid, 'private', 'preferences'),
        {
          contactAliases: current,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    } catch (err) {
      console.warn('Could not persist contact alias to Firestore:', err);
    }

    return current;
  }

  resolveContactName(
    aliases: Record<string, string> | undefined,
    targetUserId: string | undefined,
    fallbackName: string
  ): string {
    if (targetUserId && aliases && aliases[targetUserId]?.trim()) {
      return aliases[targetUserId].trim();
    }
    return fallbackName;
  }
}

export const personalChatService = new PersonalChatService();
