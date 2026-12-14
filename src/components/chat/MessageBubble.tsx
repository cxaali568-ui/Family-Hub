import React, { useState, useRef } from 'react';
import { Message, Attachment } from '../../types';
import { Avatar } from '../ui/Avatar';
import { useToast } from '../../context/ToastContext';
import { formatMessageTimestamp } from '../../utils/dateUtils';
import { StickerBubbleCard } from './StickerBubbleCard';
import { aiService } from '../../services/aiService';
import { useBackButtonClose, useClickOutside } from '../../hooks/useOverlayDismiss';
import {
  Reply,
  Pin,
  Smile,
  FileText,
  Edit2,
  Trash2,
  Star,
  Copy,
  Check,
  X,
  AlertCircle,
  Eye,
  Play,
  Pause,
  MoreHorizontal,
  Languages,
  Volume2,
  Loader2,
} from 'lucide-react';

const VoiceMessagePlayer: React.FC<{ url: string; fileName: string; isCurrentUser: boolean }> = ({
  url,
  fileName,
  isCurrentUser,
}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const togglePlay = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      audioRef.current.play().then(() => setIsPlaying(true)).catch(console.error);
    }
  };

  const handleTimeUpdate = () => {
    if (!audioRef.current) return;
    const cur = audioRef.current.currentTime;
    const dur = audioRef.current.duration || 1;
    setCurrentTime(cur);
    setProgress((cur / dur) * 100);
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current) {
      setDuration(audioRef.current.duration || 0);
    }
  };

  const handleEnded = () => {
    setIsPlaying(false);
    setProgress(0);
    setCurrentTime(0);
  };

  const formatAudioTime = (sec: number) => {
    if (!sec || isNaN(sec)) return '0:00';
    const mins = Math.floor(sec / 60);
    const remainder = Math.floor(sec % 60);
    return `${mins}:${remainder.toString().padStart(2, '0')}`;
  };

  return (
    <div
      className={`flex items-center gap-2.5 p-2.5 rounded-2xl border transition-all ${
        isCurrentUser
          ? 'bg-indigo-700/60 border-indigo-400/40 text-white'
          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 shadow-xs'
      }`}
    >
      <audio
        ref={audioRef}
        src={url}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onEnded={handleEnded}
        preload="metadata"
      />
      <button
        type="button"
        onClick={togglePlay}
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer shadow-xs transition-transform active:scale-90 ${
          isCurrentUser
            ? 'bg-white text-indigo-700 hover:bg-indigo-50'
            : 'bg-indigo-600 text-white hover:bg-indigo-700'
        }`}
        aria-label={isPlaying ? 'Pause voice message' : 'Play voice message'}
      >
        {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
      </button>

      <div className="flex-1 min-w-[130px] space-y-1">
        {/* Waveform bars */}
        <div className="flex items-center gap-1 h-3.5">
          {[40, 70, 30, 90, 60, 100, 45, 80, 50, 85, 30, 75, 55, 95].map((h, i) => {
            const barProgress = (i / 14) * 100;
            const isPlayed = progress >= barProgress;
            return (
              <div
                key={i}
                className={`w-1 rounded-full transition-all duration-150 ${
                  isPlayed
                    ? isCurrentUser
                      ? 'bg-white'
                      : 'bg-indigo-600'
                    : isCurrentUser
                    ? 'bg-indigo-400/50'
                    : 'bg-slate-300 dark:bg-slate-600'
                }`}
                style={{ height: `${h}%` }}
              />
            );
          })}
        </div>

        <div className="flex items-center justify-between text-[10px] font-mono opacity-80">
          <span>{formatAudioTime(currentTime)}</span>
          <span>{duration > 0 ? formatAudioTime(duration) : fileName.replace('.webm', '')}</span>
        </div>
      </div>
    </div>
  );
};

interface MessageBubbleProps {
  message: Message;
  isCurrentUser: boolean;
  isFirstInGroup?: boolean;
  onReply: (message: Message) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onTogglePin: (messageId: string, currentlyPinned: boolean) => void;
  onEditMessage: (messageId: string, newText: string) => Promise<void>;
  onDeleteMessage: (messageId: string) => Promise<void>;
  onDeleteMessageForMe?: (messageId: string) => Promise<void>;
  onPreviewAttachment: (att: Attachment) => void;
  isImportant?: boolean;
  onToggleImportant?: (messageId: string) => void;
  currentUserId: string;
  canPin?: boolean;
  canDeleteForEveryone?: boolean;
}

const COMMON_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

export const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  isCurrentUser,
  isFirstInGroup = true,
  onReply,
  onToggleReaction,
  onTogglePin,
  onEditMessage,
  onDeleteMessage,
  onDeleteMessageForMe,
  onPreviewAttachment,
  isImportant = false,
  onToggleImportant,
  currentUserId,
  canPin = true,
  canDeleteForEveryone = false,
}) => {
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showActionsMenu, setShowActionsMenu] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(message.text);
  const [editLoading, setEditLoading] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [translatedText, setTranslatedText] = useState<string | null>(null);
  const [translating, setTranslating] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const bubbleRootRef = useRef<HTMLDivElement>(null);
  const { showError } = useToast();

  useClickOutside(
    bubbleRootRef,
    showActionsMenu || showEmojiPicker,
    () => {
      setShowActionsMenu(false);
      setShowEmojiPicker(false);
    }
  );
  useBackButtonClose(showActionsMenu, () => setShowActionsMenu(false), 'msg-actions');
  useBackButtonClose(showEmojiPicker, () => setShowEmojiPicker(false), 'msg-emoji');
  useBackButtonClose(
    isEditing,
    () => {
      setEditText(message.text);
      setIsEditing(false);
    },
    'msg-edit'
  );

  const isDeleted = Boolean(message.deletedAt);
  const hasReactions = message.reactions && Object.keys(message.reactions).length > 0;
  const isPureSticker =
    !isDeleted &&
    !isEditing &&
    !message.text.trim() &&
    message.attachments?.length === 1 &&
    message.attachments[0].fileType === 'sticker';

  const handleTranslateMessage = async () => {
    if (!message.text.trim()) return;
    if (translatedText) {
      setTranslatedText(null);
      return;
    }
    setTranslating(true);
    try {
      const res = await aiService.sendMessage(
        [],
        `Detect the language of this chat message and translate it cleanly (if Urdu/Roman Urdu/Hindi/Arabic -> translate to English; if English -> translate to natural Roman Urdu + Urdu): "${message.text}"`,
        {
          systemInstruction:
            'You are a concise family chat translator. Output only the translated text clearly with no filler.',
        }
      );
      setTranslatedText((res.reply || '').trim());
    } catch (err: any) {
      showError(err?.message || 'Translation unavailable right now.');
    } finally {
      setTranslating(false);
    }
  };

  const handleSpeakMessage = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !message.text.trim()) {
      showError('Voice read-aloud is not supported on this browser.');
      return;
    }
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(message.text);
      utterance.rate = 0.98;
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);
      setIsSpeaking(true);
      window.speechSynthesis.speak(utterance);
    } catch {
      setIsSpeaking(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editText.trim() || editText.trim() === message.text) {
      setIsEditing(false);
      return;
    }
    setEditLoading(true);
    try {
      await onEditMessage(message.id, editText.trim());
      setIsEditing(false);
    } catch (err: any) {
      showError(err?.message || 'Failed to edit message.');
    } finally {
      setEditLoading(false);
    }
  };

  const handleConfirmDeleteForEveryone = async () => {
    setDeleteLoading(true);
    try {
      await onDeleteMessage(message.id);
      setShowDeleteConfirm(false);
    } catch (err: any) {
      showError(err?.message || 'Failed to delete message.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleConfirmDeleteForMe = async () => {
    if (!onDeleteMessageForMe) return;
    setDeleteLoading(true);
    try {
      await onDeleteMessageForMe(message.id);
      setShowDeleteConfirm(false);
    } catch (err: any) {
      showError(err?.message || 'Failed to delete message for you.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleCopyText = () => {
    navigator.clipboard.writeText(message.text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      ref={bubbleRootRef}
      className={`group relative flex flex-col ${
        isFirstInGroup ? 'mt-3 mb-1' : 'my-0.5'
      } ${isCurrentUser ? 'items-end' : 'items-start'}`}
    >
      <div
        className={`flex gap-2.5 max-w-[92%] sm:max-w-[80%] md:max-w-[70%] ${
          isCurrentUser ? 'flex-row-reverse' : 'flex-row'
        }`}
      >
        {/* Avatar for other users (only on first message of consecutive group) */}
        {!isCurrentUser && (
          <div className="w-8 shrink-0">
            {isFirstInGroup ? (
              <Avatar
                src={message.senderAvatar}
                name={message.senderName}
                size="sm"
                className="mt-0.5"
              />
            ) : null}
          </div>
        )}

        <div className="flex flex-col min-w-0">
          {/* Sender Header if not current user and first in group */}
          {!isCurrentUser && isFirstInGroup && (
            <div className="flex items-center gap-2 mb-1 px-1">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                {message.senderName}
              </span>
              <span className="text-[10px] text-slate-400">
                {formatMessageTimestamp(message.createdAt)}
              </span>
              {message.isPinned && (
                <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 px-1.5 py-0.2 rounded-full">
                  <Pin className="w-2.5 h-2.5" /> Pinned
                </span>
              )}
            </div>
          )}

          {/* Reply Quote Banner */}
          {message.replyTo && (
            <div
              className={`text-xs px-3 py-1.5 mb-1 rounded-xl border transition-colors ${
                isCurrentUser
                  ? 'bg-indigo-700/60 border-indigo-400/40 text-indigo-100 self-end text-right'
                  : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <div className="font-bold text-[10px] uppercase tracking-wide opacity-90 truncate">
                {message.replyTo.senderName}
              </div>
              <div className="truncate max-w-xs text-[11px] opacity-80">
                {message.replyTo.text}
              </div>
            </div>
          )}

          {/* Core Bubble */}
          <div
            className={`relative rounded-2xl transition-all ${
              isEditing
                ? 'w-[88vw] sm:w-full min-w-[280px] sm:min-w-[500px] max-w-2xl p-4 bg-white dark:bg-slate-900 border-2 border-indigo-500 shadow-2xl'
                : isDeleted
                ? 'px-4 py-2.5 bg-slate-100 dark:bg-slate-800/50 text-slate-400 italic border border-dashed border-slate-200 dark:border-slate-800 shadow-xs'
                : isPureSticker
                ? 'p-1 bg-transparent'
                : isCurrentUser
                ? 'px-4 py-2.5 bg-indigo-600 text-white rounded-tr-xs shadow-xs'
                : 'px-4 py-2.5 bg-white dark:bg-slate-800/95 text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700/80 rounded-tl-xs shadow-xs'
            }`}
          >
            {/* Attachments rendering */}
            {!isDeleted && message.attachments && message.attachments.length > 0 && (
              <div className={`${isPureSticker ? 'mb-0.5' : 'mb-2'} space-y-2`}>
                {message.attachments.map((att) => (
                  <div
                    key={att.id}
                    className={att.fileType === 'sticker' ? 'overflow-visible pt-2 pr-2' : 'overflow-hidden rounded-xl'}
                  >
                    {att.fileType === 'sticker' ? (
                      <StickerBubbleCard attachment={att} />
                    ) : att.fileType === 'audio' ? (
                      <VoiceMessagePlayer
                        url={att.url}
                        fileName={att.fileName}
                        isCurrentUser={isCurrentUser}
                      />
                    ) : att.fileType === 'video' ? (
                      <div className="relative overflow-hidden rounded-xl bg-black">
                        <video
                          src={att.url}
                          controls
                          playsInline
                          preload="metadata"
                          className="max-h-64 w-full rounded-xl"
                        />
                      </div>
                    ) : att.fileType === 'image' ? (
                      <div
                        onClick={() => onPreviewAttachment(att)}
                        className="relative group/att cursor-pointer overflow-hidden rounded-xl bg-black/5"
                      >
                        <img
                          src={att.url}
                          alt={att.fileName}
                          className="max-h-60 w-auto rounded-xl object-cover hover:scale-102 transition-transform duration-200"
                          loading="lazy"
                        />
                        <div className="absolute inset-0 bg-black/20 opacity-0 group-hover/att:opacity-100 transition-opacity flex items-center justify-center text-white">
                          <Eye className="w-5 h-5 drop-shadow" />
                        </div>
                      </div>
                    ) : (
                      <div
                        onClick={() => onPreviewAttachment(att)}
                        className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                          isCurrentUser
                            ? 'bg-indigo-700/50 border-indigo-400/40 hover:bg-indigo-700/70'
                            : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <div className="p-2 rounded-lg bg-amber-500/20 text-amber-500 shrink-0">
                          <FileText className="w-5 h-5" />
                        </div>
                        <div className="overflow-hidden flex-1">
                          <p className="text-xs font-bold truncate">{att.fileName}</p>
                          <p className="text-[10px] opacity-75">
                            {(att.fileSize / 1024).toFixed(1)} KB • Document
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Inline Edit Form - Simple, Large, Auto-Expanding */}
            {isEditing ? (
              <div className="w-full space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Edit2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>Edit Message</span>
                  </span>
                  <span className="text-[10px] text-slate-400 font-medium">
                    {editText.length} characters
                  </span>
                </div>

                <textarea
                  ref={(el) => {
                    if (el) {
                      el.style.height = 'auto';
                      el.style.height = `${Math.max(el.scrollHeight, 130)}px`;
                    }
                  }}
                  value={editText}
                  onChange={(e) => {
                    setEditText(e.target.value);
                    e.target.style.height = 'auto';
                    e.target.style.height = `${Math.max(e.target.scrollHeight, 130)}px`;
                  }}
                  className="w-full text-sm sm:text-base p-3 rounded-xl bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 leading-relaxed resize-y min-h-[130px] font-sans"
                  placeholder="Edit your message..."
                  autoFocus
                />

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setEditText(message.text);
                      setIsEditing(false);
                    }}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveEdit}
                    disabled={editLoading || !editText.trim()}
                    className="px-4 py-2 rounded-xl text-xs font-extrabold text-white bg-indigo-600 hover:bg-indigo-700 active:scale-95 disabled:opacity-40 transition-all shadow-sm flex items-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    <span>{editLoading ? 'Saving...' : 'Save Changes'}</span>
                  </button>
                </div>
              </div>
            ) : message.text ? (
              <>
                <p className="text-sm leading-relaxed whitespace-pre-wrap select-text break-words">
                  {message.text}
                </p>
                {translating && (
                  <div className="mt-1.5 flex items-center gap-1.5 text-[11px] opacity-80">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>Translating...</span>
                  </div>
                )}
                {translatedText && (
                  <div
                    className={`mt-1.5 pt-1.5 border-t text-xs leading-relaxed ${
                      isCurrentUser
                        ? 'border-indigo-400/40 text-indigo-100'
                        : 'border-slate-200 dark:border-slate-700 text-indigo-700 dark:text-indigo-300'
                    }`}
                  >
                    {translatedText}
                  </div>
                )}
              </>
            ) : null}

            {/* Bubble Meta (Timestamp, edited indicator, star) */}
            <div
              className={`flex items-center justify-end gap-1.5 mt-1 text-[10px] ${
                isPureSticker
                  ? 'px-2 py-0.5 rounded-full bg-white/85 dark:bg-slate-800/85 text-slate-500 shadow-2xs w-fit ml-auto'
                  : isCurrentUser
                  ? 'text-indigo-200'
                  : 'text-slate-400'
              }`}
            >
              {message.editedAt && !isDeleted && (
                <span className="italic opacity-80">(edited)</span>
              )}

              {isImportant && (
                <span title="Marked as important" className="inline-flex items-center">
                  <Star className="w-3 h-3 text-amber-400 fill-current" />
                </span>
              )}

              {message.isPinned && isCurrentUser && (
                <span title="Pinned" className="inline-flex items-center">
                  <Pin className="w-2.5 h-2.5 text-amber-300" />
                </span>
              )}

              <span>{formatMessageTimestamp(message.createdAt)}</span>

              {/* WhatsApp-style 3-Dots Action Trigger */}
              {!isDeleted ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowActionsMenu((prev) => !prev);
                  }}
                  className="opacity-60 hover:opacity-100 p-0.5 rounded transition-opacity cursor-pointer ml-0.5"
                  title="Message options"
                  aria-label="Message options"
                >
                  <MoreHorizontal className="w-3.5 h-3.5" />
                </button>
              ) : onDeleteMessageForMe ? (
                <button
                  type="button"
                  onClick={() => handleConfirmDeleteForMe()}
                  disabled={deleteLoading}
                  className="opacity-60 hover:opacity-100 p-0.5 rounded transition-opacity cursor-pointer ml-0.5 text-rose-500"
                  title="Remove for me"
                  aria-label="Remove for me"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              ) : null}
            </div>
          </div>

          {/* Delete Confirmation Box (Delete for Me / Delete for Everyone) */}
          {showDeleteConfirm && (
            <div className="mt-1.5 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900/60 text-xs flex flex-wrap items-center justify-between gap-2 animate-in fade-in">
              <span className="text-rose-700 dark:text-rose-300 font-semibold text-[11px]">
                Delete message?
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {onDeleteMessageForMe && (
                  <button
                    onClick={handleConfirmDeleteForMe}
                    disabled={deleteLoading}
                    className="px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-800 text-white font-bold text-[11px] cursor-pointer"
                  >
                    Delete for Me
                  </button>
                )}
                {(isCurrentUser || canDeleteForEveryone) && !isDeleted && (
                  <button
                    onClick={handleConfirmDeleteForEveryone}
                    disabled={deleteLoading}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] cursor-pointer"
                  >
                    {deleteLoading ? 'Deleting...' : 'Delete for Everyone'}
                  </button>
                )}
                <button
                  onClick={() => setShowDeleteConfirm(false)}
                  disabled={deleteLoading}
                  className="px-2 py-1 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 text-[11px] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Emoji Reactions Bar */}
          {hasReactions && !isDeleted && (
            <div
              className={`flex flex-wrap gap-1 mt-1.5 ${
                isCurrentUser ? 'justify-end' : 'justify-start'
              }`}
            >
              {Object.entries(message.reactions || {}).map(([emoji, userIds]) => {
                const isSelectedByMe = userIds.includes(currentUserId);
                return (
                  <button
                    key={emoji}
                    onClick={() => onToggleReaction(message.id, emoji)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                      isSelectedByMe
                        ? 'bg-indigo-50 border-indigo-300 text-indigo-700 dark:bg-indigo-950 dark:border-indigo-700 dark:text-indigo-300'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                    }`}
                  >
                    <span>{emoji}</span>
                    <span className="text-[10px] font-bold">{userIds.length}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Floating Action Menu (Clean WhatsApp Style: Desktop on hover, Mobile on tap) */}
      {!isDeleted && (
        <div
          className={`flex items-center gap-0.5 mt-0.5 transition-all bg-white/95 dark:bg-slate-800/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 rounded-full px-1.5 py-0.5 shadow-md z-10 ${
            showActionsMenu
              ? 'opacity-100 scale-100 pointer-events-auto'
              : 'opacity-0 scale-95 pointer-events-none sm:group-hover:opacity-100 sm:group-hover:scale-100 sm:group-hover:pointer-events-auto'
          } ${isCurrentUser ? 'mr-1 self-end' : 'ml-10 self-start'}`}
        >
          {/* Reaction button */}
          <button
            onClick={() => {
              setShowEmojiPicker(!showEmojiPicker);
              setShowActionsMenu(false);
            }}
            className="p-1.5 rounded-full text-slate-400 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
            title="Add Reaction"
            aria-label="Add reaction to message"
          >
            <Smile className="w-3.5 h-3.5" />
          </button>

          {/* Reply */}
          <button
            onClick={() => {
              onReply(message);
              setShowActionsMenu(false);
            }}
            className="p-1.5 rounded-full text-slate-400 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
            title="Reply"
            aria-label="Reply to message"
          >
            <Reply className="w-3.5 h-3.5" />
          </button>

          {/* Copy */}
          <button
            onClick={() => {
              handleCopyText();
              setShowActionsMenu(false);
            }}
            className="p-1.5 rounded-full text-slate-400 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
            title="Copy Text"
            aria-label="Copy message text"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
          </button>

          {/* AI Translate & Listen Aloud (Free AI-era helpers) */}
          {message.text.trim() && (
            <>
              <button
                onClick={() => {
                  handleTranslateMessage();
                  setShowActionsMenu(false);
                }}
                className={`p-1.5 rounded-full transition-colors ${
                  translatedText
                    ? 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/60'
                    : 'text-slate-400 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
                title={translatedText ? 'Hide translation' : 'Translate message (Urdu / English)'}
                aria-label="Translate message"
              >
                <Languages className="w-3.5 h-3.5" />
              </button>

              <button
                onClick={() => {
                  handleSpeakMessage();
                  setShowActionsMenu(false);
                }}
                className={`p-1.5 rounded-full transition-colors ${
                  isSpeaking
                    ? 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 animate-pulse'
                    : 'text-slate-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
                title={isSpeaking ? 'Stop reading' : 'Listen aloud'}
                aria-label="Listen aloud"
              >
                <Volume2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          {/* Mark Important (User specific) */}
          {onToggleImportant && (
            <button
              onClick={() => {
                onToggleImportant(message.id);
                setShowActionsMenu(false);
              }}
              className={`p-1.5 rounded-full transition-colors ${
                isImportant
                  ? 'text-amber-500'
                  : 'text-slate-400 hover:text-amber-500 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
              title={isImportant ? 'Unstar' : 'Star message'}
              aria-label={isImportant ? 'Unstar message' : 'Star message'}
            >
              <Star className={`w-3.5 h-3.5 ${isImportant ? 'fill-current' : ''}`} />
            </button>
          )}

          {/* Pin (if permitted) */}
          {canPin && (
            <button
              onClick={() => {
                onTogglePin(message.id, message.isPinned || false);
                setShowActionsMenu(false);
              }}
              className={`p-1.5 rounded-full transition-colors ${
                message.isPinned
                  ? 'text-amber-500 bg-amber-50 dark:bg-amber-950/60'
                  : 'text-slate-400 hover:text-amber-500 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
              title={message.isPinned ? 'Unpin message' : 'Pin message'}
              aria-label={message.isPinned ? 'Unpin message' : 'Pin message'}
            >
              <Pin className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Sender-Only Edit Action */}
          {isCurrentUser && (
            <button
              onClick={() => {
                setEditText(message.text);
                setIsEditing(true);
                setShowActionsMenu(false);
              }}
              className="p-1.5 rounded-full text-slate-400 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              title="Edit Message"
              aria-label="Edit message"
            >
              <Edit2 className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Delete (Available for Me to all users, plus For Everyone to sender/admin) */}
          {(isCurrentUser || canDeleteForEveryone || onDeleteMessageForMe) && (
            <button
              onClick={() => {
                setShowDeleteConfirm(true);
                setShowActionsMenu(false);
              }}
              className="p-1.5 rounded-full text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition-colors cursor-pointer"
              title="Delete Message"
              aria-label="Delete message"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Quick Emoji Picker Popover */}
      {showEmojiPicker && (
        <div
          className={`absolute z-30 flex gap-1 p-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-full shadow-xl -top-7 ${
            isCurrentUser ? 'right-2' : 'left-10'
          }`}
        >
          {COMMON_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              onClick={() => {
                onToggleReaction(message.id, emoji);
                setShowEmojiPicker(false);
              }}
              className="hover:scale-130 transition-transform p-1 text-base cursor-pointer"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
