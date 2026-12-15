import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { auth, db, storage, waitForAuthReady } from '../lib/firebase';
import { playToneNote, unlockCallAudioContext } from './callService';

export type RingtonePresetId = 'marimba' | 'chime' | 'sunrise' | 'classic' | 'kalimba';

export interface RingtonePresetOption {
  id: RingtonePresetId;
  name: string;
  description: string;
}

export const DEFAULT_RINGTONE_PRESETS: RingtonePresetOption[] = [
  {
    id: 'marimba',
    name: 'Family Marimba',
    description: 'Warm modern arpeggio chimes',
  },
  {
    id: 'chime',
    name: 'Calm Chimes',
    description: 'Soft crystal bell harmony',
  },
  {
    id: 'sunrise',
    name: 'Morning Bell',
    description: 'Gentle ascending acoustic notes',
  },
  {
    id: 'classic',
    name: 'Soft Pulse',
    description: 'Clean warm two-note ring',
  },
  {
    id: 'kalimba',
    name: 'Dreamy Kalimba',
    description: 'Playful acoustic pluck melody',
  },
];

export interface RingtonePreference {
  mode: 'preset' | 'custom';
  presetId: RingtonePresetId;
  customFileName?: string;
  customMediaType?: 'audio' | 'video';
  customMimeType?: string;
  customMediaUrl?: string;
  updatedAt?: string;
}

export interface SharedCallerTune {
  userId: string;
  mode: 'preset' | 'custom';
  presetId: RingtonePresetId;
  mediaType?: 'audio' | 'video' | 'preset';
  mediaUrl?: string;
  fileName?: string;
  updatedAt?: string;
}

interface StoredRingtoneClip {
  blob: Blob;
  fileName: string;
  mimeType: string;
  mediaType: 'audio' | 'video';
  updatedAt: string;
}

const DB_NAME = 'familyhub_ringtones';
const STORE_NAME = 'clips';
const MAX_RINGTONE_BYTES = 15 * 1024 * 1024; // 15 MB cap (safe within 25 MB Storage limit)

const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|3gp|mkv|avi)$/i;
const AUDIO_EXT_RE = /\.(mp3|m4a|aac|wav|ogg|opus|flac|amr|wma)$/i;

function prefStorageKey(userId?: string): string {
  return `familyhub_ringtone_pref_${userId || 'default'}`;
}

function clipKey(userId?: string): string {
  return `custom_ringtone_${userId || 'default'}`;
}

function getTuneRoomId(familyId: string): string {
  return `${familyId}_tunes`;
}

function openRingtoneDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const database = req.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open ringtone storage'));
  });
}

async function putClipInIDB(key: string, value: StoredRingtoneClip): Promise<void> {
  const database = await openRingtoneDB();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(value, key);
    tx.oncomplete = () => {
      database.close();
      resolve();
    };
    tx.onerror = () => {
      database.close();
      reject(tx.error || new Error('Could not save ringtone clip'));
    };
  });
}

async function getClipFromIDB(key: string): Promise<StoredRingtoneClip | null> {
  try {
    const database = await openRingtoneDB();
    return await new Promise((resolve) => {
      const tx = database.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => {
        database.close();
        resolve((req.result as StoredRingtoneClip) || null);
      };
      req.onerror = () => {
        database.close();
        resolve(null);
      };
    });
  } catch {
    return null;
  }
}

async function deleteClipFromIDB(key: string): Promise<void> {
  try {
    const database = await openRingtoneDB();
    await new Promise<void>((resolve) => {
      const tx = database.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => {
        database.close();
        resolve();
      };
      tx.onerror = () => {
        database.close();
        resolve();
      };
    });
  } catch {}
}

