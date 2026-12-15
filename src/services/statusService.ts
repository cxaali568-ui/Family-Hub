import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { db, storage, waitForAuthReady } from '../lib/firebase';
import {
  FamilyStatus,
  FamilyStatusKind,
  FamilyStatusViewer,
  User,
} from '../types';

const STATUS_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_STORAGE_BYTES = 24 * 1024 * 1024;

export interface StatusAuthorGroup {
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  statuses: FamilyStatus[];
  latestAtMs: number;
  hasUnviewed: boolean;
}

function getStatusRoomId(familyId: string): string {
  return `${familyId}_status`;
}

function normalizeViewerMap(raw: any): Record<string, FamilyStatusViewer> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, FamilyStatusViewer> = {};
  Object.entries(raw).forEach(([key, val]) => {
    if (val && typeof val === 'object' && !Array.isArray(val) && 'userId' in (val as any)) {
      const v = val as FamilyStatusViewer;
      result[key] = {
        userId: v.userId,
        userName: v.userName || 'Family Member',
        userAvatar: v.userAvatar || '',
        viewedAt: v.viewedAt || '',
      };
    }
  });
  return result;
}

class StatusService {
  async ensureStatusRoomExists(familyId: string, userId?: string): Promise<string> {
    if (!familyId) return '';
    const roomId = getStatusRoomId(familyId);
    const fbUser = await waitForAuthReady();
    const uid = fbUser?.uid || userId;
    if (!uid) return roomId;

    const roomRef = doc(db, 'chatRooms', roomId);
    const snap = await getDoc(roomRef);
    if (!snap.exists()) {
      await setDoc(roomRef, {
        id: roomId,
        familyId,
        type: 'status',
        name: 'Family Status',
        createdBy: uid,
        createdAt: new Date().toISOString(),
        isSystemStatusRoom: true,
      });
    }
    return roomId;
  }

  subscribeFamilyStatuses(
    familyId: string,
    userId: string,
    callback: (statuses: FamilyStatus[]) => void,
    onError?: (err: Error) => void
  ): () => void {
    if (!familyId || !userId) {
      callback([]);
      return () => {};
    }

    let cancelled = false;
    let unsubSnapshot: (() => void) | null = null;

    this.ensureStatusRoomExists(familyId, userId)
      .then((roomId) => {
        if (cancelled || !roomId) return;
        const colRef = collection(db, 'chatRooms', roomId, 'messages');
        const q = query(colRef, orderBy('createdAt', 'desc'), limit(100));

        unsubSnapshot = onSnapshot(
          q,
          (snapshot) => {
            const now = Date.now();
            const active: FamilyStatus[] = [];

            snapshot.forEach((docSnap) => {
              const data = docSnap.data();
              let createdAtMs = typeof data.createdAtMs === 'number' ? data.createdAtMs : 0;
              let createdAtIso = new Date().toISOString();

              if (data.createdAt instanceof Timestamp) {
                createdAtMs = createdAtMs || data.createdAt.toMillis();
                createdAtIso = data.createdAt.toDate().toISOString();
              } else if (typeof data.createdAt === 'string') {
                const parsed = new Date(data.createdAt).getTime();
                createdAtMs = createdAtMs || (Number.isFinite(parsed) ? parsed : now);
                createdAtIso = data.createdAt;
              } else if (!createdAtMs) {
                createdAtMs = now;
              }

              const expiresAtMs =
                typeof data.expiresAtMs === 'number'
                  ? data.expiresAtMs
                  : createdAtMs + STATUS_TTL_MS;

              if (expiresAtMs <= now) return;

              const kind: FamilyStatusKind =
                data.statusKind === 'image' ||
                data.statusKind === 'video' ||
                data.statusKind === 'audio'
                  ? data.statusKind
                  : 'text';

              active.push({
                id: docSnap.id,
                familyId: data.familyId || familyId,
                senderId: data.senderId,
                senderName: data.senderName || 'Family Member',
                senderAvatar: data.senderPhoto || data.senderAvatar || '',
                kind,
                text: data.text || '',
                mediaUrl: data.mediaUrl || undefined,
                bgColor: data.bgColor || '#0f766e',
                createdAt: createdAtIso,
                createdAtMs,
                expiresAtMs,
                viewers: normalizeViewerMap(data.reactions),
              });
            });

            active.sort((a, b) => a.createdAtMs - b.createdAtMs);
            callback(active);
          },
          (err) => {
            console.warn('Status subscription warning:', err);
            if (onError) onError(err);
          }
        );
      })
      .catch((err) => {
        console.warn('Could not initialize status room:', err);
        if (onError) onError(err);
      });

    return () => {
      cancelled = true;
      if (unsubSnapshot) unsubSnapshot();
    };
  }

