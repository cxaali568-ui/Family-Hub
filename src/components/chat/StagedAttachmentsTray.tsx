import React from 'react';
import { FileText, Mic, Pencil, RotateCw, Video, X } from 'lucide-react';
import { StagedAttachmentItem } from '../../hooks/useStagedAttachments';

interface StagedAttachmentsTrayProps {
  items: StagedAttachmentItem[];
  onRemove: (localId: string) => void;
  onRetry: (localId: string) => void;
  onEditImage?: (item: StagedAttachmentItem) => void;
}

function formatFileSizeShort(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const StagedAttachmentsTray: React.FC<StagedAttachmentsTrayProps> = ({
  items,
  onRemove,
  onRetry,
  onEditImage,
}) => {
  if (items.length === 0) return null;

  return (
    <div className="mb-2 p-2 bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 flex items-center gap-2 overflow-x-auto no-scrollbar">
      {items.map((item) => (
        <div
          key={item.localId}
          className="relative shrink-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 overflow-hidden shadow-2xs"
        >
          {item.fileType === 'image' && item.previewObjectUrl ? (
            <div className="relative w-18 h-18 bg-slate-950">
              <img
                src={item.previewObjectUrl}
                alt={item.fileName}
                className="w-full h-full object-cover"
              />
              {onEditImage && (
                <button
                  type="button"
                  onClick={() => onEditImage(item)}
                  className="absolute bottom-1 left-1 w-6 h-6 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center cursor-pointer"
                  title="Edit image"
                  aria-label="Edit image"
                >
                  <Pencil className="w-3 h-3" />
                </button>
              )}
            </div>
          ) : item.fileType === 'video' && item.previewObjectUrl ? (
            <div className="relative w-20 h-18 bg-black flex items-center justify-center">
              <video
                src={item.previewObjectUrl}
                muted
                playsInline
                className="w-full h-full object-cover opacity-80"
              />
              <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <span className="w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center">
                  <Video className="w-3.5 h-3.5" />
                </span>
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 px-2.5 py-2 pr-7 max-w-[175px] h-18">
              <div className="w-9 h-9 rounded-lg bg-slate-200/70 dark:bg-slate-800 flex items-center justify-center shrink-0">
                {item.fileType === 'audio' ? (
                  <Mic className="w-4 h-4 text-emerald-600" />
                ) : (
                  <FileText className="w-4 h-4 text-amber-600" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">
                  {item.fileName}
                </p>
                <p className="text-[10px] text-slate-400">
                  {formatFileSizeShort(item.fileSize)}
                </p>
              </div>
            </div>
          )}

          {/* Remove button */}
          <button
            type="button"
            onClick={() => onRemove(item.localId)}
            className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 hover:bg-rose-600 text-white flex items-center justify-center cursor-pointer transition-colors"
            title="Remove attachment"
            aria-label="Remove attachment"
          >
            <X className="w-3 h-3" />
          </button>

          {/* Non-blocking background upload progress / error indicator */}
          {item.status === 'uploading' && (
            <div className="absolute inset-x-0 bottom-0 bg-black/65 px-1.5 py-0.5">
              <div className="h-1 w-full rounded-full bg-white/25 overflow-hidden">
                <div
                  className="h-full bg-emerald-400 transition-all duration-150"
                  style={{ width: `${Math.max(8, item.progress)}%` }}
                />
              </div>
            </div>
          )}

          {item.status === 'error' && (
            <button
              type="button"
              onClick={() => onRetry(item.localId)}
              className="absolute inset-0 bg-rose-950/75 text-white flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold cursor-pointer"
              title={item.errorMsg || 'Upload failed — tap to retry'}
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          )}
        </div>
      ))}
    </div>
  );
};
