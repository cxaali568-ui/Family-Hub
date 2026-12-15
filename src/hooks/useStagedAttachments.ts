import { useCallback, useEffect, useRef, useState } from 'react';
import { Attachment } from '../types';

export interface StagedAttachmentItem {
  localId: string;
  file: File;
  fileName: string;
  fileSize: number;
  fileType: 'image' | 'video' | 'audio' | 'document';
  previewObjectUrl: string;
  status: 'uploading' | 'ready' | 'error';
  progress: number;
  uploaded?: Attachment;
  errorMsg?: string;
}

function classifyFileType(file: File): StagedAttachmentItem['fileType'] {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (file.type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext)) {
    return 'image';
  }
  if (file.type.startsWith('video/') || ['mp4', 'webm', 'mov', 'm4v', 'mkv'].includes(ext)) {
    return 'video';
  }
  if (file.type.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'ogg', 'aac'].includes(ext)) {
    return 'audio';
  }
  return 'document';
}

interface UseStagedAttachmentsOptions {
  maxFileSizeBytes?: number;
  uploadFile: (file: File, onProgress: (pct: number) => void) => Promise<Attachment>;
  onValidationError?: (msg: string) => void;
}

export function useStagedAttachments({
  maxFileSizeBytes = 25 * 1024 * 1024,
  uploadFile,
  onValidationError,
}: UseStagedAttachmentsOptions) {
  const [stagedItems, setStagedItems] = useState<StagedAttachmentItem[]>([]);
  const itemsRef = useRef<StagedAttachmentItem[]>([]);
  const uploadPromisesRef = useRef<Map<string, Promise<Attachment | null>>>(new Map());
  const uploadFileRef = useRef(uploadFile);

  useEffect(() => {
    uploadFileRef.current = uploadFile;
  }, [uploadFile]);

  useEffect(() => {
    itemsRef.current = stagedItems;
  }, [stagedItems]);

  useEffect(() => {
    return () => {
      itemsRef.current.forEach((item) => {
        if (item.previewObjectUrl) URL.revokeObjectURL(item.previewObjectUrl);
      });
    };
  }, []);

  const startBackgroundUpload = useCallback((localId: string, file: File) => {
    const task = uploadFileRef
      .current(file, (pct) => {
        setStagedItems((prev) =>
          prev.map((it) =>
            it.localId === localId
              ? { ...it, progress: Math.max(0, Math.min(100, pct)) }
              : it
          )
        );
      })
      .then((uploaded) => {
        setStagedItems((prev) =>
          prev.map((it) =>
            it.localId === localId
              ? { ...it, status: 'ready', progress: 100, uploaded, errorMsg: undefined }
              : it
          )
        );
        return uploaded;
      })
      .catch((err: any) => {
        setStagedItems((prev) =>
          prev.map((it) =>
            it.localId === localId
              ? {
                  ...it,
                  status: 'error',
                  errorMsg: err?.message || 'Upload failed',
                }
              : it
          )
        );
        return null;
      })
      .finally(() => {
        uploadPromisesRef.current.delete(localId);
      });

    uploadPromisesRef.current.set(localId, task);
    return task;
  }, []);

  const addFiles = useCallback(
    (rawFiles: File[]) => {
      if (!rawFiles.length) return;
      const accepted: StagedAttachmentItem[] = [];

      for (const file of rawFiles) {
        if (file.size > maxFileSizeBytes) {
          onValidationError?.(
            `"${file.name}" exceeds ${Math.round(maxFileSizeBytes / (1024 * 1024))}MB limit.`
          );
          continue;
        }
        const localId = `staged_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const fileType = classifyFileType(file);
        const previewObjectUrl =
          fileType === 'image' || fileType === 'video' ? URL.createObjectURL(file) : '';
        accepted.push({
          localId,
          file,
          fileName: file.name || `Media_${Date.now()}`,
          fileSize: file.size,
          fileType,
          previewObjectUrl,
          status: 'uploading',
          progress: 5,
        });
      }

      if (!accepted.length) return;
      setStagedItems((prev) => [...prev, ...accepted]);
      accepted.forEach((item) => {
        void startBackgroundUpload(item.localId, item.file);
      });
    },
    [maxFileSizeBytes, onValidationError, startBackgroundUpload]
  );

  const replaceStagedFile = useCallback(
    (localId: string, editedFile: File) => {
      const existing = itemsRef.current.find((i) => i.localId === localId);
      if (existing?.previewObjectUrl) {
        URL.revokeObjectURL(existing.previewObjectUrl);
      }
      const fileType = classifyFileType(editedFile);
      const nextPreviewUrl =
        fileType === 'image' || fileType === 'video' ? URL.createObjectURL(editedFile) : '';

      setStagedItems((prev) =>
        prev.map((it) =>
          it.localId === localId
            ? {
                ...it,
                file: editedFile,
                fileName: editedFile.name || it.fileName,
                fileSize: editedFile.size,
                fileType,
                previewObjectUrl: nextPreviewUrl,
                status: 'uploading',
                progress: 5,
                uploaded: undefined,
                errorMsg: undefined,
              }
            : it
        )
      );
      void startBackgroundUpload(localId, editedFile);
    },
    [startBackgroundUpload]
  );

  const retryStagedItem = useCallback(
    (localId: string) => {
      const target = itemsRef.current.find((it) => it.localId === localId);
      if (!target) return;
      setStagedItems((prev) =>
        prev.map((it) =>
          it.localId === localId
            ? { ...it, status: 'uploading', progress: 5, errorMsg: undefined }
            : it
        )
      );
      void startBackgroundUpload(localId, target.file);
    },
    [startBackgroundUpload]
  );

  const removeStagedItem = useCallback((localId: string) => {
    setStagedItems((prev) => {
      const target = prev.find((it) => it.localId === localId);
      if (target?.previewObjectUrl) URL.revokeObjectURL(target.previewObjectUrl);
      return prev.filter((it) => it.localId !== localId);
    });
    uploadPromisesRef.current.delete(localId);
  }, []);

  const clearStagedItems = useCallback(() => {
    setStagedItems((prev) => {
      prev.forEach((it) => {
        if (it.previewObjectUrl) URL.revokeObjectURL(it.previewObjectUrl);
      });
      return [];
    });
    uploadPromisesRef.current.clear();
  }, []);

  const resolveReadyAttachments = useCallback(async (): Promise<Attachment[]> => {
    const current = [...itemsRef.current];
    if (!current.length) return [];

    // Kick off retry if any item previously failed when user taps Send
    for (const item of current) {
      if (item.status === 'error') {
        void startBackgroundUpload(item.localId, item.file);
      }
    }

    const inFlight = Array.from(uploadPromisesRef.current.values());
    if (inFlight.length > 0) {
      await Promise.all(inFlight);
    }

    const latest = itemsRef.current;
    const failed = latest.find((it) => it.status === 'error' || !it.uploaded);
    if (failed) {
      throw new Error(failed.errorMsg || `Could not upload "${failed.fileName}". Please retry.`);
    }

    return latest
      .map((it) => it.uploaded)
      .filter((att): att is Attachment => Boolean(att));
  }, [startBackgroundUpload]);

  return {
    stagedItems,
    hasUploading: stagedItems.some((it) => it.status === 'uploading'),
    hasErrors: stagedItems.some((it) => it.status === 'error'),
    addFiles,
    replaceStagedFile,
    retryStagedItem,
    removeStagedItem,
    clearStagedItems,
    resolveReadyAttachments,
  };
}