export function playPresetRingtonePulse(presetId: RingtonePresetId = 'marimba') {
  switch (presetId) {
    case 'chime':
      playToneNote(587.33, 0.45, 0.0, 0.12, 'sine');
      playToneNote(880.0, 0.48, 0.14, 0.11, 'sine');
      playToneNote(1174.66, 0.65, 0.28, 0.095, 'sine');
      break;
    case 'sunrise':
      playToneNote(440.0, 0.32, 0.0, 0.11, 'triangle');
      playToneNote(554.37, 0.34, 0.14, 0.11, 'triangle');
      playToneNote(659.25, 0.38, 0.28, 0.12, 'sine');
      playToneNote(880.0, 0.62, 0.44, 0.11, 'sine');
      break;
    case 'classic':
      playToneNote(659.25, 0.28, 0.0, 0.12, 'sine');
      playToneNote(523.25, 0.32, 0.18, 0.12, 'sine');
      playToneNote(659.25, 0.28, 0.48, 0.12, 'sine');
      playToneNote(523.25, 0.38, 0.66, 0.11, 'sine');
      break;
    case 'kalimba':
      playToneNote(587.33, 0.22, 0.0, 0.11, 'triangle');
      playToneNote(739.99, 0.22, 0.13, 0.11, 'triangle');
      playToneNote(880.0, 0.24, 0.26, 0.11, 'triangle');
      playToneNote(1174.66, 0.32, 0.39, 0.1, 'sine');
      playToneNote(880.0, 0.38, 0.56, 0.09, 'sine');
      break;
    case 'marimba':
    default:
      playToneNote(523.25, 0.42, 0.0, 0.12, 'sine');
      playToneNote(1046.5, 0.28, 0.0, 0.04, 'sine');
      playToneNote(659.25, 0.42, 0.14, 0.12, 'sine');
      playToneNote(783.99, 0.46, 0.28, 0.125, 'sine');
      playToneNote(987.77, 0.65, 0.42, 0.11, 'sine');
      break;
  }
}

class RingtoneService {
  private activeTimer: ReturnType<typeof setInterval> | null = null;
  private activeMediaEl: HTMLAudioElement | null = null;
  private activeObjectUrl: string | null = null;
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  getPreference(userId?: string): RingtonePreference {
    try {
      const raw =
        localStorage.getItem(prefStorageKey(userId)) ||
        localStorage.getItem(prefStorageKey('default'));
      if (raw) {
        const parsed = JSON.parse(raw) as RingtonePreference;
        if (parsed && (parsed.mode === 'preset' || parsed.mode === 'custom')) {
          return {
            mode: parsed.mode,
            presetId: DEFAULT_RINGTONE_PRESETS.some((p) => p.id === parsed.presetId)
              ? parsed.presetId
              : 'marimba',
            customFileName: parsed.customFileName,
            customMediaType: parsed.customMediaType,
            customMimeType: parsed.customMimeType,
            customMediaUrl: parsed.customMediaUrl,
            updatedAt: parsed.updatedAt,
          };
        }
      }
    } catch {}
    return { mode: 'preset', presetId: 'marimba' };
  }

  private saveLocalPreference(userId: string | undefined, pref: RingtonePreference) {
    try {
      const payload = JSON.stringify(pref);
      localStorage.setItem(prefStorageKey(userId), payload);
      localStorage.setItem(prefStorageKey('default'), payload);
    } catch {}
    this.emit();
  }

  private async ensureTuneRoomExists(familyId: string, uid: string): Promise<string> {
    const roomId = getTuneRoomId(familyId);
    const roomRef = doc(db, 'chatRooms', roomId);
    const snap = await getDoc(roomRef);
    if (!snap.exists()) {
      await setDoc(roomRef, {
        id: roomId,
        familyId,
        type: 'tunes',
        name: 'Caller Tunes',
        createdBy: uid,
        createdAt: new Date().toISOString(),
        isSystemTuneRoom: true,
      });
    }
    return roomId;
  }

