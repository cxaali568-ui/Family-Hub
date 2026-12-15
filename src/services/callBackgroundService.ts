export type CallBackgroundPresetId = 'default' | 'midnight' | 'emerald' | 'sunset' | 'carbon';

export interface CallBackgroundPreset {
  id: CallBackgroundPresetId;
  name: string;
  previewClass: string;
  canvasClass: string;
}

export const CALL_BACKGROUND_PRESETS: CallBackgroundPreset[] = [
  {
    id: 'default',
    name: 'Default',
    previewClass: 'bg-gradient-to-br from-[#132A2E] via-[#0B141A] to-[#081014]',
    canvasClass: 'bg-[#0B141A]',
  },
  {
    id: 'midnight',
    name: 'Midnight',
    previewClass: 'bg-gradient-to-br from-[#1E1B4B] via-[#0F172A] to-[#020617]',
    canvasClass: 'bg-gradient-to-b from-[#1E1B4B] via-[#0F172A] to-[#020617]',
  },
  {
    id: 'emerald',
    name: 'Emerald',
    previewClass: 'bg-gradient-to-br from-[#064E3B] via-[#0B1F1C] to-[#07110F]',
    canvasClass: 'bg-gradient-to-b from-[#064E3B] via-[#0B1F1C] to-[#07110F]',
  },
  {
    id: 'sunset',
    name: 'Warm Dusk',
    previewClass: 'bg-gradient-to-br from-[#4C1D95] via-[#3B0764] to-[#111827]',
    canvasClass: 'bg-gradient-to-b from-[#4C1D95] via-[#311042] to-[#0B141A]',
  },
  {
    id: 'carbon',
    name: 'Minimal Dark',
    previewClass: 'bg-gradient-to-br from-slate-800 via-slate-900 to-black',
    canvasClass: 'bg-gradient-to-b from-slate-900 via-[#0B141A] to-black',
  },
];

export interface CallBackgroundPreference {
  mode: 'default' | 'preset' | 'custom';
  presetId: CallBackgroundPresetId;
  customMediaType?: 'image' | 'video';
  customFileName?: string;
  updatedAt?: string;
}

interface StoredBackgroundMedia {
  blob: Blob;
  fileName: string;
  mimeType: string;
  mediaType: 'image' | 'video';
  updatedAt: string;
}

const DB_NAME = 'familyhub_call_backgrounds';
const STORE_NAME = 'backgrounds';
const MAX_BACKGROUND_BYTES = 25 * 1024 * 1024; // 25 MB cap

const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|3gp|mkv|avi)$/i;
const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|heic|heif|avif)$/i;

function prefKey(userId?: string): string {
  return `familyhub_call_bg_pref_${userId || 'default'}`;
}

function mediaKey(userId?: string): string {
  return `custom_call_bg_${userId || 'default'}`;
}

function openBackgroundDB(): Promise<IDBDatabase> {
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
    req.onerror = () => reject(req.error || new Error('Failed to open background storage'));
  });
}

async function putMediaInIDB(key: string, value: StoredBackgroundMedia): Promise<void> {
  const database = await openBackgroundDB();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(value, key);
    tx.oncomplete = () => {
      database.close();
      resolve();
    };
    tx.onerror = () => {
      database.close();
      reject(tx.error || new Error('Failed to save call background'));
    };
  });
}

