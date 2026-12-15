import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../context/AuthContext';
import { useFamily } from '../../context/FamilyContext';
import { useToast } from '../../context/ToastContext';
import { chatService } from '../../services/chatService';
import { personalChatService } from '../../services/personalChatService';
import { useBackButtonClose } from '../../hooks/useOverlayDismiss';
import { PersonalChat } from '../../types';
import { Button } from '../ui/Button';
import { Avatar } from '../ui/Avatar';
import { WhatsAppImageEditorModal } from './WhatsAppImageEditorModal';
import {
  Camera,
  RefreshCw,
  Upload,
  Send,
  X,
  Users,
  FileText,
  Check,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Zap,
  ZapOff,
  Image as ImageIcon,
  Wand2,
} from 'lucide-react';

interface CameraShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  personalChats: PersonalChat[];
  chatRoomId: string;
  onSharedSuccess?: (destinationCount: number) => void;
  onCaptureDirect?: (file: File, captionText: string) => Promise<void>;
  directTargetLabel?: string;
}

interface ShareTarget {
  key: string;
  kind: 'family' | 'personal' | 'member';
  label: string;
  subtitle: string;
  avatar?: string;
  isGroup?: boolean;
  chat?: PersonalChat;
  member?: {
    id: string;
    name: string;
    avatar?: string;
    email?: string;
    role?: string;
  };
}

type CameraMode = 'video' | 'photo' | 'video_note';

const CAMERA_FILTERS: Array<{ id: string; label: string; css: string }> = [
  { id: 'normal', label: 'Normal', css: 'none' },
  { id: 'warm', label: 'Warm', css: 'sepia(0.24) saturate(1.25) brightness(1.04)' },
  { id: 'cool', label: 'Cool', css: 'hue-rotate(12deg) saturate(1.12) contrast(1.06)' },
  { id: 'vivid', label: 'Vivid', css: 'saturate(1.45) contrast(1.1)' },
  { id: 'bw', label: 'B&W', css: 'grayscale(1) contrast(1.15)' },
];