  private async publishSharedFamilyTune(
    userId: string,
    familyId: string | undefined,
    pref: RingtonePreference
  ): Promise<void> {
    if (!familyId || familyId === 'direct') return;
    const fbUser = await waitForAuthReady();
    const uid = fbUser?.uid || userId;
    if (!uid) return;

    try {
      const roomId = await this.ensureTuneRoomExists(familyId, uid);
      await setDoc(doc(db, 'chatRooms', roomId, 'messages', uid), {
        id: uid,
        chatRoomId: roomId,
        familyId,
        senderId: uid,
        type: 'tune',
        mode: pref.mode,
        presetId: pref.presetId || 'marimba',
        mediaType: pref.mode === 'custom' ? pref.customMediaType || 'audio' : 'preset',
        mediaUrl: pref.mode === 'custom' ? pref.customMediaUrl || null : null,
        fileName: pref.mode === 'custom' ? pref.customFileName || '' : '',
        updatedAt: pref.updatedAt || new Date().toISOString(),
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      console.warn('Could not publish shared caller tune:', err);
    }
  }

  async syncFromCloud(userId?: string, familyId?: string): Promise<RingtonePreference> {
    const localPref = this.getPreference(userId);
    const uid = auth.currentUser?.uid || userId;
    if (!uid) return localPref;

    let merged = localPref;
    try {
      const snap = await getDoc(doc(db, 'users', uid, 'private', 'callSettings'));
      if (snap.exists()) {
        const data = snap.data() as any;
        const validPreset: RingtonePresetId = DEFAULT_RINGTONE_PRESETS.some(
          (p) => p.id === data?.presetId
        )
          ? data.presetId
          : localPref.presetId || 'marimba';

        const cloudUpdated = data?.updatedAt ? new Date(data.updatedAt).getTime() : 0;
        const localUpdated = localPref.updatedAt ? new Date(localPref.updatedAt).getTime() : 0;

        if (data?.mode === 'custom' && data?.customMediaUrl && (!localPref.updatedAt || cloudUpdated >= localUpdated)) {
          merged = {
            mode: 'custom',
            presetId: validPreset,
            customFileName: data.customFileName || 'Custom Caller Tune',
            customMediaType: data.customMediaType === 'video' ? 'video' : 'audio',
            customMimeType: data.customMimeType || '',
            customMediaUrl: data.customMediaUrl,
            updatedAt: data.updatedAt || new Date().toISOString(),
          };
          this.saveLocalPreference(uid, merged);
        } else if (data?.mode === 'preset' && (!localPref.updatedAt || cloudUpdated > localUpdated)) {
          merged = {
            mode: 'preset',
            presetId: validPreset,
            updatedAt: data.updatedAt || new Date().toISOString(),
          };
          this.saveLocalPreference(uid, merged);
        } else if (data?.presetId && merged.presetId !== validPreset && merged.mode === 'preset') {
          merged = { ...merged, presetId: validPreset };
          this.saveLocalPreference(uid, merged);
        }
      }
    } catch {}

    if (familyId && familyId !== 'direct') {
      void this.publishSharedFamilyTune(uid, familyId, merged);
    }

    return merged;
  }

  async getUserCallerTune(
    familyId: string | undefined,
    targetUserId: string | undefined
  ): Promise<SharedCallerTune | null> {
    if (!familyId || familyId === 'direct' || !targetUserId) return null;
    try {
      const snap = await getDoc(
        doc(db, 'chatRooms', getTuneRoomId(familyId), 'messages', targetUserId)
      );
      if (!snap.exists()) return null;
      const data = snap.data() as any;
      const presetId: RingtonePresetId = DEFAULT_RINGTONE_PRESETS.some(
        (p) => p.id === data.presetId
      )
        ? data.presetId
        : 'marimba';

      return {
        userId: targetUserId,
        mode: data.mode === 'custom' && data.mediaUrl ? 'custom' : 'preset',
        presetId,
        mediaType:
          data.mode === 'custom' && data.mediaUrl
            ? data.mediaType === 'video'
              ? 'video'
              : 'audio'
            : 'preset',
        mediaUrl: data.mediaUrl || undefined,
        fileName: data.fileName || undefined,
        updatedAt: data.updatedAt,
      };
    } catch {
      return null;
    }
  }

  async setPresetRingtone(
    userId: string | undefined,
    presetId: RingtonePresetId,
    familyId?: string
  ): Promise<RingtonePreference> {
    unlockCallAudioContext();
    const current = this.getPreference(userId);
    const uid = auth.currentUser?.uid || userId;
    const now = new Date().toISOString();
    const next: RingtonePreference = {
      ...current,
      mode: 'preset',
      presetId,
      updatedAt: now,
    };
    this.saveLocalPreference(uid, next);

    if (uid) {
      try {
        await setDoc(
          doc(db, 'users', uid, 'private', 'callSettings'),
          {
            mode: 'preset',
            presetId,
            updatedAt: now,
          },
          { merge: true }
        );
      } catch {}

      if (familyId && familyId !== 'direct') {
        await this.publishSharedFamilyTune(uid, familyId, next);
      }
    }
    return next;
  }

  async saveCustomRingtone(
    userId: string | undefined,
    file: File,
    familyId?: string,
    onProgress?: (pct: number) => void
  ): Promise<RingtonePreference> {
    unlockCallAudioContext();
    if (!file) throw new Error('Select an audio or short video file.');

    const lowerName = (file.name || '').toLowerCase();
    const isVideo =
      file.type.startsWith('video/') || (!file.type.startsWith('audio/') && VIDEO_EXT_RE.test(lowerName));
    const isAudio =
      file.type.startsWith('audio/') || (!isVideo && AUDIO_EXT_RE.test(lowerName));

    if (!isAudio && !isVideo) {
      throw new Error(
        'Please select an audio (MP3, M4A, WAV, OGG) or short video (MP4, WebM, MOV) clip.'
      );
    }
    if (file.size > MAX_RINGTONE_BYTES) {
      throw new Error('Clip must be 15 MB or smaller.');
    }

    const uid = auth.currentUser?.uid || userId;
    const now = new Date().toISOString();
    const stored: StoredRingtoneClip = {
      blob: file,
      fileName: file.name,
      mimeType: file.type || (isVideo ? 'video/mp4' : 'audio/mpeg'),
      mediaType: isVideo ? 'video' : 'audio',
      updatedAt: now,
    };

    await putClipInIDB(clipKey(uid), stored);
    if (uid) {
      await putClipInIDB(clipKey('default'), stored).catch(() => {});
    }

    let cloudUrl: string | undefined;
    if (uid && familyId && familyId !== 'direct') {
      try {
        const fbUser = await waitForAuthReady();
        const verifiedUid = fbUser?.uid || uid;
        const safeName = (file.name || 'tune').replace(/[^a-zA-Z0-9._-]/g, '_');
        const storagePath = `families/${familyId}/callerTunes/${verifiedUid}/${Date.now()}_${safeName}`;
        const storageRef = ref(storage, storagePath);

        cloudUrl = await new Promise<string>((resolve, reject) => {
          const task = uploadBytesResumable(storageRef, file, {
            contentType: stored.mimeType,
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
                resolve(await getDownloadURL(task.snapshot.ref));
              } catch (err) {
                reject(err);
              }
            }
          );
        });
      } catch (err) {
        console.warn('Could not upload caller tune to cloud storage:', err);
      }
    }

    const current = this.getPreference(uid);
    const next: RingtonePreference = {
      mode: 'custom',
      presetId: current.presetId || 'marimba',
      customFileName: file.name,
      customMediaType: stored.mediaType,
      customMimeType: stored.mimeType,
      customMediaUrl: cloudUrl || current.customMediaUrl,
      updatedAt: now,
    };
    this.saveLocalPreference(uid, next);

    if (uid) {
      try {
        await setDoc(
          doc(db, 'users', uid, 'private', 'callSettings'),
          {
            mode: 'custom',
            presetId: next.presetId,
            customFileName: next.customFileName,
            customMediaType: next.customMediaType,
            customMimeType: next.customMimeType,
            ...(cloudUrl ? { customMediaUrl: cloudUrl } : {}),
            updatedAt: now,
          },
          { merge: true }
        );
      } catch {}

      if (familyId && familyId !== 'direct' && cloudUrl) {
        await this.publishSharedFamilyTune(uid, familyId, next);
      }
    }

    return next;
  }

  async clearCustomRingtone(userId?: string, familyId?: string): Promise<RingtonePreference> {
    const uid = auth.currentUser?.uid || userId;
    await deleteClipFromIDB(clipKey(uid));
    await deleteClipFromIDB(clipKey('default'));

    const current = this.getPreference(uid);
    const now = new Date().toISOString();
    const next: RingtonePreference = {
      mode: 'preset',
      presetId: current.presetId || 'marimba',
      updatedAt: now,
    };
    this.saveLocalPreference(uid, next);

    if (uid) {
      try {
        await setDoc(
          doc(db, 'users', uid, 'private', 'callSettings'),
          {
            mode: 'preset',
            presetId: next.presetId,
            customMediaUrl: null,
            customFileName: '',
            updatedAt: now,
          },
          { merge: true }
        );
      } catch {}

      if (familyId && familyId !== 'direct') {
        await this.publishSharedFamilyTune(uid, familyId, next);
      }
    }

    return next;
  }

  async getCustomClipUrl(userId?: string): Promise<{
    url: string;
    mediaType: 'audio' | 'video';
    fileName: string;
    isObjectUrl: boolean;
  } | null> {
    const uid = auth.currentUser?.uid || userId;
    const pref = this.getPreference(uid);
    if (pref.mode !== 'custom') return null;

    const clip =
      (await getClipFromIDB(clipKey(uid))) ||
      (await getClipFromIDB(clipKey('default')));
    if (clip?.blob) {
      return {
        url: URL.createObjectURL(clip.blob),
        mediaType: clip.mediaType,
        fileName: clip.fileName,
        isObjectUrl: true,
      };
    }

    if (pref.customMediaUrl) {
      return {
        url: pref.customMediaUrl,
        mediaType: pref.customMediaType === 'video' ? 'video' : 'audio',
        fileName: pref.customFileName || 'Custom Caller Tune',
        isObjectUrl: false,
      };
    }

    return null;
  }

  stopActivePlayback(): void {
    if (this.activeTimer) {
      clearInterval(this.activeTimer);
      this.activeTimer = null;
    }
    if (this.activeMediaEl) {
      try {
        this.activeMediaEl.pause();
        this.activeMediaEl.src = '';
      } catch {}
      this.activeMediaEl = null;
    }
    if (this.activeObjectUrl) {
      try {
        URL.revokeObjectURL(this.activeObjectUrl);
      } catch {}
      this.activeObjectUrl = null;
    }
  }

  async startIncomingRingtone(
    userId?: string,
    options?: {
      loop?: boolean;
      skipMediaPlayback?: boolean;
      onAutoplayBlocked?: () => void;
    }
  ): Promise<void> {
    this.stopActivePlayback();
    unlockCallAudioContext();
    const uid = auth.currentUser?.uid || userId;
    const loop = options?.loop !== false;
    const pref = this.getPreference(uid);

    if (pref.mode === 'custom' && !options?.skipMediaPlayback) {
      const clip =
        (await getClipFromIDB(clipKey(uid))) ||
        (await getClipFromIDB(clipKey('default')));

      const sourceUrl = clip?.blob
        ? URL.createObjectURL(clip.blob)
        : pref.customMediaUrl || null;
      const isObj = Boolean(clip?.blob);

      if (sourceUrl) {
        try {
          const audio = document.createElement('audio');
          audio.src = sourceUrl;
          audio.loop = loop;
          audio.volume = 0.9;
          (audio as any).playsInline = true;
          this.activeMediaEl = audio;
          this.activeObjectUrl = isObj ? sourceUrl : null;

          await audio.play();
          if (!loop) {
            setTimeout(() => {
              if (this.activeMediaEl === audio) this.stopActivePlayback();
            }, 6000);
          }
          return;
        } catch {
          this.stopActivePlayback();
          options?.onAutoplayBlocked?.();
        }
      }
    }

    if (pref.mode === 'custom' && options?.skipMediaPlayback) {
      return;
    }

    const preset = pref.presetId || 'marimba';
    playPresetRingtonePulse(preset);
    if (loop) {
      this.activeTimer = setInterval(() => {
        playPresetRingtonePulse(preset);
      }, 2600);
    }
  }

  async startOutgoingCallerTune(
    tune: SharedCallerTune | null,
    options?: {
      fallbackPreset?: RingtonePresetId;
      onAutoplayBlocked?: () => void;
    }
  ): Promise<void> {
    this.stopActivePlayback();
    unlockCallAudioContext();

    // If callee set a custom video tune, CallOverlay plays the video element with audio directly
    if (tune?.mode === 'custom' && tune.mediaType === 'video' && tune.mediaUrl) {
      return;
    }

    if (tune?.mode === 'custom' && tune.mediaUrl) {
      try {
        const audio = document.createElement('audio');
        audio.src = tune.mediaUrl;
        audio.loop = true;
        audio.volume = 0.9;
        (audio as any).playsInline = true;
        this.activeMediaEl = audio;
        await audio.play();
        return;
      } catch {
        this.stopActivePlayback();
        options?.onAutoplayBlocked?.();
      }
    }

    const preset = tune?.presetId || options?.fallbackPreset || 'marimba';
    playPresetRingtonePulse(preset);
    this.activeTimer = setInterval(() => {
      playPresetRingtonePulse(preset);
    }, 2600);
  }
}

export const ringtoneService = new RingtoneService();