async function getMediaFromIDB(key: string): Promise<StoredBackgroundMedia | null> {
  try {
    const database = await openBackgroundDB();
    return await new Promise((resolve) => {
      const tx = database.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => {
        database.close();
        resolve((req.result as StoredBackgroundMedia) || null);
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

async function deleteMediaFromIDB(key: string): Promise<void> {
  try {
    const database = await openBackgroundDB();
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
  } catch {
    // Non-fatal
  }
}

class CallBackgroundService {
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  getPreference(userId?: string): CallBackgroundPreference {
    try {
      const raw =
        localStorage.getItem(prefKey(userId)) ||
        localStorage.getItem(prefKey('default'));
      if (raw) {
        const parsed = JSON.parse(raw) as CallBackgroundPreference;
        if (
          parsed &&
          (parsed.mode === 'default' || parsed.mode === 'preset' || parsed.mode === 'custom')
        ) {
          const validPreset = CALL_BACKGROUND_PRESETS.some((p) => p.id === parsed.presetId)
            ? parsed.presetId
            : 'default';
          return {
            mode: parsed.mode,
            presetId: validPreset,
            customMediaType: parsed.customMediaType,
            customFileName: parsed.customFileName,
            updatedAt: parsed.updatedAt,
          };
        }
      }
    } catch {
      // Ignore storage errors
    }
    return { mode: 'default', presetId: 'default' };
  }

  private savePreference(userId: string | undefined, pref: CallBackgroundPreference) {
    try {
      const serialized = JSON.stringify(pref);
      localStorage.setItem(prefKey(userId), serialized);
      localStorage.setItem(prefKey('default'), serialized);
    } catch {
      // Ignore storage errors
    }
    this.emit();
  }

  setPresetBackground(
    userId: string | undefined,
    presetId: CallBackgroundPresetId
  ): CallBackgroundPreference {
    const next: CallBackgroundPreference = {
      mode: presetId === 'default' ? 'default' : 'preset',
      presetId,
      updatedAt: new Date().toISOString(),
    };
    this.savePreference(userId, next);
    return next;
  }

  async resetBackground(userId?: string): Promise<CallBackgroundPreference> {
    await deleteMediaFromIDB(mediaKey(userId));
    await deleteMediaFromIDB(mediaKey('default'));
    const next: CallBackgroundPreference = {
      mode: 'default',
      presetId: 'default',
      updatedAt: new Date().toISOString(),
    };
    this.savePreference(userId, next);
    return next;
  }

  async saveCustomBackground(
    userId: string | undefined,
    file: File
  ): Promise<CallBackgroundPreference> {
    if (!file) {
      throw new Error('Please choose an image or short video clip.');
    }

    const lower = (file.name || '').toLowerCase();
    const isVideo =
      file.type.startsWith('video/') ||
      (!file.type.startsWith('image/') && VIDEO_EXT_RE.test(lower));
    const isImage =
      file.type.startsWith('image/') ||
      (!isVideo && IMAGE_EXT_RE.test(lower));

    if (!isImage && !isVideo) {
      throw new Error('Please select a photo (JPG, PNG, WebP) or video clip (MP4, WebM, MOV).');
    }
    if (file.size > MAX_BACKGROUND_BYTES) {
      throw new Error('Background media must be 25 MB or smaller.');
    }

    const now = new Date().toISOString();
    const stored: StoredBackgroundMedia = {
      blob: file,
      fileName: file.name,
      mimeType: file.type || (isVideo ? 'video/mp4' : 'image/jpeg'),
      mediaType: isVideo ? 'video' : 'image',
      updatedAt: now,
    };

    await putMediaInIDB(mediaKey(userId), stored);
    if (userId) {
      await putMediaInIDB(mediaKey('default'), stored).catch(() => {});
    }

    const next: CallBackgroundPreference = {
      mode: 'custom',
      presetId: 'default',
      customMediaType: stored.mediaType,
      customFileName: file.name,
      updatedAt: now,
    };
    this.savePreference(userId, next);
    return next;
  }

  async getBackgroundMediaUrl(userId?: string): Promise<{
    url: string;
    mediaType: 'image' | 'video';
    fileName: string;
  } | null> {
    const pref = this.getPreference(userId);
    if (pref.mode !== 'custom') return null;

    const stored =
      (await getMediaFromIDB(mediaKey(userId))) ||
      (await getMediaFromIDB(mediaKey('default')));
    if (!stored?.blob) return null;

    return {
      url: URL.createObjectURL(stored.blob),
      mediaType: stored.mediaType,
      fileName: stored.fileName,
    };
  }
}

export const callBackgroundService = new CallBackgroundService();