export const CameraShareModal: React.FC<CameraShareModalProps> = ({
  isOpen,
  onClose,
  personalChats,
  chatRoomId,
  onSharedSuccess,
  onCaptureDirect,
  directTargetLabel,
}) => {
  const { user } = useAuth();
  const { family, members } = useFamily();
  const { showError, showSuccess } = useToast();

  const videoPreviewRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<any>(null);
  const filePickerRef = useRef<HTMLInputElement>(null);

  const [cameraMode, setCameraMode] = useState<CameraMode>('photo');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [flashEnabled, setFlashEnabled] = useState(false);
  const [screenFlashOverlay, setScreenFlashOverlay] = useState(false);
  const [filterIdx, setFilterIdx] = useState(0);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isRecordingVideo, setIsRecordingVideo] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  // Captured / selected media state
  const [capturedFile, setCapturedFile] = useState<File | null>(null);
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null);
  const [showImageEditor, setShowImageEditor] = useState(false);
  const [caption, setCaption] = useState('');
  const [selectedTargetKeys, setSelectedTargetKeys] = useState<Record<string, boolean>>({});
  const [sending, setSending] = useState(false);

  const activeFilter = CAMERA_FILTERS[filterIdx];

  useBackButtonClose(isOpen && !sending && !showImageEditor, onClose, 'camera-share');

  const stopCameraStream = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraReady(false);
    setIsRecordingVideo(false);
  };

  const applyTorchConstraint = async (enable: boolean) => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    if (!track) return;
    try {
      const caps = (track.getCapabilities?.() || {}) as any;
      if (caps.torch) {
        await track.applyConstraints({ advanced: [{ torch: enable } as any] });
      }
    } catch {}
  };

  const startCameraStream = async (facing: 'environment' | 'user') => {
    stopCameraStream();
    setCameraError(null);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('Live camera preview is unavailable on this browser. Choose a photo or video below.');
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing },
          audio: true,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing },
          audio: false,
        });
      }

      streamRef.current = stream;
      if (videoPreviewRef.current) {
        videoPreviewRef.current.srcObject = stream;
        videoPreviewRef.current.muted = true;
        await videoPreviewRef.current.play().catch(() => {});
      }
      setCameraReady(true);
      if (flashEnabled) {
        void applyTorchConstraint(true);
      }
    } catch {
      setCameraError('Camera access blocked or unavailable. You can still upload from your gallery.');
    }
  };

  useEffect(() => {
    if (isOpen && !capturedFile) {
      startCameraStream(facingMode);
    }
    if (!isOpen) {
      stopCameraStream();
      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
      }
      setCapturedFile(null);
      setPreviewObjectUrl(null);
      setShowImageEditor(false);
      setCaption('');
      setSelectedTargetKeys({});
      setRecordSeconds(0);
      setFlashEnabled(false);
      setFilterIdx(0);
      setCameraMode('photo');
    }
    return () => {
      stopCameraStream();
    };
  }, [isOpen, facingMode]);

  useEffect(() => {
    if (cameraReady) {
      void applyTorchConstraint(flashEnabled);
    }
  }, [flashEnabled, cameraReady]);

  useEffect(() => {
    return () => {
      if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    };
  }, [previewObjectUrl]);

  const acceptCapturedMedia = (file: File) => {
    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    setCapturedFile(file);
    setPreviewObjectUrl(
      file.type.startsWith('image/') || file.type.startsWith('video/')
        ? URL.createObjectURL(file)
        : null
    );
    stopCameraStream();

    if (file.type.startsWith('image/')) {
      setShowImageEditor(true);
    }
  };

  const handleCapturePhoto = () => {
    const videoEl = videoPreviewRef.current;
    if (!videoEl || !cameraReady) return;

    const captureFrame = () => {
      const canvas = document.createElement('canvas');
      canvas.width = videoEl.videoWidth || 1280;
      canvas.height = videoEl.videoHeight || 720;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (activeFilter.css !== 'none') {
        ctx.filter = activeFilter.css;
      }
      if (facingMode === 'user') {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);

      canvas.toBlob(
        (blob) => {
          if (!blob) return;
          const file = new File([blob], `Photo_${Date.now()}.jpg`, { type: 'image/jpeg' });
          acceptCapturedMedia(file);
        },
        'image/jpeg',
        0.92
      );
    };

    if (flashEnabled) {
      setScreenFlashOverlay(true);
      setTimeout(() => {
        captureFrame();
        setScreenFlashOverlay(false);
      }, 140);
    } else {
      captureFrame();
    }
  };

  const handleToggleVideoRecord = () => {
    if (!streamRef.current) return;

    if (isRecordingVideo && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      if (timerRef.current) clearInterval(timerRef.current);
      setIsRecordingVideo(false);
      return;
    }

    try {
      recordedChunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
        ? 'video/webm;codecs=vp8,opus'
        : MediaRecorder.isTypeSupported('video/webm')
        ? 'video/webm'
        : 'video/mp4';

      const recorder = new MediaRecorder(streamRef.current, { mimeType });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          recordedChunksRef.current.push(e.data);
        }
      };

      recorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, {
          type: recorder.mimeType || 'video/webm',
        });
        const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
        const prefix = cameraMode === 'video_note' ? 'VideoNote' : 'Video';
        const file = new File([blob], `${prefix}_${Date.now()}.${ext}`, {
          type: blob.type || 'video/webm',
        });
        acceptCapturedMedia(file);
      };

      recorder.start();
      setIsRecordingVideo(true);
      setRecordSeconds(0);
      timerRef.current = setInterval(() => {
        setRecordSeconds((s) => {
          const next = s + 1;
          if (cameraMode === 'video_note' && next >= 60 && mediaRecorderRef.current?.state === 'recording') {
            mediaRecorderRef.current.stop();
            setIsRecordingVideo(false);
            if (timerRef.current) clearInterval(timerRef.current);
          }
          return next;
        });
      }, 1000);
    } catch {
      showError('Video recording is not supported on this device/browser.');
    }
  };

  const handlePrimaryShutter = () => {
    if (!cameraReady) return;
    if (cameraMode === 'photo') {
      handleCapturePhoto();
    } else {
      handleToggleVideoRecord();
    }
  };

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (filePickerRef.current) filePickerRef.current.value = '';
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      showError('File size exceeds 25MB limit.');
      return;
    }
    acceptCapturedMedia(file);
  };

  const handleRetake = () => {
    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    setCapturedFile(null);
    setPreviewObjectUrl(null);
    setShowImageEditor(false);
    setRecordSeconds(0);
    startCameraStream(facingMode);
  };

  // Build list of available Family Group + Private Groups + Direct Chats + Members
  const shareTargets = useMemo<ShareTarget[]>(() => {
    const list: ShareTarget[] = [];
    if (family) {
      list.push({
        key: 'family_group',
        kind: 'family',
        label: family.name || 'Family Group',
        subtitle: `Family Group • ${members.length} members`,
        avatar: family.photo || family.avatar,
        isGroup: true,
      });
    }

    const coveredMemberIds = new Set<string>();
    personalChats.forEach((c) => {
      const otherId = c.isGroup ? '' : c.participantIds.find((id) => id !== user?.id) || '';
      if (otherId) coveredMemberIds.add(otherId);
      const other = otherId ? c.participantDetails?.[otherId] : undefined;
      list.push({
        key: `pchat_${c.id}`,
        kind: 'personal',
        label: c.isGroup ? c.groupName || 'Private Group' : other?.name || 'Direct Chat',
        subtitle: c.isGroup ? `Group • ${c.participantIds.length} members` : 'Direct 1:1 chat',
        avatar: c.isGroup ? undefined : other?.avatar,
        isGroup: Boolean(c.isGroup),
        chat: c,
      });
    });

    members.forEach((m) => {
      const mId = m.userId || m.id;
      if (!mId || mId === user?.id || m.status === 'removed' || coveredMemberIds.has(mId)) return;
      list.push({
        key: `member_${mId}`,
        kind: 'member',
        label: m.userName || 'Family Member',
        subtitle: m.role || 'Member',
        avatar: m.userPhoto,
        member: {
          id: mId,
          name: m.userName || 'Family Member',
          avatar: m.userPhoto,
          email: m.userEmail,
          role: m.role,
        },
      });
    });

    return list;
  }, [family, members, personalChats, user?.id]);

  const selectedList = useMemo(
    () => shareTargets.filter((t) => selectedTargetKeys[t.key]),
    [shareTargets, selectedTargetKeys]
  );

  const toggleTarget = (key: string) => {
    setSelectedTargetKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSendToSelected = async (overrideFile?: File, overrideCaption?: string) => {
    const fileToSend = overrideFile || capturedFile;
    const captionToSend = (overrideCaption !== undefined ? overrideCaption : caption).trim();
    if (!fileToSend) return;

    if (onCaptureDirect) {
      setSending(true);
      try {
        await onCaptureDirect(fileToSend, captionToSend);
        onClose();
      } catch (err: any) {
        showError(err?.message || 'Could not send captured media.');
      } finally {
        setSending(false);
      }
      return;
    }

    if (!user || !family || selectedList.length === 0) return;
    setSending(true);
    try {
      for (const target of selectedList) {
        if (target.kind === 'family' && chatRoomId) {
          const att = await chatService.uploadAttachment({
            familyId: family.id,
            chatRoomId,
            file: fileToSend,
          });
          await chatService.sendMessage({
            chatRoomId,
            familyId: family.id,
            sender: user,
            text: captionToSend,
            attachments: [att],
          });
        } else if (target.kind === 'personal' && target.chat) {
          const chat = target.chat;
          const att = await personalChatService.uploadPersonalFile({
            familyId: chat.familyId || family.id,
            chatId: chat.id,
            file: fileToSend,
          });
          const otherId = chat.isGroup
            ? 'group'
            : chat.participantIds.find((id) => id !== user.id) || '';
          await personalChatService.sendPersonalMessage({
            chatId: chat.id,
            familyId: chat.familyId || family.id,
            sender: user,
            recipient: {
              id: otherId,
              name: target.label,
            },
            participantIds: chat.participantIds,
            text: captionToSend,
            attachments: [att],
            type: att.fileType === 'image' ? 'image' : 'file',
          });
        } else if (target.kind === 'member' && target.member) {
          const ensuredChat = await personalChatService.ensurePersonalChatExists({
            familyId: family.id,
            currentUser: user,
            otherMember: target.member,
          });
          const att = await personalChatService.uploadPersonalFile({
            familyId: family.id,
            chatId: ensuredChat.id,
            file: fileToSend,
          });
          await personalChatService.sendPersonalMessage({
            chatId: ensuredChat.id,
            familyId: family.id,
            sender: user,
            recipient: {
              id: target.member.id,
              name: target.member.name,
            },
            participantIds: ensuredChat.participantIds,
            text: captionToSend,
            attachments: [att],
            type: att.fileType === 'image' ? 'image' : 'file',
          });
        }
      }

      showSuccess(
        `Shared with ${selectedList.length} ${selectedList.length === 1 ? 'chat' : 'chats'}!`
      );
      if (onSharedSuccess) onSharedSuccess(selectedList.length);
      onClose();
    } catch (err: any) {
      showError(err?.message || 'Could not send media.');
    } finally {
      setSending(false);
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  if (!isOpen) return null;

  const hiddenPicker = (
    <input
      ref={filePickerRef}
      type="file"
      accept="image/*,video/*,.pdf,.doc,.docx,*"
      onChange={handleFilePicked}
      className="hidden"
    />
  );

  // WhatsApp Image Editor for captured or gallery image
  if (capturedFile && capturedFile.type.startsWith('image/') && showImageEditor) {
    return (
      <>
        {hiddenPicker}
        <WhatsAppImageEditorModal
          isOpen={true}
          file={capturedFile}
          initialCaption={caption}
          targetLabel={onCaptureDirect ? directTargetLabel || 'Current Chat' : 'Select Chats Next'}
          onClose={() => {
            if (onCaptureDirect) {
              handleRetake();
            } else {
              setShowImageEditor(false);
            }
          }}
          onSend={async (editedFile, editedCaption) => {
            if (onCaptureDirect) {
              await handleSendToSelected(editedFile, editedCaption);
            } else {
              if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
              setCapturedFile(editedFile);
              setPreviewObjectUrl(URL.createObjectURL(editedFile));
              setCaption(editedCaption);
              setShowImageEditor(false);
            }
          }}
        />
      </>
    );
  }

  // Full-Screen WhatsApp-Style Camera Viewport (matches reference Image 4)
  if (!capturedFile) {
    const cameraView = (
      <div className="fixed inset-0 z-[120] bg-black text-white flex flex-col select-none animate-in fade-in duration-150">
        {hiddenPicker}

        {screenFlashOverlay && (
          <div className="fixed inset-0 z-50 bg-white pointer-events-none" />
        )}

        {/* Top Bar: Left Close (X) + Center Mode/Rec Indicator + Right Flash Toggle */}
        <div className="absolute top-0 inset-x-0 z-30 flex items-center justify-between px-4 pt-4 pb-3 bg-gradient-to-b from-black/75 via-black/35 to-transparent">
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-xs flex items-center justify-center cursor-pointer transition-colors"
            aria-label="Close camera"
          >
            <X className="w-5 h-5" />
          </button>

          {isRecordingVideo ? (
            <div className="px-3.5 py-1.5 rounded-full bg-rose-600 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-lg">
              <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
              <span className="tabular-nums">{formatTimer(recordSeconds)}</span>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              {activeFilter.id !== 'normal' && (
                <span className="px-2.5 py-1 rounded-full bg-white/15 backdrop-blur-md text-[11px] font-bold">
                  {activeFilter.label}
                </span>
              )}
              {directTargetLabel && (
                <span className="px-2.5 py-1 rounded-full bg-black/40 backdrop-blur-md text-[11px] font-semibold text-white/85 truncate max-w-[160px]">
                  {directTargetLabel}
                </span>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setFlashEnabled((f) => !f)}
            className={`w-10 h-10 rounded-full backdrop-blur-xs flex items-center justify-center cursor-pointer transition-colors ${
              flashEnabled
                ? 'bg-amber-400 text-slate-950'
                : 'bg-black/45 hover:bg-black/65 text-white'
            }`}
            title={flashEnabled ? 'Flash On' : 'Flash Off'}
            aria-label={flashEnabled ? 'Turn flash off' : 'Turn flash on'}
          >
            {flashEnabled ? <Zap className="w-4.5 h-4.5 fill-current" /> : <ZapOff className="w-4.5 h-4.5" />}
          </button>
        </div>

        {/* Full-Screen Live Viewfinder (or Circular Video Note Mask) */}
        <div className="flex-1 min-h-0 relative flex items-center justify-center overflow-hidden bg-black">
          {cameraError ? (
            <div className="p-6 text-center space-y-4 max-w-sm z-10">
              <Camera className="w-12 h-12 text-slate-400 mx-auto" />
              <p className="text-sm text-slate-300 leading-relaxed">{cameraError}</p>
              <Button
                type="button"
                size="md"
                onClick={() => filePickerRef.current?.click()}
                icon={<Upload className="w-4 h-4" />}
              >
                Choose Photo, Video or File
              </Button>
            </div>
          ) : (
            <div
              className={
                cameraMode === 'video_note'
                  ? 'relative w-[min(78vw,340px)] aspect-square rounded-full overflow-hidden ring-4 ring-emerald-500/80 shadow-2xl transition-all duration-200'
                  : 'relative w-full h-full'
              }
            >
              <video
                ref={videoPreviewRef}
                playsInline
                autoPlay
                muted
                style={{
                  filter: activeFilter.css,
                  transform: facingMode === 'user' ? 'scaleX(-1)' : undefined,
                }}
                className="w-full h-full object-cover"
              />
              {!cameraReady && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/75">
                  <Loader2 className="w-8 h-8 text-emerald-400 animate-spin" />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom WhatsApp-Style Camera Bar (Gallery + Effects | Shutter | Flip) + Mode Tabs */}
        <div className="relative z-30 bg-gradient-to-t from-black via-black/90 to-transparent pt-4 pb-5 px-5 space-y-4 shrink-0 pb-safe">
          <div className="max-w-md mx-auto flex items-center justify-between gap-4">
            {/* Left: Gallery & Filter Effects */}
            <div className="flex items-center gap-2.5 min-w-[96px]">
              <button
                type="button"
                onClick={() => filePickerRef.current?.click()}
                className="w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-xs flex items-center justify-center cursor-pointer transition-colors"
                title="Open Gallery or Files"
                aria-label="Open gallery"
              >
                <ImageIcon className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => setFilterIdx((i) => (i + 1) % CAMERA_FILTERS.length)}
                className={`w-11 h-11 rounded-full backdrop-blur-xs flex items-center justify-center cursor-pointer transition-colors ${
                  filterIdx !== 0
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-white/15 hover:bg-white/25 text-white'
                }`}
                title={`Effects: ${activeFilter.label}`}
                aria-label="Cycle camera filter"
              >
                <Wand2 className="w-4.5 h-4.5" />
              </button>
            </div>

            {/* Center: Main Capture / Record Shutter */}
            <button
              type="button"
              disabled={!cameraReady}
              onClick={handlePrimaryShutter}
              className={`w-[74px] h-[74px] rounded-full border-[4px] p-1.5 flex items-center justify-center cursor-pointer active:scale-95 transition-all disabled:opacity-40 ${
                cameraMode === 'photo' ? 'border-white' : 'border-white/90'
              }`}
              title={
                cameraMode === 'photo'
                  ? 'Take Photo'
                  : isRecordingVideo
                  ? 'Stop Recording'
                  : 'Start Recording'
              }
              aria-label={
                cameraMode === 'photo'
                  ? 'Take Photo'
                  : isRecordingVideo
                  ? 'Stop Recording'
                  : 'Start Recording'
              }
            >
              {cameraMode === 'photo' ? (
                <span className="w-full h-full rounded-full bg-white block" />
              ) : isRecordingVideo ? (
                <span className="w-7 h-7 rounded-lg bg-rose-600 block animate-pulse" />
              ) : (
                <span className="w-full h-full rounded-full bg-rose-600 block" />
              )}
            </button>

            {/* Right: Camera Flip Front/Back */}
            <div className="flex items-center justify-end min-w-[96px]">
              <button
                type="button"
                disabled={isRecordingVideo}
                onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                className="w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-xs flex items-center justify-center cursor-pointer transition-colors disabled:opacity-40"
                title="Switch Front / Back Camera"
                aria-label="Flip camera"
              >
                <RefreshCw className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Mode Selector Pills Directly Under Shutter: Video | Photo | Video note */}
          <div className="flex items-center justify-center gap-2">
            {(
              [
                { id: 'video', label: 'Video' },
                { id: 'photo', label: 'Photo' },
                { id: 'video_note', label: 'Video note' },
              ] as const
            ).map((mode) => {
              const active = cameraMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  disabled={isRecordingVideo}
                  onClick={() => {
                    setCameraMode(mode.id);
                    if (mode.id === 'video_note') {
                      setFacingMode('user');
                    }
                  }}
                  className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'text-white/65 hover:text-white'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );

    return typeof document !== 'undefined' ? createPortal(cameraView, document.body) : cameraView;
  }

  // Full-Screen Preview & Share Destination View (for recorded video / non-image file / multi-chat image share)
  const previewView = (
    <div className="fixed inset-0 z-[125] bg-slate-950 text-white flex flex-col animate-in fade-in duration-150">
      {hiddenPicker}

      {/* Top Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => !sending && onClose()}
            className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
          <span className="text-sm font-extrabold">Preview & Send</span>
        </div>

        <div className="flex items-center gap-2">
          {capturedFile.type.startsWith('image/') && (
            <button
              type="button"
              onClick={() => setShowImageEditor(true)}
              disabled={sending}
              className="px-3 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" /> Edit
            </button>
          )}
          <button
            type="button"
            onClick={handleRetake}
            disabled={sending}
            className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Retake
          </button>
        </div>
      </div>

      {/* Center Media Preview */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        <div className="flex-1 min-h-[220px] flex items-center justify-center p-4 bg-black">
          {capturedFile.type.startsWith('image/') && previewObjectUrl ? (
            <img
              src={previewObjectUrl}
              alt={capturedFile.name}
              className="max-h-full max-w-full object-contain rounded-xl"
            />
          ) : capturedFile.type.startsWith('video/') && previewObjectUrl ? (
            <video
              src={previewObjectUrl}
              controls
              playsInline
              autoPlay
              className={`max-h-full max-w-full bg-black ${
                cameraMode === 'video_note' ? 'rounded-full aspect-square object-cover w-72 h-72' : 'rounded-xl'
              }`}
            />
          ) : (
            <div className="p-6 rounded-2xl bg-white/10 flex items-center gap-3">
              <FileText className="w-9 h-9 text-amber-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-bold truncate">{capturedFile.name}</p>
                <p className="text-xs text-slate-400">
                  {(capturedFile.size / 1024).toFixed(1)} KB
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Share Targets Sidebar when opened from main Camera FAB */}
        {!onCaptureDirect && (
          <div className="w-full lg:w-96 bg-slate-900 border-t lg:border-t-0 lg:border-l border-white/10 flex flex-col max-h-[42vh] lg:max-h-none">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <p className="text-xs font-bold text-slate-200">
                Send to chats ({selectedList.length} selected)
              </p>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-white/5">
              {shareTargets.map((target) => {
                const checked = Boolean(selectedTargetKeys[target.key]);
                return (
                  <div
                    key={target.key}
                    onClick={() => toggleTarget(target.key)}
                    className={`px-4 py-2.5 flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                      checked ? 'bg-emerald-950/50' : 'hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {target.isGroup && !target.avatar ? (
                        <div className="w-9 h-9 rounded-full bg-emerald-900/70 text-emerald-300 flex items-center justify-center shrink-0">
                          <Users className="w-4 h-4" />
                        </div>
                      ) : (
                        <Avatar src={target.avatar} name={target.label} size="sm" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate">{target.label}</p>
                        <p className="text-[10px] text-slate-400 truncate">{target.subtitle}</p>
                      </div>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center border shrink-0 transition-colors ${
                        checked ? 'bg-emerald-500 border-emerald-500 text-slate-950' : 'border-slate-500'
                      }`}
                    >
                      {checked && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Caption + Send */}
      <div className="px-4 py-3 bg-slate-900 border-t border-white/10 flex items-center gap-2.5 shrink-0 pb-safe">
        <input
          type="text"
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder="Add a caption..."
          className="flex-1 px-4 py-3 text-sm rounded-full bg-[#1F2C34] text-white placeholder:text-slate-400 border border-white/10 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
        />
        <button
          type="button"
          disabled={sending || (!onCaptureDirect && selectedList.length === 0)}
          onClick={() => handleSendToSelected()}
          className="w-12 h-12 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white flex items-center justify-center shadow-lg cursor-pointer disabled:opacity-40 shrink-0"
          title="Send"
          aria-label="Send"
        >
          {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5 ml-0.5" />}
        </button>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(previewView, document.body) : previewView;
};
