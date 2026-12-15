import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Paperclip,
  X,
  Smile,
  Keyboard,
  Loader2,
  Mic,
  Camera,
  Sparkles,
} from 'lucide-react';
import { Message, Attachment, User } from '../../types';
import { chatService } from '../../services/chatService';
import { StickerEmojiTray } from './StickerEmojiTray';
import { AIChatMagicPopover } from './AIChatMagicPopover';
import { CameraShareModal } from './CameraShareModal';
import { WhatsAppRecordingBar } from './WhatsAppRecordingBar';
import { WhatsAppImageEditorModal } from './WhatsAppImageEditorModal';
import { StagedAttachmentsTray } from './StagedAttachmentsTray';
import { useBackButtonClose, useClickOutside } from '../../hooks/useOverlayDismiss';
import { useWhatsAppVoiceRecorder } from '../../hooks/useWhatsAppVoiceRecorder';
import {
  StagedAttachmentItem,
  useStagedAttachments,
} from '../../hooks/useStagedAttachments';

interface MessageComposerProps {
  chatRoomId: string;
  familyId: string;
  currentUser: User;
  onSendMessage: (text: string, replyTo?: Message['replyTo'], attachments?: Attachment[]) => Promise<void>;
  replyingTo: Message | null;
  onCancelReply: () => void;
  recentMessages?: Array<{ senderName: string; text: string }>;
  familyName?: string;
}

