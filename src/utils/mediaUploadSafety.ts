export const MAX_FIRESTORE_DATA_URL_CHARS = 260_000;
export const MAX_FIRESTORE_DOC_BYTES = 850_000;

/**
 * Compresses an image File down to a small JPEG DataURL (< 220 KB) so it can
 * safely act as an offline/CORS fallback without ever breaching Firestore's 1 MiB doc limit.
 */
export async function compressImageForFallback(
  file: File,
  maxChars: number = MAX_FIRESTORE_DATA_URL_CHARS
): Promise<string | null> {
  if (!file.type.startsWith('image/')) return null;

  return new Promise((resolve) => {
    const objUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const dimensions = [1280, 960, 720, 480];
        const qualities = [0.76, 0.58, 0.42];
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objUrl);
          resolve(null);
          return;
        }

        for (const maxDim of dimensions) {
          const scale =
            Math.max(img.naturalWidth, img.naturalHeight) > maxDim
              ? maxDim / Math.max(img.naturalWidth, img.naturalHeight)
              : 1;
          canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

          for (const q of qualities) {
            const dataUrl = canvas.toDataURL('image/jpeg', q);
            if (dataUrl.length <= maxChars) {
              URL.revokeObjectURL(objUrl);
              resolve(dataUrl);
              return;
            }
          }
        }
        URL.revokeObjectURL(objUrl);
        resolve(null);
      } catch {
        URL.revokeObjectURL(objUrl);
        resolve(null);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      resolve(null);
    };
    img.src = objUrl;
  });
}

export async function fileToSafeDataUrl(file: File): Promise<string | null> {
  if (file.type.startsWith('image/')) {
    return compressImageForFallback(file, MAX_FIRESTORE_DATA_URL_CHARS);
  }
  // Never inline large non-image files into Firestore documents
  if (file.size > 160 * 1024) {
    return null;
  }
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : null;
      if (res && res.length <= MAX_FIRESTORE_DATA_URL_CHARS) {
        resolve(res);
      } else {
        resolve(null);
      }
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

export function assertFirestoreDocSizeSafe(payload: unknown): void {
  try {
    const json = JSON.stringify(payload);
    const bytes =
      typeof TextEncoder !== 'undefined'
        ? new TextEncoder().encode(json).length
        : json.length;
    if (bytes > MAX_FIRESTORE_DOC_BYTES) {
      throw new Error(
        'Attachment is too large to save directly. Please retry cloud upload or send smaller batches.'
      );
    }
  } catch (err: any) {
    if (err?.message?.includes('Attachment is too large')) {
      throw err;
    }
  }
}
