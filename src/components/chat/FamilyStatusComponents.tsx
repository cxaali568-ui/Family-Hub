import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Film,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Lock,
  MessageSquare,
  Mic,
  Music,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Send,
  Square,
  Trash2,
  Type,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { FamilyStatus, FamilyStatusKind, User } from '../../types';
import { StatusAuthorGroup } from '../../services/statusService';
import { Avatar } from '../ui/Avatar';

const STATUS_BG_PRESETS = [
  '#0f766e',
  '#4338ca',
  '#be123c',
  '#b45309',
  '#047857',
  '#1e293b',
  '#7c3aed',
];

export type StatusComposerMode = 'text' | 'image' | 'video' | 'voice' | 'music';

const BUILTIN_MUSIC_TRACKS: Array<{
  id: string;
  title: string;
  subtitle: string;
  notes: number[];
  bgColor: string;
}> = [
  {
    id: 'warm_chimes',
    title: 'Warm Family Chimes',
    subtitle: 'Gentle acoustic bells · 6s',
    notes: [523.25, 659.25, 783.99, 1046.5, 783.99, 659.25],
    bgColor: '#0f766e',
  },
  {
    id: 'sunny_morning',
    title: 'Sunny Morning',
    subtitle: 'Uplifting marimba notes · 6s',
    notes: [587.33, 739.99, 880.0, 1174.66, 880.0, 739.99],
    bgColor: '#b45309',
  },
  {
    id: 'evening_calm',
    title: 'Evening Calm',
    subtitle: 'Soft ambient chord · 6s',
    notes: [440.0, 554.37, 659.25, 880.0, 659.25, 554.37],
    bgColor: '#4338ca',
  },
];

function createMelodicWavFile(track: (typeof BUILTIN_MUSIC_TRACKS)[number]): File {
  const sampleRate = 22050;
  const durationSec = 5.4;
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  const stepSamples = Math.floor(numSamples / track.notes.length);
  for (let i = 0; i < numSamples; i++) {
    const noteIdx = Math.min(track.notes.length - 1, Math.floor(i / stepSamples));
    const localT = (i % stepSamples) / sampleRate;
    const freq = track.notes[noteIdx];
    const env = Math.min(1, localT * 20) * Math.exp(-localT * 3.2);
    const val =
      (Math.sin(2 * Math.PI * freq * localT) * 0.65 +
        Math.sin(2 * Math.PI * (freq * 1.5) * localT) * 0.2) *
      env;
    const pcm = Math.max(-1, Math.min(1, val)) * 0.55;
    view.setInt16(44 + i * 2, Math.round(pcm * 32767), true);
  }

  return new File([buffer], `${track.id}.wav`, { type: 'audio/wav' });
}

async function stitchImagesToCollageFile(files: File[]): Promise<File> {
  const picked = files.slice(0, 4);
  const loaded = await Promise.all(
    picked.map(
      (f) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const url = URL.createObjectURL(f);
          const img = new Image();
          img.onload = () => {
            URL.revokeObjectURL(url);
            resolve(img);
          };
          img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Failed to load one of the collage photos.'));
          };
          img.src = url;
        })
    )
  );

  const W = 1080;
  const H = 1350;
  const gap = 12;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  const drawCover = (img: HTMLImageElement, x: number, y: number, w: number, h: number) => {
    const imgRatio = img.width / img.height;
    const boxRatio = w / h;
    let sx = 0;
    let sy = 0;
    let sw = img.width;
    let sh = img.height;
    if (imgRatio > boxRatio) {
      sw = img.height * boxRatio;
      sx = (img.width - sw) / 2;
    } else {
      sh = img.width / boxRatio;
      sy = (img.height - sh) / 2;
    }
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  };

  if (loaded.length === 1) {
    drawCover(loaded[0], 0, 0, W, H);
  } else if (loaded.length === 2) {
    const cellH = (H - gap) / 2;
    drawCover(loaded[0], 0, 0, W, cellH);
    drawCover(loaded[1], 0, cellH + gap, W, cellH);
  } else if (loaded.length === 3) {
    const topH = Math.floor(H * 0.54);
    const botH = H - topH - gap;
    const halfW = (W - gap) / 2;
    drawCover(loaded[0], 0, 0, W, topH);
    drawCover(loaded[1], 0, topH + gap, halfW, botH);
    drawCover(loaded[2], halfW + gap, topH + gap, halfW, botH);
  } else {
    const halfW = (W - gap) / 2;
    const halfH = (H - gap) / 2;
    drawCover(loaded[0], 0, 0, halfW, halfH);
    drawCover(loaded[1], halfW + gap, 0, halfW, halfH);
    drawCover(loaded[2], 0, halfH + gap, halfW, halfH);
    drawCover(loaded[3], halfW + gap, halfH + gap, halfW, halfH);
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Could not build collage image.'))),
      'image/jpeg',
      0.86
    );
  });

  return new File([blob], `status_collage_${Date.now()}.jpg`, { type: 'image/jpeg' });
}