export const MessageComposer: React.FC<MessageComposerProps> = ({
  chatRoomId,
  familyId,
  currentUser,
  onSendMessage,
  replyingTo,
  onCancelReply,
  recentMessages = [],
  familyName = 'Family Group',
}) => {
  const [isSending, setIsSending] = useState(false);
  const [text, setText] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState<number>(0);
  const [uploadError, setUploadError] = useState('');

  const [showTray, setShowTray] = useState(false);
  const [showAIMagic, setShowAIMagic] = useState(false);
  const [showDirectCamera, setShowDirectCamera] = useState(false);
  const [editingStagedItem, setEditingStagedItem] = useState<StagedAttachmentItem | null>(null);

  const {
    stagedItems,
    addFiles,
    replaceStagedFile,
    retryStagedItem,
    removeStagedItem,
    clearStagedItems,
    resolveReadyAttachments,
  } = useStagedAttachments({
    maxFileSizeBytes: 25 * 1024 * 1024,
    uploadFile: (file, onProgress) =>
      chatService.uploadAttachment({
        familyId,
        chatRoomId,
        file,
        onProgress,
      }),
    onValidationError: (msg) => setUploadError(msg),
  });

  // Voice-to-Text speech dictation state
  const [isListeningSpeech, setIsListeningSpeech] = useState(false);
  const speechRecRef = useRef<any>(null);

  const composerWrapperRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const typingTimerRef = useRef<any>(null);

  const {
    isRecording,
    isLocked: isRecordingLocked,
    isPaused: isRecordingPaused,
    viewOnce: voiceViewOnce,
    seconds: recordingSeconds,
    stream: recordingStream,
    dragOffset: recordingDragOffset,
    handleMicPointerDown,
    togglePause: togglePauseVoiceRecording,
    toggleViewOnce: toggleVoiceViewOnce,
    cancelRecording: cancelVoiceRecording,
    sendRecording: stopAndSendVoiceRecording,
  } = useWhatsAppVoiceRecorder({
    textareaRef,
    onError: (msg) => setUploadError(msg),
    onSendBlob: async (audioBlob, duration, { viewOnce }) => {
      setIsUploading(true);
      setUploadPercent(0);
      try {
        const audioAttachment = await chatService.uploadVoiceMessage({
          familyId,
          chatRoomId,
          blob: audioBlob,
          durationSeconds: duration,
          onProgress: (pct) => setUploadPercent(pct),
        });
        if (viewOnce) {
          audioAttachment.viewOnce = true;
        }
        await onSendMessage(
          `🎙️ Voice Message (${Math.round(duration)}s)`,
          replyingTo
            ? {
                id: replyingTo.id,
                senderName: replyingTo.senderName,
                text: replyingTo.text.slice(0, 80),
              }
            : undefined,
          [audioAttachment]
        );
        onCancelReply();
      } catch (err: any) {
        console.error('Failed to upload/send voice message:', err);
        setUploadError('Failed to send voice message. Please retry.');
      } finally {
        setIsUploading(false);
        setUploadPercent(0);
      }
    },
  });

  useClickOutside(
    composerWrapperRef,
    showTray || showAIMagic,
    () => {
      setShowTray(false);
      setShowAIMagic(false);
    }
  );
  useBackButtonClose(showTray, () => setShowTray(false), 'chat-tray');
  useBackButtonClose(showAIMagic, () => setShowAIMagic(false), 'chat-ai');

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  useEffect(() => {
    if (replyingTo) {
      textareaRef.current?.focus();
    }
  }, [replyingTo]);

  useEffect(() => {
    return () => {
      chatService.setTyping(chatRoomId, currentUser, false);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      if (speechRecRef.current) {
        try {
          speechRecRef.current.stop();
        } catch {}
      }
    };
  }, [chatRoomId, currentUser]);

  const resizeTextarea = () => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 120)}px`;
    }
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setText(val);
    resizeTextarea();

    chatService.setTyping(chatRoomId, currentUser, true);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      chatService.setTyping(chatRoomId, currentUser, false);
    }, 2500);
  };

  const handleSend = async () => {
    if ((!text.trim() && stagedItems.length === 0) || isSending) return;

    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    chatService.setTyping(chatRoomId, currentUser, false);

    const replyData = replyingTo
      ? {
          id: replyingTo.id,
          senderName: replyingTo.senderName,
          text: replyingTo.text.slice(0, 80),
        }
      : undefined;

    const textToSend = text.trim();

    setIsSending(true);
    setUploadError('');
    try {
      const attachmentsToSend =
        stagedItems.length > 0 ? await resolveReadyAttachments() : undefined;

      await onSendMessage(textToSend, replyData, attachmentsToSend);
      setText('');
      clearStagedItems();
      onCancelReply();
      setShowAIMagic(false);
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
    } catch (err: any) {
      setUploadError(err?.message || 'Failed to send message. Please retry.');
    } finally {
      setIsSending(false);
    }

    if (window.innerWidth > 768 && !showTray) {
      textareaRef.current?.focus();
    }
  };

  const handleSendSticker = async (stickerAtt: Attachment) => {
    if (isSending) return;
    setIsSending(true);
    try {
      const replyData = replyingTo
        ? {
            id: replyingTo.id,
            senderName: replyingTo.senderName,
            text: replyingTo.text.slice(0, 80),
          }
        : undefined;
      await onSendMessage('', replyData, [stickerAtt]);
      onCancelReply();
    } catch (err: any) {
      setUploadError(err?.message || 'Failed to send sticker.');
    } finally {
      setIsSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (files.length === 0) return;
    setUploadError('');
    addFiles(files);
  };

  const handlePasteMedia = (e: React.ClipboardEvent) => {
    const pastedFiles: File[] = [];
    const seenKeys = new Set<string>();

    const pushUnique = (f: File | null) => {
      if (!f) return;
      const key = `${f.name}_${f.size}_${f.type}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        pastedFiles.push(f);
      }
    };

    const items = e.clipboardData?.items;
    if (items) {
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind === 'file') {
          pushUnique(item.getAsFile());
        }
      }
    }

    const files = e.clipboardData?.files;
    if (files) {
      for (let i = 0; i < files.length; i++) {
        pushUnique(files[i]);
      }
    }

    if (pastedFiles.length > 0) {
      e.preventDefault();
      setUploadError('');
      addFiles(pastedFiles);
    }
  };

  const handleDirectCameraSend = async (file: File, captionText: string) => {
    const att = await chatService.uploadAttachment({
      familyId,
      chatRoomId,
      file,
    });
    const replyData = replyingTo
      ? {
          id: replyingTo.id,
          senderName: replyingTo.senderName,
          text: replyingTo.text.slice(0, 80),
        }
      : undefined;
    await onSendMessage(captionText, replyData, [att]);
    onCancelReply();
  };

  const handleInsertEmoji = (emoji: string) => {
    setText((prev) => prev + emoji);
    setTimeout(resizeTextarea, 10);
  };

  const handleBackspace = () => {
    setText((prev) => {
      const chars = Array.from(prev);
      chars.pop();
      return chars.join('');
    });
  };

  const handleToggleSpeechDictation = () => {
    if (!speechSupported) return;
    if (isListeningSpeech && speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {}
      setIsListeningSpeech(false);
      return;
    }

    try {
      const SpeechRecognition =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-US';
      recognition.onresult = (event: any) => {
        const transcript = event?.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          setText((prev) => (prev ? `${prev.trimEnd()} ${transcript}` : transcript));
          setTimeout(resizeTextarea, 20);
        }
      };
      recognition.onerror = () => setIsListeningSpeech(false);
      recognition.onend = () => setIsListeningSpeech(false);
      speechRecRef.current = recognition;
      setIsListeningSpeech(true);
      recognition.start();
    } catch {
      setIsListeningSpeech(false);
    }
  };


  return (
    <div
      ref={composerWrapperRef}
      onPaste={handlePasteMedia}
      className="border-t border-slate-200/80 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/95 backdrop-blur-md shrink-0 relative"
    >
      <div className="p-2.5 sm:p-3">
        {/* Reply Quote Banner */}
        {replyingTo && (
          <div className="flex items-center justify-between bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/60 px-3 py-2 rounded-xl mb-2 text-xs animate-in slide-in-from-bottom-2">
            <div className="flex items-center gap-2 overflow-hidden">
              <span className="font-bold text-indigo-700 dark:text-indigo-300">
                Replying to {replyingTo.senderName}:
              </span>
              <span className="truncate text-slate-600 dark:text-slate-400">
                {replyingTo.text}
              </span>
            </div>
            <button
              onClick={onCancelReply}
              className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-md cursor-pointer"
              title="Cancel reply"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Smart AI Assist Popover */}
        {showAIMagic && (
          <AIChatMagicPopover
            familyId={familyId}
            draftText={text}
            recentMessages={recentMessages}
            onApplyText={(newText) => {
              setText(newText);
              setTimeout(resizeTextarea, 10);
            }}
            speechSupported={speechSupported}
            isListeningSpeech={isListeningSpeech}
            onVoiceToText={handleToggleSpeechDictation}
            onClose={() => setShowAIMagic(false)}
          />
        )}

        {/* Upload Progress Bar */}
        {isUploading && (
          <div className="mb-2 p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-xs space-y-1.5 animate-in fade-in">
            <div className="flex items-center justify-between text-indigo-700 dark:text-indigo-300 font-semibold">
              <span className="flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Uploading attachment...
              </span>
              <span>{uploadPercent}%</span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-indigo-200 dark:bg-indigo-900 overflow-hidden">
              <div
                className="h-full bg-indigo-600 rounded-full transition-all duration-150"
                style={{ width: `${uploadPercent}%` }}
              />
            </div>
          </div>
        )}

        {uploadError && (
          <div className="mb-2 p-2 rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300 text-xs font-semibold flex items-center justify-between">
            <span>{uploadError}</span>
            <button onClick={() => setUploadError('')} className="p-0.5 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Staged Attachments Preview Tray (Instant Paste + Background Upload) */}
        <StagedAttachmentsTray
          items={stagedItems}
          onRemove={removeStagedItem}
          onRetry={retryStagedItem}
          onEditImage={(item) => setEditingStagedItem(item)}
        />

        {/* Active Voice Recording Bar (WhatsApp Style) */}
        {isRecording && (
          <WhatsAppRecordingBar
            stream={recordingStream}
            seconds={recordingSeconds}
            isLocked={isRecordingLocked}
            isPaused={isRecordingPaused}
            viewOnce={voiceViewOnce}
            dragOffset={recordingDragOffset}
            onTogglePause={togglePauseVoiceRecording}
            onToggleViewOnce={toggleVoiceViewOnce}
            onCancel={cancelVoiceRecording}
            onSend={stopAndSendVoiceRecording}
          />
        )}

        {/* Pill Composer kept mounted in DOM while recording so mobile keyboard stays open until lowered */}
        <div
          className={
            isRecording
              ? 'fixed bottom-0 left-0 w-px h-px opacity-0 pointer-events-none overflow-hidden'
              : 'flex items-end gap-2'
          }
          aria-hidden={isRecording}
        >
          {/* Hidden Multi-File Input */}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip"
            onChange={handleFileSelect}
            className="hidden"
          />

          {/* Pill Capsule matching screenshot: [Emoji/Keyboard] [Message...] [AI] [Paperclip] [Camera] */}
          <div className="flex-1 flex items-center gap-0.5 sm:gap-1 bg-white dark:bg-slate-800 rounded-full border border-slate-200 dark:border-slate-700 px-2 sm:px-3 py-1 shadow-xs focus-within:ring-2 focus-within:ring-emerald-500/30 min-w-0">
            {/* 1. Emoji / GIF / Stickers Toggle */}
            <button
              type="button"
              onClick={() => {
                setShowTray((v) => !v);
                setShowAIMagic(false);
              }}
              className={`p-2 rounded-full transition-colors cursor-pointer shrink-0 ${
                showTray
                  ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
              title="Emojis, GIFs & Funny Stickers"
              aria-label="Open Emoji and Sticker tray"
            >
              {showTray ? <Keyboard className="w-5 h-5" /> : <Smile className="w-5 h-5" />}
            </button>

            {/* 2. Center Message Input */}
            <textarea
              ref={textareaRef}
              rows={1}
              value={text}
              onChange={handleTextChange}
              onKeyDown={handleKeyDown}
              onFocus={() => {
                setShowAIMagic(false);
                setShowTray(false);
              }}
              onClick={() => {
                setShowAIMagic(false);
                setShowTray(false);
              }}
              placeholder="Message"
              className="flex-1 min-w-0 bg-transparent border-0 outline-none focus:outline-none focus:ring-0 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 text-sm py-1.5 px-1 resize-none max-h-32 min-h-[38px] leading-snug"
            />

            {/* 3. Smart AI Helper Icon */}
            <button
              type="button"
              onClick={() => {
                setShowAIMagic((v) => !v);
                setShowTray(false);
              }}
              className={`p-1.5 sm:p-2 rounded-full transition-colors cursor-pointer shrink-0 ${
                showAIMagic
                  ? 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60'
                  : 'text-indigo-500/80 hover:text-indigo-600 dark:text-indigo-400'
              }`}
              title="AI Smart Replies, Polish, Translate & Voice-to-Text"
              aria-label="Smart AI Assist"
            >
              <Sparkles className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
            </button>

            {/* 4. Paperclip Attachment & Camera Inside Input Pill (hidden while typing so box stays clean) */}
            {text.length === 0 && (
              <>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploading}
                  className="p-1.5 sm:p-2 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors disabled:opacity-40 cursor-pointer shrink-0"
                  title="Attach file, photo or video"
                  aria-label="Attach file"
                >
                  <Paperclip className="w-5 h-5 -rotate-45" />
                </button>

                <button
                  type="button"
                  onClick={() => setShowDirectCamera(true)}
                  disabled={isUploading}
                  className="p-1.5 sm:p-2 text-slate-500 hover:text-emerald-600 dark:text-slate-400 dark:hover:text-emerald-400 transition-colors disabled:opacity-40 cursor-pointer shrink-0"
                  title="Camera: Snap photo or record video"
                  aria-label="Open camera"
                >
                  <Camera className="w-5 h-5" />
                </button>
              </>
            )}
          </div>

          {/* Outside Right Circular Green Action Button: Mic (hold/slide/tap) or Send */}
          {text.trim().length === 0 && stagedItems.length === 0 ? (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onPointerDown={handleMicPointerDown}
              disabled={isUploading}
              style={{ touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}
              className="w-11 h-11 rounded-full bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white flex items-center justify-center shrink-0 shadow-md transition-all cursor-pointer disabled:opacity-40 select-none"
              title="Hold to record, slide up to lock, slide left to cancel"
              aria-label="Record voice note"
            >
              <Mic className="w-5 h-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSend}
              disabled={isSending}
              className="w-11 h-11 rounded-full bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white flex items-center justify-center shrink-0 shadow-md transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              title="Send message"
              aria-label="Send message"
            >
              {isSending ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <Send className="w-5 h-5 translate-x-0.5" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Expandable Emoji / GIF / Funny Stickers Tray */}
      {showTray && (
        <StickerEmojiTray
          onInsertEmoji={handleInsertEmoji}
          onBackspace={handleBackspace}
          onSendSticker={handleSendSticker}
        />
      )}

      {/* Direct Camera Photo/Video Capture into this Family Chat */}
      <CameraShareModal
        isOpen={showDirectCamera}
        onClose={() => setShowDirectCamera(false)}
        personalChats={[]}
        chatRoomId={chatRoomId}
        directTargetLabel={familyName}
        onCaptureDirect={handleDirectCameraSend}
      />

      {/* Optional WhatsApp Image Editor for any staged image */}
      <WhatsAppImageEditorModal
        isOpen={Boolean(editingStagedItem)}
        file={editingStagedItem?.file || null}
        initialCaption={text}
        targetLabel={familyName}
        onClose={() => setEditingStagedItem(null)}
        onSend={async (editedFile, captionText) => {
          if (editingStagedItem) {
            replaceStagedFile(editingStagedItem.localId, editedFile);
          }
          if (captionText && captionText !== text) {
            setText(captionText);
          }
          setEditingStagedItem(null);
        }}
      />
    </div>
  );
};