  async uploadStatusMedia(params: {
    familyId: string;
    userId: string;
    file: File;
    onProgress?: (percent: number) => void;
  }): Promise<string> {
    const { familyId, userId, file, onProgress } = params;
    if (file.size > MAX_STORAGE_BYTES) {
      throw new Error('Status media must be under 24 MB.');
    }

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `families/${familyId}/statuses/${userId}/${Date.now()}_${safeName}`;
    const storageRef = ref(storage, storagePath);

    return new Promise((resolve, reject) => {
      const task = uploadBytesResumable(storageRef, file, {
        contentType: file.type || undefined,
      });
      task.on(
        'state_changed',
        (snap) => {
          if (snap.totalBytes > 0 && onProgress) {
            onProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100));
          }
        },
        (err) => reject(err),
        async () => {
          try {
            const url = await getDownloadURL(task.snapshot.ref);
            resolve(url);
          } catch (err) {
            reject(err);
          }
        }
      );
    });
  }

  async createStatus(params: {
    familyId: string;
    sender: User;
    kind: FamilyStatusKind;
    text?: string;
    mediaUrl?: string;
    bgColor?: string;
  }): Promise<string> {
    const fbUser = await waitForAuthReady();
    const uid = fbUser?.uid || params.sender.id;
    if (!uid) throw new Error('Please sign in to post a status.');

    const roomId = await this.ensureStatusRoomExists(params.familyId, uid);
    const colRef = collection(db, 'chatRooms', roomId, 'messages');
    const docRef = doc(colRef);
    const nowMs = Date.now();

    await setDoc(docRef, {
      id: docRef.id,
      chatRoomId: roomId,
      familyId: params.familyId,
      senderId: uid,
      senderName: params.sender.name || params.sender.fullName || 'Family Member',
      senderPhoto: params.sender.avatar || params.sender.profileImage || '',
      type: 'status',
      statusKind: params.kind,
      text: (params.text || '').trim(),
      mediaUrl: params.mediaUrl || null,
      bgColor: params.bgColor || '#0f766e',
      reactions: {},
      createdAtMs: nowMs,
      expiresAtMs: nowMs + STATUS_TTL_MS,
      createdAt: serverTimestamp(),
      updatedAt: new Date().toISOString(),
    });

    return docRef.id;
  }

  async markStatusViewed(params: {
    familyId: string;
    statusId: string;
    viewer: { id: string; name: string; avatar?: string };
  }): Promise<void> {
    if (!params.familyId || !params.statusId || !params.viewer.id) return;
    const roomId = getStatusRoomId(params.familyId);
    const docRef = doc(db, 'chatRooms', roomId, 'messages', params.statusId);
    try {
      await updateDoc(docRef, {
        [`reactions.${params.viewer.id}`]: {
          userId: params.viewer.id,
          userName: params.viewer.name || 'Family Member',
          userAvatar: params.viewer.avatar || '',
          viewedAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      console.warn('Could not record status view:', err);
    }
  }

  async deleteStatus(familyId: string, statusId: string): Promise<void> {
    if (!familyId || !statusId) return;
    const roomId = getStatusRoomId(familyId);
    await deleteDoc(doc(db, 'chatRooms', roomId, 'messages', statusId));
  }

  groupStatusesByAuthor(
    statuses: FamilyStatus[],
    currentUserId: string
  ): {
    myGroup: StatusAuthorGroup | null;
    otherGroups: StatusAuthorGroup[];
  } {
    const map = new Map<string, StatusAuthorGroup>();

    statuses.forEach((st) => {
      const existing = map.get(st.senderId);
      const viewedByMe = st.senderId === currentUserId || Boolean(st.viewers[currentUserId]);
      if (!existing) {
        map.set(st.senderId, {
          authorId: st.senderId,
          authorName: st.senderName,
          authorAvatar: st.senderAvatar,
          statuses: [st],
          latestAtMs: st.createdAtMs,
          hasUnviewed: !viewedByMe,
        });
      } else {
        existing.statuses.push(st);
        if (st.createdAtMs > existing.latestAtMs) {
          existing.latestAtMs = st.createdAtMs;
          if (st.senderAvatar) existing.authorAvatar = st.senderAvatar;
        }
        if (!viewedByMe) existing.hasUnviewed = true;
      }
    });

    const myGroup = map.get(currentUserId) || null;
    if (myGroup) {
      map.delete(currentUserId);
    }

    const otherGroups = Array.from(map.values()).sort((a, b) => {
      if (a.hasUnviewed !== b.hasUnviewed) return a.hasUnviewed ? -1 : 1;
      return b.latestAtMs - a.latestAtMs;
    });

    return { myGroup, otherGroups };
  }
}

export const statusService = new StatusService();