function formatRelativeTime(ms: number): string {
  const diffSec = Math.max(1, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

function formatClockSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

// ============================================================
// 1. Compact WhatsApp-Style Status Strip (Sidebar Top)
// ============================================================
interface FamilyStatusStripProps {
  currentUser: User | null;
  myGroup: StatusAuthorGroup | null;
  otherGroups: StatusAuthorGroup[];
  onAddStatus: () => void;
  onOpenGroup: (authorId: string) => void;
}

export const FamilyStatusStrip: React.FC<FamilyStatusStripProps> = ({
  currentUser,
  myGroup,
  otherGroups,
  onAddStatus,
  onOpenGroup,
}) => {
  const hasMyStatus = Boolean(myGroup && myGroup.statuses.length > 0);
  const userName = currentUser?.name || currentUser?.fullName || 'Me';
  const userAvatar = currentUser?.avatar || currentUser?.profileImage;

  return (
    <div className="px-3.5 sm:px-4 py-2 border-b border-slate-100 dark:border-slate-800/80 bg-white dark:bg-slate-900 shrink-0">
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
          Status
        </span>
        <button
          type="button"
          onClick={onAddStatus}
          className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-0.5 cursor-pointer"
        >
          <Plus className="w-3 h-3" />
          <span>Add</span>
        </button>
      </div>

      <div className="flex items-center gap-3 overflow-x-auto no-scrollbar pb-0.5">
        {/* My Status Circle */}
        <div className="flex flex-col items-center gap-1 shrink-0 w-14">
          <div className="relative">
            <button
              type="button"
              onClick={() =>
                hasMyStatus && myGroup ? onOpenGroup(myGroup.authorId) : onAddStatus()
              }
              className={`p-[2px] rounded-full transition-transform active:scale-95 cursor-pointer ${
                hasMyStatus
                  ? 'ring-2 ring-emerald-500 ring-offset-1 ring-offset-white dark:ring-offset-slate-900'
                  : ''
              }`}
              title={hasMyStatus ? 'View my status' : 'Add status update'}
              aria-label={hasMyStatus ? 'View my status' : 'Add status update'}
            >
              <Avatar src={userAvatar} name={userName} size="md" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddStatus();
              }}
              className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white border-2 border-white dark:border-slate-900 flex items-center justify-center shadow-xs cursor-pointer"
              title="Post new status"
              aria-label="Post new status"
            >
              <Plus className="w-3 h-3 stroke-[3]" />
            </button>
          </div>
          <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300 truncate w-full text-center">
            My status
          </span>
        </div>

        {/* Family Member Status Circles */}
        {otherGroups.map((group) => (
          <button
            key={group.authorId}
            type="button"
            onClick={() => onOpenGroup(group.authorId)}
            className="flex flex-col items-center gap-1 shrink-0 w-14 cursor-pointer group"
            title={`${group.authorName} · ${group.statuses.length} update(s)`}
          >
            <div
              className={`p-[2px] rounded-full transition-transform group-active:scale-95 ${
                group.hasUnviewed
                  ? 'ring-2 ring-emerald-500 ring-offset-1 ring-offset-white dark:ring-offset-slate-900'
                  : 'ring-2 ring-slate-300 dark:ring-slate-700 ring-offset-1 ring-offset-white dark:ring-offset-slate-900'
              }`}
            >
              <Avatar src={group.authorAvatar} name={group.authorName} size="md" />
            </div>
            <span
              className={`text-[11px] truncate w-full text-center ${
                group.hasUnviewed
                  ? 'font-bold text-slate-900 dark:text-white'
                  : 'font-medium text-slate-500 dark:text-slate-400'
              }`}
            >
              {group.authorName.split(' ')[0]}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};

// ============================================================
// 2. WhatsApp-Style "Add status" Picker Sheet (Image 3)
// ============================================================
interface AddStatusPickerSheetProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectMode: (mode: StatusComposerMode, preloadedFile?: File) => void;
  onOpenCamera: () => void;
}

export const AddStatusPickerSheet: React.FC<AddStatusPickerSheetProps> = ({
  isOpen,
  onClose,
  onSelectMode,
  onOpenCamera,
}) => {
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const layoutInputRef = useRef<HTMLInputElement | null>(null);
  const [buildingLayout, setBuildingLayout] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) setErrorMsg(null);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSingleImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    onClose();
    onSelectMode('image', file);
  };

  const handleSingleVideo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    onClose();
    onSelectMode('video', file);
  };

  const handleLayoutFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files || []);
    e.target.value = '';
    if (list.length === 0) return;
    setErrorMsg(null);
    setBuildingLayout(true);
    try {
      const stitched = await stitchImagesToCollageFile(list);
      onClose();
      onSelectMode('image', stitched);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not create collage layout.');
    } finally {
      setBuildingLayout(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[92] bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4 animate-in fade-in duration-150">
      <div className="w-full sm:max-w-lg h-[92dvh] sm:h-auto sm:max-h-[88dvh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200/70 dark:border-slate-800 flex flex-col overflow-hidden">
        {/* Grab handle on mobile */}
        <div className="pt-2.5 pb-1 flex justify-center sm:hidden">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        {/* Top Header: X + "Add status" */}
        <div className="px-4 py-3 flex items-center justify-between border-b border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Add status</h2>
          <div className="w-9" />
        </div>

        {/* 4 Circular Quick Mode Buttons: Text | Music | Layout | Voice */}
        <div className="px-4 py-5 grid grid-cols-4 gap-3 border-b border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              onClose();
              onSelectMode('text');
            }}
            className="flex flex-col items-center gap-2 group cursor-pointer"
          >
            <span className="w-14 h-14 rounded-full bg-slate-100 dark:bg-slate-800 group-hover:bg-emerald-50 dark:group-hover:bg-emerald-950/60 text-slate-800 dark:text-slate-100 group-hover:text-emerald-600 flex items-center justify-center transition-colors">
              <Pencil className="w-5 h-5" />
            </span>
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Text</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onSelectMode('music');
            }}
            className="flex flex-col items-center gap-2 group cursor-pointer"
          >
            <span className="w-14 h-14 rounded-full bg-slate-100 dark:bg-slate-800 group-hover:bg-emerald-50 dark:group-hover:bg-emerald-950/60 text-slate-800 dark:text-slate-100 group-hover:text-emerald-600 flex items-center justify-center transition-colors">
              <Music className="w-5 h-5" />
            </span>
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Music</span>
          </button>

          <button
            type="button"
            disabled={buildingLayout}
            onClick={() => layoutInputRef.current?.click()}
            className="flex flex-col items-center gap-2 group cursor-pointer disabled:opacity-50"
          >
            <span className="w-14 h-14 rounded-full bg-slate-100 dark:bg-slate-800 group-hover:bg-emerald-50 dark:group-hover:bg-emerald-950/60 text-slate-800 dark:text-slate-100 group-hover:text-emerald-600 flex items-center justify-center transition-colors">
              {buildingLayout ? (
                <Loader2 className="w-5 h-5 animate-spin text-emerald-600" />
              ) : (
                <LayoutGrid className="w-5 h-5" />
              )}
            </span>
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Layout</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onSelectMode('voice');
            }}
            className="flex flex-col items-center gap-2 group cursor-pointer"
          >
            <span className="w-14 h-14 rounded-full bg-slate-100 dark:bg-slate-800 group-hover:bg-emerald-50 dark:group-hover:bg-emerald-950/60 text-slate-800 dark:text-slate-100 group-hover:text-emerald-600 flex items-center justify-center transition-colors">
              <Mic className="w-5 h-5" />
            </span>
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Voice</span>
          </button>
        </div>

        {/* Media Pickers Section (Recents / Camera / Photos / Videos) */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-slate-900 dark:text-white">
              Camera & Gallery
            </span>
            <span className="text-[11px] text-slate-400">24h family status</span>
          </div>

          {errorMsg && (
            <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{errorMsg}</p>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {/* Camera Tile */}
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCamera();
              }}
              className="aspect-square rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:border-emerald-400 dark:hover:border-emerald-600 flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <Camera className="w-6 h-6" />
              </div>
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">Camera</span>
            </button>

            {/* Choose Photo Tile */}
            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              className="aspect-square rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:border-emerald-400 dark:hover:border-emerald-600 flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <div className="w-12 h-12 rounded-full bg-indigo-100 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                <ImageIcon className="w-6 h-6" />
              </div>
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Choose Photo
              </span>
            </button>

            {/* Short Video Tile */}
            <button
              type="button"
              onClick={() => videoInputRef.current?.click()}
              className="aspect-square rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:border-emerald-400 dark:hover:border-emerald-600 flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <div className="w-12 h-12 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                <Film className="w-6 h-6" />
              </div>
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Short Video
              </span>
            </button>
          </div>

          <button
            type="button"
            disabled={buildingLayout}
            onClick={() => layoutInputRef.current?.click()}
            className="w-full py-3 px-4 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
          >
            <LayoutGrid className="w-4 h-4 text-emerald-600" />
            <span>Select 2 to 4 photos for a Collage Layout</span>
          </button>

          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            onChange={handleSingleImage}
            className="hidden"
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/*"
            onChange={handleSingleVideo}
            className="hidden"
          />
          <input
            ref={layoutInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleLayoutFiles}
            className="hidden"
          />
        </div>
      </div>
    </div>
  );
};

// ============================================================
// 3. Full-Screen Status Composer (Text / Photo / Video / Voice / Music)
// ============================================================
interface StatusComposerModalProps {
  isOpen: boolean;
  initialMode?: StatusComposerMode;
  initialFile?: File | null;
  onClose: () => void;
  onPublish: (payload: {
    kind: FamilyStatusKind;
    text?: string;
    file?: File;
    bgColor?: string;
    onProgress?: (pct: number) => void;
  }) => Promise<void>;
}

export const StatusComposerModal: React.FC<StatusComposerModalProps> = ({
  isOpen,
  initialMode = 'text',
  initialFile = null,
  onClose,
  onPublish,
}) => {
  const [mode, setMode] = useState<StatusComposerMode>(initialMode);
  const [text, setText] = useState('');
  const [bgColor, setBgColor] = useState(STATUS_BG_PRESETS[0]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);

  // Voice recording state
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceTimerRef = useRef<number | null>(null);

  // Music selection state
  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(BUILTIN_MUSIC_TRACKS[0].id);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  const stopVoiceHardware = () => {
    if (voiceTimerRef.current) {
      window.clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    try {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    } catch {
      // ignore
    }
    recorderRef.current = null;
    if (voiceStreamRef.current) {
      voiceStreamRef.current.getTracks().forEach((t) => t.stop());
      voiceStreamRef.current = null;
    }
    setIsRecordingVoice(false);
  };

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setErrorMsg(null);
      setPublishing(false);
      setUploadPct(0);

      if (initialFile) {
        const objUrl = URL.createObjectURL(initialFile);
        setSelectedFile(initialFile);
        setPreviewUrl(objUrl);
      } else if (initialMode === 'music') {
        const defaultTrack = BUILTIN_MUSIC_TRACKS[0];
        const file = createMelodicWavFile(defaultTrack);
        setSelectedTrackId(defaultTrack.id);
        setBgColor(defaultTrack.bgColor);
        setSelectedFile(file);
        setPreviewUrl(URL.createObjectURL(file));
        setText(defaultTrack.title);
      } else {
        setSelectedFile(null);
        setPreviewUrl('');
      }
      return;
    }

    stopVoiceHardware();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setMode(initialMode);
    setText('');
    setSelectedFile(null);
    setPreviewUrl('');
    setErrorMsg(null);
    setPublishing(false);
    setUploadPct(0);
    setVoiceSeconds(0);
  }, [isOpen, initialMode, initialFile]);

  useEffect(() => {
    return () => {
      stopVoiceHardware();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  if (!isOpen) return null;

  const assignFile = (file: File, nextMode: StatusComposerMode) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setMode(nextMode);
    setErrorMsg(null);
  };

  const handleFileChange = (
    e: React.ChangeEvent<HTMLInputElement>,
    expectedMode: 'image' | 'video' | 'music'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);

    if (file.size > 24 * 1024 * 1024) {
      setErrorMsg('File size must be under 24 MB.');
      return;
    }

    if (expectedMode === 'video') {
      const objUrl = URL.createObjectURL(file);
      const probe = document.createElement('video');
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => {
        const dur = probe.duration;
        if (dur && isFinite(dur) && dur > 31) {
          URL.revokeObjectURL(objUrl);
          setErrorMsg('Short status videos must be 30 seconds or less.');
          return;
        }
        URL.revokeObjectURL(objUrl);
        assignFile(file, 'video');
      };
      probe.onerror = () => {
        URL.revokeObjectURL(objUrl);
        assignFile(file, 'video');
      };
      probe.src = objUrl;
      return;
    }

    if (expectedMode === 'music') {
      setSelectedTrackId(null);
      if (!text.trim()) {
        setText(file.name.replace(/\.[^.]+$/, ''));
      }
    }

    assignFile(file, expectedMode);
  };

  const handleStartVoiceRecording = async () => {
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      voiceStreamRef.current = stream;
      voiceChunksRef.current = [];

      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
      const mimeType =
        preferredTypes.find((t) =>
          typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)
        ) || '';

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          voiceChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const finalType = recorder.mimeType || 'audio/webm';
        const ext = finalType.includes('mp4') ? 'm4a' : 'webm';
        const blob = new Blob(voiceChunksRef.current, { type: finalType });
        if (voiceStreamRef.current) {
          voiceStreamRef.current.getTracks().forEach((t) => t.stop());
          voiceStreamRef.current = null;
        }
        if (blob.size > 500) {
          const voiceFile = new File([blob], `voice_status_${Date.now()}.${ext}`, {
            type: finalType,
          });
          assignFile(voiceFile, 'voice');
        }
      };

      recorder.start();
      setIsRecordingVoice(true);
      setVoiceSeconds(0);
      voiceTimerRef.current = window.setInterval(() => {
        setVoiceSeconds((s) => {
          if (s >= 29) {
            stopVoiceRecording();
            return 30;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      setErrorMsg('Microphone permission denied. Please enable mic access.');
    }
  };

  const stopVoiceRecording = () => {
    if (voiceTimerRef.current) {
      window.clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setIsRecordingVoice(false);
  };

  const handleSelectBuiltinTrack = (track: (typeof BUILTIN_MUSIC_TRACKS)[number]) => {
    const file = createMelodicWavFile(track);
    setSelectedTrackId(track.id);
    setBgColor(track.bgColor);
    setText(track.title);
    assignFile(file, 'music');
  };

  const switchMode = (nextMode: StatusComposerMode) => {
    stopVoiceHardware();
    setErrorMsg(null);
    setMode(nextMode);
    if (nextMode === 'music' && !selectedFile) {
      handleSelectBuiltinTrack(BUILTIN_MUSIC_TRACKS[0]);
    } else if (nextMode === 'text') {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setSelectedFile(null);
      setPreviewUrl('');
    } else if (nextMode === 'image' && (!selectedFile || !selectedFile.type.startsWith('image/'))) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setSelectedFile(null);
      setPreviewUrl('');
    } else if (nextMode === 'video' && (!selectedFile || !selectedFile.type.startsWith('video/'))) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setSelectedFile(null);
      setPreviewUrl('');
    } else if (nextMode === 'voice' && (!selectedFile || !selectedFile.type.startsWith('audio/'))) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setSelectedFile(null);
      setPreviewUrl('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const publishKind: FamilyStatusKind =
      mode === 'voice' || mode === 'music' ? 'audio' : mode;

    if (publishKind === 'text' && !text.trim()) {
      setErrorMsg('Write something to share on your status.');
      return;
    }
    if (publishKind !== 'text' && !selectedFile) {
      setErrorMsg(
        mode === 'image'
          ? 'Choose a photo first.'
          : mode === 'video'
          ? 'Choose a short video first.'
          : mode === 'voice'
          ? 'Record your voice note first.'
          : 'Pick a music track or audio clip first.'
      );
      return;
    }

    setPublishing(true);
    setUploadPct(0);
    try {
      await onPublish({
        kind: publishKind,
        text: text.trim(),
        file: selectedFile || undefined,
        bgColor,
        onProgress: setUploadPct,
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not post status. Please try again.');
    } finally {
      setPublishing(false);
    }
  };

  const isColoredStage = mode === 'text' || mode === 'voice' || mode === 'music';

  return (
    <div
      className="fixed inset-0 z-[95] flex flex-col text-white animate-in fade-in duration-150 select-none"
      style={{ backgroundColor: isColoredStage ? bgColor : '#09090b' }}
    >
      {/* Top Bar */}
      <div className="px-3 sm:px-5 pt-3 pb-2.5 flex items-center justify-between gap-2 bg-gradient-to-b from-black/55 to-transparent z-20 shrink-0">
        <button
          type="button"
          onClick={() => {
            stopVoiceHardware();
            onClose();
          }}
          disabled={publishing}
          className="w-10 h-10 rounded-full bg-black/35 hover:bg-black/55 flex items-center justify-center cursor-pointer"
          aria-label="Close composer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Compact Mode Switcher Pills */}
        <div className="flex items-center gap-1 bg-black/35 backdrop-blur-md px-1.5 py-1 rounded-full overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'text', label: 'Text', icon: Type },
              { id: 'image', label: 'Photo', icon: ImageIcon },
              { id: 'video', label: 'Video', icon: Film },
              { id: 'voice', label: 'Voice', icon: Mic },
              { id: 'music', label: 'Music', icon: Music },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchMode(item.id)}
                className={`px-2.5 py-1.5 rounded-full text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer shrink-0 ${
                  active ? 'bg-white text-slate-900' : 'text-white/80 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Color Cycle button for Text / Voice / Music */}
        {isColoredStage ? (
          <button
            type="button"
            onClick={() => {
              const idx = STATUS_BG_PRESETS.indexOf(bgColor);
              setBgColor(STATUS_BG_PRESETS[(idx + 1) % STATUS_BG_PRESETS.length]);
            }}
            className="w-10 h-10 rounded-full bg-black/35 hover:bg-black/55 flex items-center justify-center cursor-pointer"
            title="Change background color"
            aria-label="Change background color"
          >
            <span
              className="w-5 h-5 rounded-full border-2 border-white shadow-xs"
              style={{ backgroundColor: bgColor }}
            />
          </button>
        ) : (
          <div className="w-10" />
        )}
      </div>

      {/* Main Full-Screen Canvas Stage */}
      <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0">
        <div className="flex-1 flex flex-col items-center justify-center px-5 py-4 overflow-y-auto">
          {mode === 'text' && (
            <div className="w-full max-w-xl flex flex-col items-center gap-6">
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={350}
                rows={5}
                placeholder="Type a status for your family..."
                className="w-full bg-transparent text-white placeholder:text-white/55 text-center text-2xl sm:text-3xl font-extrabold resize-none focus:outline-none leading-snug"
                autoFocus
              />

              <div className="flex items-center justify-center gap-2.5">
                {STATUS_BG_PRESETS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setBgColor(c)}
                    className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer ${
                      bgColor === c ? 'border-white scale-115 shadow-md' : 'border-white/50'
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label="Select color"
                  />
                ))}
              </div>
            </div>
          )}

          {mode === 'image' && (
            <div className="w-full h-full flex flex-col items-center justify-center gap-4">
              {previewUrl ? (
                <div className="relative max-h-[65dvh] max-w-full flex items-center justify-center">
                  <img
                    src={previewUrl}
                    alt="Status preview"
                    className="max-h-[65dvh] max-w-full rounded-2xl object-contain shadow-2xl"
                  />
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    className="absolute top-3 right-3 px-3 py-1.5 rounded-full bg-black/65 hover:bg-black/80 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" /> Change photo
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="w-full max-w-sm py-16 rounded-3xl border-2 border-dashed border-white/25 bg-white/5 hover:bg-white/10 flex flex-col items-center gap-3 cursor-pointer"
                >
                  <ImageIcon className="w-11 h-11 text-emerald-400" />
                  <span className="text-sm font-bold">Tap to select a photo</span>
                </button>
              )}
            </div>
          )}

          {mode === 'video' && (
            <div className="w-full h-full flex flex-col items-center justify-center gap-4">
              {previewUrl ? (
                <div className="relative max-h-[65dvh] w-full max-w-xl flex items-center justify-center">
                  <video
                    src={previewUrl}
                    controls
                    playsInline
                    className="max-h-[65dvh] w-full rounded-2xl bg-black"
                  />
                  <button
                    type="button"
                    onClick={() => videoInputRef.current?.click()}
                    className="absolute top-3 right-3 px-3 py-1.5 rounded-full bg-black/65 hover:bg-black/80 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Film className="w-3.5 h-3.5" /> Change video
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => videoInputRef.current?.click()}
                  className="w-full max-w-sm py-16 rounded-3xl border-2 border-dashed border-white/25 bg-white/5 hover:bg-white/10 flex flex-col items-center gap-3 cursor-pointer"
                >
                  <Film className="w-11 h-11 text-emerald-400" />
                  <span className="text-sm font-bold">Tap to choose a short video (max 30s)</span>
                </button>
              )}
            </div>
          )}

          {mode === 'voice' && (
            <div className="w-full max-w-md flex flex-col items-center gap-5 text-center">
              <div
                className={`w-28 h-28 rounded-full flex items-center justify-center border-4 border-white/30 transition-all ${
                  isRecordingVoice ? 'bg-rose-500 animate-pulse scale-105' : 'bg-white/15'
                }`}
              >
                <Mic className="w-12 h-12 text-white" />
              </div>

              <div>
                <p className="text-3xl font-extrabold tabular-nums">
                  {formatClockSeconds(voiceSeconds)}
                </p>
                <p className="text-xs text-white/75 mt-1">
                  {isRecordingVoice
                    ? 'Recording voice status... Tap Stop when ready'
                    : selectedFile
                    ? 'Voice clip ready to share with your family'
                    : 'Tap the mic below to record up to 30 seconds'}
                </p>
              </div>

              {previewUrl && !isRecordingVoice && (
                <audio src={previewUrl} controls className="w-full max-w-xs" />
              )}

              <div className="flex items-center gap-3">
                {!isRecordingVoice ? (
                  <button
                    type="button"
                    onClick={handleStartVoiceRecording}
                    className="px-6 py-3 rounded-full bg-white text-slate-900 font-extrabold text-sm flex items-center gap-2 shadow-xl cursor-pointer hover:scale-105 transition-transform"
                  >
                    {selectedFile ? (
                      <>
                        <RotateCcw className="w-4 h-4" /> Re-record
                      </>
                    ) : (
                      <>
                        <Mic className="w-4 h-4 text-rose-600" /> Start Recording
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopVoiceRecording}
                    className="px-6 py-3 rounded-full bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-sm flex items-center gap-2 shadow-xl cursor-pointer"
                  >
                    <Square className="w-4 h-4 fill-current" /> Stop Recording
                  </button>
                )}
              </div>
            </div>
          )}

          {mode === 'music' && (
            <div className="w-full max-w-md flex flex-col items-center gap-4">
              <div className="w-20 h-20 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shadow-lg">
                <Music className="w-10 h-10 text-white" />
              </div>

              <div className="w-full space-y-2">
                {BUILTIN_MUSIC_TRACKS.map((tr) => {
                  const chosen = selectedTrackId === tr.id;
                  return (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => handleSelectBuiltinTrack(tr)}
                      className={`w-full px-4 py-3 rounded-2xl border flex items-center justify-between text-left transition-all cursor-pointer ${
                        chosen
                          ? 'bg-white text-slate-900 border-white shadow-lg'
                          : 'bg-black/25 text-white border-white/20 hover:bg-black/35'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold truncate">{tr.title}</p>
                        <p
                          className={`text-[11px] truncate ${
                            chosen ? 'text-slate-500' : 'text-white/70'
                          }`}
                        >
                          {tr.subtitle}
                        </p>
                      </div>
                      {chosen && <Check className="w-5 h-5 text-emerald-600 shrink-0" />}
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => audioInputRef.current?.click()}
                  className="w-full px-4 py-3 rounded-2xl border border-dashed border-white/35 bg-black/20 hover:bg-black/30 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>
                    {selectedTrackId === null && selectedFile
                      ? `Selected: ${selectedFile.name}`
                      : 'Or upload your own audio / song clip'}
                  </span>
                </button>
              </div>

              {previewUrl && <audio src={previewUrl} controls className="w-full" />}
            </div>
          )}

          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => handleFileChange(e, 'image')}
            className="hidden"
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/*"
            onChange={(e) => handleFileChange(e, 'video')}
            className="hidden"
          />
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*"
            onChange={(e) => handleFileChange(e, 'music')}
            className="hidden"
          />
        </div>

        {/* Bottom Caption + Upload Progress + Share FAB Bar */}
        <div className="px-4 pt-2 pb-5 pb-safe bg-gradient-to-t from-black/75 via-black/45 to-transparent space-y-2.5 shrink-0">
          {publishing && mode !== 'text' && uploadPct > 0 && (
            <div className="max-w-xl mx-auto space-y-1">
              <div className="flex justify-between text-[11px] font-bold text-emerald-300">
                <span>Uploading status...</span>
                <span>{uploadPct}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-white/20 overflow-hidden">
                <div
                  className="h-full bg-emerald-400 transition-all duration-150"
                  style={{ width: `${uploadPct}%` }}
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <p className="max-w-xl mx-auto text-center text-xs font-bold text-rose-300 bg-rose-950/70 px-3 py-1.5 rounded-full">
              {errorMsg}
            </p>
          )}

          <div className="max-w-xl mx-auto flex items-center gap-2.5">
            {mode !== 'text' ? (
              <input
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={160}
                placeholder={
                  mode === 'music'
                    ? 'Track title or mood caption...'
                    : mode === 'voice'
                    ? 'Add a note for your voice status...'
                    : 'Add a caption...'
                }
                className="flex-1 px-4 py-3 rounded-full bg-white/15 backdrop-blur-md text-sm text-white placeholder:text-white/60 border border-white/20 focus:outline-none focus:border-emerald-400"
              />
            ) : (
              <div className="flex-1 text-xs text-white/75 pl-1">
                Visible to family for 24 hours
              </div>
            )}

            <button
              type="submit"
              disabled={publishing || isRecordingVoice}
              className="h-12 px-5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm flex items-center gap-2 shadow-xl disabled:opacity-50 cursor-pointer shrink-0"
            >
              {publishing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Posting...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>Share</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};

// ============================================================
// 4. Full-Screen WhatsApp-Style Status Viewer Modal
// ============================================================
interface StatusViewerModalProps {
  groups: StatusAuthorGroup[];
  initialAuthorId: string | null;
  currentUserId: string;
  onClose: () => void;
  onMarkViewed: (status: FamilyStatus) => void;
  onDeleteStatus: (statusId: string) => Promise<void>;
}

export const StatusViewerModal: React.FC<StatusViewerModalProps> = ({
  groups,
  initialAuthorId,
  currentUserId,
  onClose,
  onMarkViewed,
  onDeleteStatus,
}) => {
  const [authorIndex, setAuthorIndex] = useState(0);
  const [slideIndex, setSlideIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [showViewersSheet, setShowViewersSheet] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!initialAuthorId) return;
    const idx = groups.findIndex((g) => g.authorId === initialAuthorId);
    if (idx >= 0) {
      setAuthorIndex(idx);
      const targetGroup = groups[idx];
      const firstUnviewedIdx = targetGroup.statuses.findIndex(
        (s) => s.senderId !== currentUserId && !s.viewers[currentUserId]
      );
      setSlideIndex(firstUnviewedIdx >= 0 ? firstUnviewedIdx : 0);
      setProgress(0);
      setShowViewersSheet(false);
      setIsPaused(false);
    }
  }, [initialAuthorId, groups.length]);

  const currentGroup = groups[authorIndex] || null;
  const currentStatus = currentGroup?.statuses[slideIndex] || null;

  useEffect(() => {
    if (!initialAuthorId || !currentStatus) return;
    if (currentStatus.senderId !== currentUserId && !currentStatus.viewers[currentUserId]) {
      onMarkViewed(currentStatus);
    }
  }, [initialAuthorId, currentStatus?.id]);

  const goNext = () => {
    if (!currentGroup) {
      onClose();
      return;
    }
    if (slideIndex + 1 < currentGroup.statuses.length) {
      setSlideIndex((i) => i + 1);
      setProgress(0);
      setShowViewersSheet(false);
    } else if (authorIndex + 1 < groups.length) {
      setAuthorIndex((i) => i + 1);
      setSlideIndex(0);
      setProgress(0);
      setShowViewersSheet(false);
    } else {
      onClose();
    }
  };

  const goPrev = () => {
    if (!currentGroup) return;
    if (slideIndex > 0) {
      setSlideIndex((i) => i - 1);
      setProgress(0);
      setShowViewersSheet(false);
    } else if (authorIndex > 0) {
      const prevGroup = groups[authorIndex - 1];
      setAuthorIndex((i) => i - 1);
      setSlideIndex(Math.max(0, prevGroup.statuses.length - 1));
      setProgress(0);
      setShowViewersSheet(false);
    } else {
      setProgress(0);
    }
  };

  // Auto-advance timer for text & photo slides
  useEffect(() => {
    if (!initialAuthorId || !currentStatus || isPaused || showViewersSheet) return;
    if (currentStatus.kind === 'video' || currentStatus.kind === 'audio') return;

    const durationMs = 5500;
    const startAt = Date.now() - (progress / 100) * durationMs;
    const iv = setInterval(() => {
      const elapsed = Date.now() - startAt;
      const pct = Math.min(100, (elapsed / durationMs) * 100);
      setProgress(pct);
      if (pct >= 100) {
        clearInterval(iv);
        goNext();
      }
    }, 60);

    return () => clearInterval(iv);
  }, [
    initialAuthorId,
    currentStatus?.id,
    currentStatus?.kind,
    isPaused,
    showViewersSheet,
  ]);

  // Sync video & audio pause/play
  useEffect(() => {
    const v = videoRef.current;
    if (v) {
      if (isPaused || showViewersSheet) {
        v.pause();
      } else {
        v.play().catch(() => {});
      }
    }
    const a = audioRef.current;
    if (a) {
      if (isPaused || showViewersSheet) {
        a.pause();
      } else {
        a.play().catch(() => {});
      }
    }
  }, [isPaused, showViewersSheet, currentStatus?.id]);

  const viewerList = useMemo(() => {
    if (!currentStatus) return [];
    return Object.values(currentStatus.viewers || {})
      .filter((v) => v.userId !== currentStatus.senderId)
      .sort(
        (a, b) => new Date(b.viewedAt).getTime() - new Date(a.viewedAt).getTime()
      );
  }, [currentStatus]);

  if (!initialAuthorId || !currentGroup || !currentStatus) return null;

  const isMine = currentStatus.senderId === currentUserId;

  const handleDelete = async () => {
    if (!isMine || deleting) return;
    setDeleting(true);
    try {
      await onDeleteStatus(currentStatus.id);
      if (currentGroup.statuses.length <= 1) {
        if (groups.length <= 1) onClose();
        else goNext();
      } else {
        setSlideIndex((i) => Math.max(0, i - 1));
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] bg-black text-white flex flex-col select-none animate-in fade-in duration-150">
      {/* Top Progress Bars + Author Header */}
      <div className="relative z-20 px-3 sm:px-5 pt-3 pb-2 bg-gradient-to-b from-black/75 to-transparent">
        <div className="max-w-xl mx-auto space-y-2.5">
          {/* Segmented Progress Bars */}
          <div className="flex items-center gap-1">
            {currentGroup.statuses.map((st, idx) => {
              const fill =
                idx < slideIndex ? 100 : idx === slideIndex ? progress : 0;
              return (
                <div
                  key={st.id}
                  className="flex-1 h-1 rounded-full bg-white/30 overflow-hidden"
                >
                  <div
                    className="h-full bg-white transition-[width] duration-75"
                    style={{ width: `${fill}%` }}
                  />
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Avatar
                src={currentGroup.authorAvatar}
                name={currentGroup.authorName}
                size="sm"
                className="ring-1 ring-white/40"
              />
              <div className="min-w-0">
                <p className="text-sm font-bold truncate">
                  {isMine ? 'My Status' : currentGroup.authorName}
                </p>
                <p className="text-[11px] text-white/70">
                  {formatRelativeTime(currentStatus.createdAtMs)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsPaused((p) => !p)}
                className="p-2 rounded-full bg-white/10 hover:bg-white/20 cursor-pointer"
                aria-label={isPaused ? 'Resume status' : 'Pause status'}
              >
                {isPaused ? (
                  <Play className="w-4 h-4 fill-current" />
                ) : (
                  <Pause className="w-4 h-4 fill-current" />
                )}
              </button>

              {isMine && (
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deleting}
                  className="p-2 rounded-full bg-white/10 hover:bg-rose-500/80 cursor-pointer disabled:opacity-50"
                  title="Delete status"
                  aria-label="Delete status"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-full bg-white/10 hover:bg-white/20 cursor-pointer"
                aria-label="Close status"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Slide Body + Tap Navigation Zones */}
      <div className="relative flex-1 flex items-center justify-center overflow-hidden">
        {currentStatus.kind === 'text' ? (
          <div
            className="w-full h-full flex items-center justify-center p-8"
            style={{ backgroundColor: currentStatus.bgColor || '#0f766e' }}
          >
            <p className="max-w-lg text-center text-2xl sm:text-3xl font-extrabold leading-relaxed whitespace-pre-wrap break-words">
              {currentStatus.text}
            </p>
          </div>
        ) : currentStatus.kind === 'image' ? (
          <img
            src={currentStatus.mediaUrl}
            alt="Family status"
            className="max-h-full max-w-full object-contain"
          />
        ) : currentStatus.kind === 'audio' ? (
          <div
            className="w-full h-full flex flex-col items-center justify-center p-8 gap-5"
            style={{ backgroundColor: currentStatus.bgColor || '#0f766e' }}
          >
            <div
              className={`w-28 h-28 rounded-full bg-white/20 border-2 border-white/40 flex items-center justify-center shadow-2xl ${
                !isPaused ? 'animate-pulse' : ''
              }`}
            >
              <Volume2 className="w-12 h-12 text-white" />
            </div>
            <div className="flex items-end gap-1 h-8">
              {[0.4, 0.9, 0.6, 1, 0.5, 0.85, 0.45, 0.75].map((h, i) => (
                <span
                  key={i}
                  className="w-1.5 rounded-full bg-white/80 transition-all"
                  style={{ height: `${Math.round(h * 28)}px` }}
                />
              ))}
            </div>
            {currentStatus.text && (
              <p className="max-w-md text-center text-xl font-extrabold">{currentStatus.text}</p>
            )}
            <audio
              ref={audioRef}
              key={currentStatus.id}
              src={currentStatus.mediaUrl}
              autoPlay
              playsInline
              onTimeUpdate={() => {
                const a = audioRef.current;
                if (a && a.duration && isFinite(a.duration)) {
                  setProgress(Math.min(100, (a.currentTime / a.duration) * 100));
                }
              }}
              onEnded={goNext}
              className="hidden"
            />
          </div>
        ) : (
          <video
            ref={videoRef}
            key={currentStatus.id}
            src={currentStatus.mediaUrl}
            autoPlay
            playsInline
            onTimeUpdate={() => {
              const v = videoRef.current;
              if (v && v.duration && isFinite(v.duration)) {
                setProgress(Math.min(100, (v.currentTime / v.duration) * 100));
              }
            }}
            onEnded={goNext}
            className="max-h-full max-w-full object-contain"
          />
        )}

        {/* Left / Right Tap Areas */}
        <button
          type="button"
          onClick={goPrev}
          className="absolute inset-y-0 left-0 w-1/3 z-10 cursor-pointer flex items-center justify-start pl-3 opacity-0 hover:opacity-100 transition-opacity"
          aria-label="Previous status"
        >
          <span className="p-2 rounded-full bg-black/40">
            <ChevronLeft className="w-5 h-5" />
          </span>
        </button>

        <button
          type="button"
          onClick={goNext}
          className="absolute inset-y-0 right-0 w-2/3 z-10 cursor-pointer flex items-center justify-end pr-3 opacity-0 hover:opacity-100 transition-opacity"
          aria-label="Next status"
        >
          <span className="p-2 rounded-full bg-black/40">
            <ChevronRight className="w-5 h-5" />
          </span>
        </button>
      </div>

      {/* Bottom Caption & Author Viewer Counter */}
      <div className="relative z-20 px-4 pb-6 pt-3 bg-gradient-to-t from-black/80 to-transparent flex flex-col items-center gap-3">
        {(currentStatus.kind === 'image' || currentStatus.kind === 'video') && currentStatus.text ? (
          <p className="max-w-lg text-center text-sm font-medium text-white bg-black/45 px-4 py-1.5 rounded-full">
            {currentStatus.text}
          </p>
        ) : null}

        {isMine && (
          <button
            type="button"
            onClick={() => setShowViewersSheet(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-xs font-bold cursor-pointer"
          >
            <Eye className="w-4 h-4 text-emerald-300" />
            <span>Seen by {viewerList.length}</span>
          </button>
        )}
      </div>

      {/* Seen-By Drawer for Status Author */}
      {isMine && showViewersSheet && (
        <div
          onClick={() => setShowViewersSheet(false)}
          className="fixed inset-0 z-30 bg-black/60 flex items-end justify-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl p-4 pb-6 max-h-[55vh] flex flex-col shadow-2xl animate-in slide-in-from-bottom-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-emerald-600" />
                <h4 className="text-sm font-extrabold">
                  Viewed by {viewerList.length}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setShowViewersSheet(false)}
                className="p-1 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {viewerList.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">
                No one has viewed this status yet.
              </p>
            ) : (
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 mt-1">
                {viewerList.map((viewer) => (
                  <div
                    key={viewer.userId}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar
                        src={viewer.userAvatar}
                        name={viewer.userName}
                        size="sm"
                      />
                      <span className="text-xs font-bold truncate">
                        {viewer.userName}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 shrink-0">
                      {viewer.viewedAt
                        ? new Date(viewer.viewedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================
// 5. Clean WhatsApp-Style Updates Tab View (No Pill CTA Clutter)
// ============================================================
const SegmentedStatusRingAvatar: React.FC<{
  src?: string;
  name: string;
  segments: number;
  hasUnviewed: boolean;
}> = ({ src, name, segments, hasUnviewed }) => {
  const count = Math.max(1, Math.min(segments, 12));
  const strokeColor = hasUnviewed ? '#22c55e' : '#94a3b8';
  const radius = 25;
  const circumference = 2 * Math.PI * radius;
  const gap = count > 1 ? 4.5 : 0;
  const dashLength = Math.max(4, circumference / count - gap);

  return (
    <div className="relative w-14 h-14 flex items-center justify-center shrink-0">
      <svg
        viewBox="0 0 56 56"
        className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
        aria-hidden="true"
      >
        <circle
          cx="28"
          cy="28"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeDasharray={count === 1 ? undefined : `${dashLength} ${gap}`}
        />
      </svg>
      <Avatar src={src} name={name} size="md" />
    </div>
  );
};

function formatStatusTimestamp(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();

  if (sameDay) {
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase();
  }
  return 'Yesterday';
}

interface FamilyUpdatesTabViewProps {
  currentUser: User | null;
  familyName?: string;
  familyAvatar?: string;
  memberCount: number;
  myGroup: StatusAuthorGroup | null;
  otherGroups: StatusAuthorGroup[];
  onAddTextStatus: () => void;
  onOpenAddStatusSheet: () => void;
  onOpenGroup: (authorId: string) => void;
  onOpenFamilyChat: () => void;
}

export const FamilyUpdatesTabView: React.FC<FamilyUpdatesTabViewProps> = ({
  currentUser,
  familyName,
  familyAvatar,
  memberCount,
  myGroup,
  otherGroups,
  onAddTextStatus,
  onOpenAddStatusSheet,
  onOpenGroup,
  onOpenFamilyChat,
}) => {
  const userName = currentUser?.name || currentUser?.fullName || 'Me';
  const userAvatar = currentUser?.avatar || currentUser?.profileImage;
  const hasMyStatus = Boolean(myGroup && myGroup.statuses.length > 0);
  const [privacyNoticeOpen, setPrivacyNoticeOpen] = useState(false);

  return (
    <div className="relative flex-1 flex flex-col overflow-hidden bg-white dark:bg-slate-900">
      <div className="flex-1 overflow-y-auto touch-scroll pb-28">
        {/* Status Section Header + Privacy Lock */}
        <div className="px-4 pt-3 pb-2 flex items-center justify-between">
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white tracking-tight">
            Status
          </h2>
          <button
            type="button"
            onClick={() => setPrivacyNoticeOpen((v) => !v)}
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer"
            title="Status privacy"
            aria-label="Status privacy"
          >
            <Lock className="w-4 h-4" />
          </button>
        </div>

        {privacyNoticeOpen && (
          <div className="mx-4 mb-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300">
            Status updates are visible only to members in your family space and expire automatically after 24 hours.
          </div>
        )}

        {/* Add Status / My Status Row (1-click profile icon opens Add Status sheet) */}
        <div className="px-4 py-2 flex items-center justify-between gap-3">
          <div className="flex-1 flex items-center gap-3.5 min-w-0">
            <button
              type="button"
              onClick={onOpenAddStatusSheet}
              className="relative shrink-0 cursor-pointer active:scale-95 transition-transform"
              title="Add status"
              aria-label="Add status"
            >
              {hasMyStatus && myGroup ? (
                <div className="relative">
                  <SegmentedStatusRingAvatar
                    src={userAvatar}
                    name={userName}
                    segments={myGroup.statuses.length}
                    hasUnviewed={true}
                  />
                  <span className="absolute bottom-0 right-0 w-5 h-5 rounded-full bg-emerald-600 text-white border-2 border-white dark:border-slate-900 flex items-center justify-center shadow-xs">
                    <Plus className="w-3 h-3 stroke-[3]" />
                  </span>
                </div>
              ) : (
                <div className="relative">
                  <Avatar src={userAvatar} name={userName} size="lg" />
                  <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-emerald-600 text-white border-2 border-white dark:border-slate-900 flex items-center justify-center shadow-xs">
                    <Plus className="w-3 h-3 stroke-[3]" />
                  </span>
                </div>
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                hasMyStatus && myGroup ? onOpenGroup(myGroup.authorId) : onOpenAddStatusSheet()
              }
              className="flex-1 text-left min-w-0 cursor-pointer"
            >
              <p className="text-[15px] font-bold text-slate-900 dark:text-white truncate">
                {hasMyStatus ? 'My status' : 'Add status'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {hasMyStatus && myGroup
                  ? `${myGroup.statuses.length} update${myGroup.statuses.length > 1 ? 's' : ''} · ${formatStatusTimestamp(myGroup.latestAtMs)}`
                  : 'Tap profile to add a status update'}
              </p>
            </button>
          </div>

          {hasMyStatus && (
            <button
              type="button"
              onClick={onOpenAddStatusSheet}
              className="px-3 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold hover:bg-emerald-100 cursor-pointer shrink-0"
            >
              + Add
            </button>
          )}
        </div>

        {/* Recent Updates List */}
        <div className="pt-2">
          <p className="px-4 pb-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            Recent updates
          </p>

          {otherGroups.length === 0 ? (
            <div className="px-4 py-6 text-center">
              <p className="text-xs text-slate-400 dark:text-slate-500">
                No recent updates from family members yet.
              </p>
            </div>
          ) : (
            <div>
              {otherGroups.map((group) => (
                <button
                  key={group.authorId}
                  type="button"
                  onClick={() => onOpenGroup(group.authorId)}
                  className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
                >
                  <SegmentedStatusRingAvatar
                    src={group.authorAvatar}
                    name={group.authorName}
                    segments={group.statuses.length}
                    hasUnviewed={group.hasUnviewed}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-bold text-slate-900 dark:text-slate-100 truncate">
                      {group.authorName}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                      {formatStatusTimestamp(group.latestAtMs)}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Family Channels Rhythm */}
        <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80">
          <div className="px-4 pb-2 flex items-center justify-between">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              Family Channels
            </h3>
          </div>

          <button
            type="button"
            onClick={onOpenFamilyChat}
            className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
          >
            {familyAvatar ? (
              <Avatar src={familyAvatar} name={familyName || 'Family'} size="md" />
            ) : (
              <div className="w-11 h-11 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                <Users className="w-5 h-5" />
              </div>
            )}
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[14px] font-bold text-slate-900 dark:text-slate-100 truncate">
                  {familyName || 'Family Group'}
                </p>
                <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                  Live
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5 flex items-center gap-1">
                <MessageSquare className="w-3 h-3 shrink-0" />
                <span>{memberCount} family members · Open group announcements</span>
              </p>
            </div>
          </button>
        </div>
      </div>

      {/* WhatsApp-Style Bottom-Right Floating Pencil + Camera Buttons */}
      <div className="absolute bottom-4 right-4 flex flex-col items-center gap-3 z-10">
        <button
          type="button"
          onClick={onAddTextStatus}
          className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 shadow-lg border border-slate-200/70 dark:border-slate-700 flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
          title="Write text status"
          aria-label="Write text status"
        >
          <Pencil className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onOpenAddStatusSheet}
          className="w-13 h-13 rounded-2xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 text-white shadow-xl flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
          title="Add status"
          aria-label="Add status"
        >
          <Camera className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
};
