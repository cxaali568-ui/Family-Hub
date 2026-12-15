import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useFamily } from '../../context/FamilyContext';
import { useToast } from '../../context/ToastContext';
import { useCall } from '../../context/CallContext';
import { useBackButtonClose, useClickOutside } from '../../hooks/useOverlayDismiss';
import { useWhatsAppVoiceRecorder } from '../../hooks/useWhatsAppVoiceRecorder';
import {
  StagedAttachmentItem,
  useStagedAttachments,
} from '../../hooks/useStagedAttachments';
import { personalChatService } from '../../services/personalChatService';
import { PersonalChat, PersonalMessage, Attachment, CallParticipantInfo } from '../../types';
import { Avatar } from '../ui/Avatar';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { MediaViewerModal } from './MediaViewerModal';
import { StickerBubbleCard } from './StickerBubbleCard';
import { StickerEmojiTray } from './StickerEmojiTray';
import { AIChatMagicPopover } from './AIChatMagicPopover';
import { CameraShareModal } from './CameraShareModal';
import { WhatsAppRecordingBar } from './WhatsAppRecordingBar';
import { WhatsAppVoicePlayer } from './WhatsAppVoicePlayer';
import { MessageReadAloudButton } from './MessageReadAloudButton';
import { WhatsAppImageEditorModal } from './WhatsAppImageEditorModal';
import { StagedAttachmentsTray } from './StagedAttachmentsTray';
import { SwitchAccountModal } from '../auth/SwitchAccountModal';
import { ForwardMessageModal, ForwardPayload } from './ForwardMessageModal';
import { ttsService } from '../../services/ttsService';
import {
  ContactProfileInfoModal,
  ContactProfileTarget,
  GroupProfileTarget,
} from './ContactProfileInfoModal';
import { aiService } from '../../services/aiService';
import { auth } from '../../lib/firebase';
import {
  ArrowLeft,
  MoreVertical,
  Trash2,
  Send,
  Paperclip,
  Smile,
  Keyboard,
  Mic,
  Loader2,
  X,
  Check,
  CheckCheck,
  Users,
  Edit2,
  Copy,
  Camera,
  Sparkles,
  Languages,
  Volume2,
  Video,
  Phone,
  Info,
  ChevronDown,
  Download,
  Forward,
  Settings,
  UserCheck,
  FileText,
} from 'lucide-react';

interface PersonalConversationViewProps {
  chat: PersonalChat;
  onBack: () => void;
  onDeleteChat?: () => Promise<void>;
  onRenameGroup?: (newName: string) => Promise<void>;
  hideBackOnDesktop?: boolean;
}

export const PersonalConversationView: React.FC<PersonalConversationViewProps> = ({
  chat,
  onBack,
  onDeleteChat,
  onRenameGroup,
  hideBackOnDesktop = false,
}) => {
  const { user, authReady } = useAuth();
  const { setCurrentRoute } = useFamily();
  const myUid = auth.currentUser?.uid || user?.id || '';
  const { showError, showSuccess } = useToast();
  const { startCall } = useCall();

  const [messages, setMessages] = useState<PersonalMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [messageLimit] = useState(80);
  const [text, setText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isOtherTyping, setIsOtherTyping] = useState(false);
  const [isOtherOnline, setIsOtherOnline] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [showSwitchAccountModal, setShowSwitchAccountModal] = useState(false);
  const [showProfileInfoModal, setShowProfileInfoModal] = useState(false);
  const [contactAliases, setContactAliases] = useState<Record<string, string>>(() =>
    myUid ? personalChatService.getContactAliases(myUid) : {}
  );

  // Clear / Delete Chat / Rename Group Modals
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [showRemoveChatConfirm, setShowRemoveChatConfirm] = useState(false);
  const [removingChat, setRemovingChat] = useState(false);
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [renameText, setRenameText] = useState(chat.groupName || '');
  const [renaming, setRenaming] = useState(false);

  // Per-message Edit / Copy / Delete for Me / Delete for Everyone state
  const [activeActionMsgId, setActiveActionMsgId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [confirmDeleteMsgId, setConfirmDeleteMsgId] = useState<string | null>(null);
  const [deletedForMeIds, setDeletedForMeIds] = useState<string[]>([]);
  const [localClearedAt, setLocalClearedAt] = useState<string | null>(() =>
    myUid ? personalChatService.getLocalClearedAt(chat.id, myUid) : null
  );

  const [previewAttachment, setPreviewAttachment] = useState<Attachment | null>(null);
  const [showTray, setShowTray] = useState(false);
  const [showAIMagic, setShowAIMagic] = useState(false);
  const [showDirectCamera, setShowDirectCamera] = useState(false);
  const [editingStagedItem, setEditingStagedItem] = useState<StagedAttachmentItem | null>(null);
  const [forwardingPayload, setForwardingPayload] = useState<ForwardPayload | null>(null);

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
      personalChatService.uploadPersonalFile({
        familyId: chat.familyId,
        chatId: chat.id,
        file,
        onProgress,
      }),
    onValidationError: (msg) => showError(msg),
  });
  const [translatedByMsgId, setTranslatedByMsgId] = useState<Record<string, string>>({});
  const [translatingMsgId, setTranslatingMsgId] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(
    () => (ttsService.getState().status !== 'idle' ? ttsService.getState().activeId : null)
  );

  useEffect(() => {
    return ttsService.subscribe((st) => {
      setSpeakingMsgId(st.status !== 'idle' ? st.activeId : null);
    });
  }, []);

  // Voice-to-Text speech dictation state
  const [isListeningSpeech, setIsListeningSpeech] = useState(false);
  const speechRecRef = useRef<any>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const typingTimeoutRef = useRef<any>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const composerWrapperRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);

  const {
    isRecording,
    isLocked: isRecordingLocked,
    isPaused: isRecordingPaused,
    viewOnce: voiceViewOnce,
    seconds: recordingSeconds,
    stream: recordingStream,
    dragOffset: recordingDragOffset,
    handleMicPointerDown,
    togglePause: togglePauseVoice,
    toggleViewOnce: toggleVoiceViewOnce,
    cancelRecording: cancelVoice,
    sendRecording: stopAndSendVoice,
  } = useWhatsAppVoiceRecorder({
    textareaRef,
    onError: (msg) => showError(msg),
    onSendBlob: async (audioBlob, duration, { viewOnce }) => {
      if (!user) return;
      setIsSending(true);
      try {
        const att = await personalChatService.uploadPersonalVoice({
          familyId: chat.familyId,
          chatId: chat.id,
          blob: audioBlob,
          durationSeconds: duration,
        });
        if (viewOnce) {
          att.viewOnce = true;
        }
        await personalChatService.sendPersonalMessage({
          chatId: chat.id,
          familyId: chat.familyId,
          sender: user,
          recipient: isGroup
            ? { id: 'group', name: headerTitle }
            : { id: otherId, name: headerTitle },
          participantIds: chat.participantIds,
          text: '',
          attachments: [att],
          type: 'voice',
        });
      } catch (err: any) {
        showError(err?.message || 'Could not upload voice message.');
      } finally {
        setIsSending(false);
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
  useBackButtonClose(showTray, () => setShowTray(false), 'personal-tray');
  useBackButtonClose(showAIMagic, () => setShowAIMagic(false), 'personal-ai');
  useBackButtonClose(moreMenuOpen, () => setMoreMenuOpen(false), 'personal-more');
  useBackButtonClose(
    showProfileInfoModal,
    () => setShowProfileInfoModal(false),
    'personal-profile-info'
  );
  useBackButtonClose(
    Boolean(activeActionMsgId),
    () => {
      setConfirmDeleteMsgId(null);
      setActiveActionMsgId(null);
    },
    'personal-msg-action'
  );
  useBackButtonClose(
    Boolean(editingMsgId),
    () => {
      setEditingMsgId(null);
      setEditValue('');
    },
    'personal-msg-edit'
  );

  useEffect(() => {
    if (!myUid) return;
    setContactAliases(personalChatService.getContactAliases(myUid));
    if (authReady) {
      personalChatService.loadContactAliases(myUid).then(setContactAliases);
    }
    const handleAliasUpdate = () => {
      setContactAliases(personalChatService.getContactAliases(myUid));
    };
    window.addEventListener('familyhub:aliases-updated', handleAliasUpdate);
    return () => window.removeEventListener('familyhub:aliases-updated', handleAliasUpdate);
  }, [myUid, authReady]);

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  const isGroup = Boolean(chat.isGroup);
  const otherId = isGroup ? '' : (chat.participantIds.find((id) => id !== myUid) || '');
  const other = otherId ? chat.participantDetails?.[otherId] : undefined;
  const rawHeaderTitle = isGroup ? (chat.groupName || 'Private Group') : (other?.name || 'Family Member');
  const headerTitle = isGroup
    ? rawHeaderTitle
    : personalChatService.resolveContactName(contactAliases, otherId, rawHeaderTitle);

  const clearedAtForMe = useMemo(() => {
    const cloudClearedAt = myUid ? chat.clearedAtByUser?.[myUid] : undefined;
    if (cloudClearedAt && localClearedAt) {
      return new Date(cloudClearedAt) > new Date(localClearedAt) ? cloudClearedAt : localClearedAt;
    }
    return cloudClearedAt || localClearedAt || null;
  }, [chat.clearedAtByUser, localClearedAt, myUid]);

  // Real-time subscription to messages and presence in this chat
  useEffect(() => {
    if (!authReady || !chat.id || !myUid || !user) return;
    let cancelled = false;
    const cleanupFns: Array<() => void> = [];

    try {
      const cached = localStorage.getItem(`familyhub_pchat_${chat.id}`);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed);
          setLoadingMessages(false);
        } else {
          setLoadingMessages(true);
        }
      } else {
        setLoadingMessages(true);
      }
    } catch {
      setLoadingMessages(true);
    }

    setLocalClearedAt(personalChatService.getLocalClearedAt(chat.id, myUid));
    setEditingMsgId(null);
    setEditValue('');
    setActiveActionMsgId(null);
    setConfirmDeleteMsgId(null);
    setMoreMenuOpen(false);
    clearStagedItems();
    setIsOtherOnline(false);
    setIsOtherTyping(false);
    setDeletedForMeIds([]);
    setShowTray(false);
    setShowAIMagic(false);
    setTranslatedByMsgId({});
    setRenameText(chat.groupName || '');

    const currentUserWithUid = { ...user, id: myUid };

    const init = async () => {
      await personalChatService.ensureParentChatDocReady(chat, currentUserWithUid);
      if (cancelled) return;

      personalChatService.setPersonalInChatPresence(chat.id, currentUserWithUid, true);

      const handleVisibilityChange = () => {
        if (document.visibilityState === 'visible' && navigator.onLine) {
          personalChatService.setPersonalInChatPresence(chat.id, currentUserWithUid, true);
        } else {
          personalChatService.setPersonalInChatPresence(chat.id, currentUserWithUid, false);
        }
      };
      document.addEventListener('visibilitychange', handleVisibilityChange);
      cleanupFns.push(() =>
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      );

      const presenceHeartbeat = setInterval(() => {
        if (document.visibilityState === 'visible' && navigator.onLine) {
          personalChatService.setPersonalInChatPresence(chat.id, currentUserWithUid, true);
        }
      }, 25000);
      cleanupFns.push(() => clearInterval(presenceHeartbeat));

      // Mark as read immediately upon opening
      personalChatService.markChatAsRead(chat.id, myUid);

      const unsubMessages = personalChatService.subscribePersonalMessages(
        chat.id,
        messageLimit,
        (liveMessages) => {
          setMessages(liveMessages);
          setLoadingMessages(false);
          personalChatService.markChatAsRead(chat.id, myUid);
          setTimeout(() => {
            messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
          }, 60);
        },
        (err) => {
          console.warn('Personal chat subscription error:', err);
          setLoadingMessages(false);
        }
      );
      cleanupFns.push(unsubMessages);

      if (!isGroup && otherId) {
        const unsubPresence = personalChatService.subscribePersonalPresence(
          chat.id,
          otherId,
          (isOnline) => setIsOtherOnline(isOnline)
        );
        const unsubTyping = personalChatService.subscribePersonalTyping(
          chat.id,
          otherId,
          (isTyping) => setIsOtherTyping(isTyping)
        );
        cleanupFns.push(unsubPresence, unsubTyping);
      }
    };

    init();

    return () => {
      cancelled = true;
      cleanupFns.forEach((fn) => fn());
      if (user) {
        personalChatService.setPersonalInChatPresence(chat.id, currentUserWithUid, false);
        personalChatService.setPersonalTyping(chat.id, currentUserWithUid, false);
      }
    };
  }, [authReady, chat.id, myUid, otherId, isGroup, messageLimit]);

  // Close menus on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    if (moreMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [moreMenuOpen]);

  // Visible messages after filtering out cleared messages and deleteForMe messages
  const visibleMessages = useMemo(() => {
    let list = messages.filter(
      (m) =>
        !deletedForMeIds.includes(m.id) &&
        !(myUid && m.deletedFor?.includes(myUid))
    );
    if (clearedAtForMe) {
      const clearMs = new Date(clearedAtForMe).getTime();
      list = list.filter((m) => new Date(m.createdAt).getTime() > clearMs);
    }
    return list;
  }, [messages, deletedForMeIds, myUid, clearedAtForMe]);

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setText(e.target.value);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 120)}px`;
    }

    if (user && !isGroup) {
      personalChatService.setPersonalTyping(chat.id, user, true);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        personalChatService.setPersonalTyping(chat.id, user, false);
      }, 2500);
    }
  };

  const handleSend = async () => {
    if ((!text.trim() && stagedItems.length === 0) || !user || isSending) return;

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    personalChatService.setPersonalTyping(chat.id, user, false);

    const textToSend = text.trim();
    const stagedSnapshot = [...stagedItems];
    const msgType = stagedSnapshot.length
      ? stagedSnapshot[0].fileType === 'image'
        ? 'image'
        : stagedSnapshot[0].fileType === 'audio'
        ? 'voice'
        : 'file'
      : 'text';

    setIsSending(true);

    const recipientTarget = isGroup
      ? { id: 'group', name: headerTitle }
      : { id: otherId, name: headerTitle };

    const tempId = `temp-${Date.now()}`;
    const optimisticAttachments: Attachment[] = stagedSnapshot.map((it) => ({
      id: it.localId,
      fileName: it.fileName,
      fileType: it.fileType,
      fileSize: it.fileSize,
      url: it.uploaded?.url || it.previewObjectUrl || '',
      previewUrl: it.uploaded?.previewUrl || it.previewObjectUrl || '',
    }));

    const optimisticMsg: PersonalMessage = {
      id: tempId,
      chatId: chat.id,
      familyId: chat.familyId,
      senderId: myUid,
      senderName: user.name || user.fullName || 'You',
      senderAvatar: user.avatar || user.profileImage || '',
      recipientId: recipientTarget.id,
      text: textToSend,
      type: msgType,
      attachments: optimisticAttachments,
      createdAt: new Date().toISOString(),
      readBy: [myUid],
      status: 'sent',
    };

    setMessages((prev) => [...prev, optimisticMsg]);
    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 40);

    try {
      const attachmentsToSend =
        stagedSnapshot.length > 0 ? await resolveReadyAttachments() : undefined;

      setText('');
      clearStagedItems();
      if (textareaRef.current) textareaRef.current.style.height = 'auto';

      await personalChatService.sendPersonalMessage({
        chatId: chat.id,
        familyId: chat.familyId,
        sender: user,
        recipient: recipientTarget,
        participantIds: chat.participantIds,
        text: textToSend,
        attachments: attachmentsToSend,
      });
    } catch (err: any) {
      console.error('Personal message delivery error:', err);
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      showError(err?.message || 'Could not send message. Please try again.');
    } finally {
      setIsSending(false);
    }
  };

  const handleSendSticker = async (stickerAtt: Attachment) => {
    if (!user || isSending) return;
    setIsSending(true);
    const recipientTarget = isGroup
      ? { id: 'group', name: headerTitle }
      : { id: otherId, name: headerTitle };
    try {
      await personalChatService.sendPersonalMessage({
        chatId: chat.id,
        familyId: chat.familyId,
        sender: user,
        recipient: recipientTarget,
        participantIds: chat.participantIds,
        text: '',
        attachments: [stickerAtt],
      });
    } catch (err: any) {
      showError(err?.message || 'Could not send sticker.');
    } finally {
      setIsSending(false);
    }
  };

  const handleDirectCameraSend = async (file: File, captionText: string) => {
    if (!user) return;
    const att = await personalChatService.uploadPersonalFile({
      familyId: chat.familyId,
      chatId: chat.id,
      file,
    });
    const recipientTarget = isGroup
      ? { id: 'group', name: headerTitle }
      : { id: otherId, name: headerTitle };
    await personalChatService.sendPersonalMessage({
      chatId: chat.id,
      familyId: chat.familyId,
      sender: user,
      recipient: recipientTarget,
      participantIds: chat.participantIds,
      text: captionText,
      attachments: [att],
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

  const handleTranslateMessage = async (msgId: string, msgText: string) => {
    if (!msgText.trim()) return;
    if (translatedByMsgId[msgId]) {
      setTranslatedByMsgId((prev) => {
        const next = { ...prev };
        delete next[msgId];
        return next;
      });
      return;
    }
    setTranslatingMsgId(msgId);
    try {
      const res = await aiService.sendMessage(
        [],
        `Detect the language of this chat message and translate it cleanly (if Urdu/Roman Urdu/Hindi/Arabic -> translate to English; if English -> translate to natural Roman Urdu + Urdu): "${msgText}"`,
        {
          systemInstruction:
            'You are a concise family chat translator. Output only the translated text clearly with no filler.',
        }
      );
      setTranslatedByMsgId((prev) => ({
        ...prev,
        [msgId]: (res.reply || '').trim(),
      }));
    } catch (err: any) {
      showError(err?.message || 'Translation unavailable right now.');
    } finally {
      setTranslatingMsgId(null);
    }
  };

  const handleSpeakMessage = (msgId: string, msgText: string) => {
    if (!ttsService.isSupported() || !msgText.trim()) {
      showError('Voice read-aloud is not supported on this browser.');
      return;
    }
    if (speakingMsgId === msgId) {
      ttsService.stop();
      return;
    }
    ttsService.speak(msgId, msgText);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // Per-message Edit / Copy / Delete handlers
  const handleSaveEdit = async (messageId: string) => {
    if (!editValue.trim() || !myUid) return;
    const trimmed = editValue.trim();
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId ? { ...m, text: trimmed, editedAt: new Date().toISOString() } : m
      )
    );
    setEditingMsgId(null);
    setEditValue('');
    try {
      await personalChatService.editPersonalMessage(chat.id, messageId, trimmed, myUid);
    } catch (err: any) {
      showError(err?.message || 'Could not save edit.');
    }
  };

  const handleDeleteMessageForMe = async (messageId: string) => {
    if (!myUid) return;
    setDeletedForMeIds((prev) => [...prev, messageId]);
    setConfirmDeleteMsgId(null);
    setActiveActionMsgId(null);
    await personalChatService.deletePersonalMessageForMe(chat.id, messageId, myUid);
  };

  const handleDeleteMessageForEveryone = async (messageId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? { ...m, text: 'This message was deleted.', deletedAt: new Date().toISOString(), attachments: [] }
          : m
      )
    );
    setConfirmDeleteMsgId(null);
    setActiveActionMsgId(null);
    try {
      await personalChatService.deletePersonalMessageForEveryone(chat.id, messageId);
    } catch (err: any) {
      showError(err?.message || 'Could not delete message.');
    }
  };

  const handleCopyMessage = (msgText: string) => {
    navigator.clipboard.writeText(msgText);
    setActiveActionMsgId(null);
    showSuccess('Copied');
  };

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleBubbleTouchStart = (msgId: string, e: React.TouchEvent<HTMLDivElement>) => {
    if (editingMsgId === msgId || e.touches.length !== 1) return;
    longPressTriggeredRef.current = false;
    const touch = e.touches[0];
    touchStartPosRef.current = { x: touch.clientX, y: touch.clientY };
    clearLongPressTimer();
    longPressTimerRef.current = setTimeout(() => {
      longPressTriggeredRef.current = true;
      setConfirmDeleteMsgId(null);
      setActiveActionMsgId(msgId);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(15);
      }
    }, 420);
  };

  const handleBubbleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!touchStartPosRef.current || !longPressTimerRef.current || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = Math.abs(touch.clientX - touchStartPosRef.current.x);
    const dy = Math.abs(touch.clientY - touchStartPosRef.current.y);
    if (dx > 10 || dy > 10) {
      clearLongPressTimer();
    }
  };

  const handleBubbleTouchEnd = () => {
    clearLongPressTimer();
    touchStartPosRef.current = null;
  };


  // Instant Multi-File / Photo Selection & Background Upload
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!files.length || !user) return;
    addFiles(files);
  };

  const handlePasteMedia = (e: React.ClipboardEvent) => {
    const pastedFiles: File[] = [];
    const seen = new Set<string>();
    const pushUnique = (f: File | null) => {
      if (!f) return;
      const key = `${f.name}_${f.size}_${f.type}`;
      if (!seen.has(key)) {
        seen.add(key);
        pastedFiles.push(f);
      }
    };

    const items = e.clipboardData?.items;
    if (items) {
      for (let i = 0; i < items.length; i++) {
        if (items[i].kind === 'file') {
          pushUnique(items[i].getAsFile());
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
      addFiles(pastedFiles);
    }
  };

  const handleClearForMe = async () => {
    if (!myUid) return;
    setClearing(true);
    try {
      const now = await personalChatService.clearPersonalChatForMe(chat.id, myUid);
      setLocalClearedAt(now);
      setShowClearConfirm(false);
      setMoreMenuOpen(false);
      showSuccess('Chat cleared for you.');
    } catch (err: any) {
      showError(err?.message || 'Could not clear chat.');
    } finally {
      setClearing(false);
    }
  };

  const handleClearForEveryone = async () => {
    if (!myUid) return;
    setClearing(true);
    try {
      await personalChatService.clearPersonalChatMessages(chat.id, myUid);
      setMessages([]);
      setShowClearConfirm(false);
      setMoreMenuOpen(false);
      showSuccess('Chat cleared for everyone.');
    } catch (err: any) {
      showError(err?.message || 'Could not clear history.');
    } finally {
      setClearing(false);
    }
  };

  const handleConfirmRemoveChat = async () => {
    if (!onDeleteChat) return;
    setRemovingChat(true);
    try {
      await onDeleteChat();
      setShowRemoveChatConfirm(false);
      showSuccess(isGroup ? 'Group removed' : 'Chat removed');
    } catch (err: any) {
      showError(err?.message || 'Could not remove chat.');
    } finally {
      setRemovingChat(false);
    }
  };

  const handleConfirmRenameGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onRenameGroup || !renameText.trim()) return;
    setRenaming(true);
    try {
      await onRenameGroup(renameText.trim());
      setShowRenameModal(false);
      showSuccess('Group renamed');
    } catch (err: any) {
      showError(err?.message || 'Could not rename group.');
    } finally {
      setRenaming(false);
    }
  };

  const handleStartCall = (callType: 'audio' | 'video') => {
    if (!user || !myUid) return;
    const calleeIds = Array.from(
      new Set(chat.participantIds.filter((id) => Boolean(id) && id !== myUid))
    );
    if (calleeIds.length === 0) {
      showError('No other participant in this chat to call.');
      return;
    }

    const participantDetails: Record<string, CallParticipantInfo> = {
      [myUid]: {
        id: myUid,
        name: user.name || user.fullName || 'You',
        avatar: user.avatar || user.profileImage || '',
      },
    };
    Object.entries(chat.participantDetails || {}).forEach(([pid, info]) => {
      participantDetails[pid] = {
        id: pid,
        name: personalChatService.resolveContactName(contactAliases, pid, info?.name || 'Member'),
        avatar: info?.avatar || '',
      };
    });

    startCall({
      familyId: chat.familyId || 'direct',
      chatId: chat.id,
      chatName: headerTitle,
      isGroup,
      type: callType,
      calleeIds,
      participantDetails,
    });
  };

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-950 overflow-hidden relative">
      {/* Top Header */}
      <div className="flex items-center justify-between px-3 sm:px-4 py-2 sm:py-2.5 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 z-10 shrink-0 min-h-[56px]">
        <div className="flex items-center gap-2 sm:gap-3 overflow-hidden">
          <button
            onClick={onBack}
            className={`${hideBackOnDesktop ? 'md:hidden ' : ''}min-h-[44px] min-w-[44px] -ml-1 flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0`}
            title="Back"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setShowProfileInfoModal(true)}
            className="flex items-center gap-2.5 overflow-hidden text-left cursor-pointer hover:opacity-85 active:scale-[0.99] transition-all"
            title={isGroup ? 'View group info & participants' : 'View contact info & edit name'}
          >
            <div className="relative shrink-0">
              {isGroup ? (
                <div className="w-10 h-10 rounded-full bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center ring-2 ring-indigo-500/20">
                  <Users className="w-5 h-5" />
                </div>
              ) : (
                <>
                  <Avatar
                    src={other?.avatar}
                    name={headerTitle}
                    size="md"
                    className="ring-2 ring-indigo-500/20"
                  />
                  {(isOtherTyping || isOtherOnline) && (
                    <span
                      className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900 ${
                        isOtherTyping ? 'animate-pulse' : ''
                      }`}
                    />
                  )}
                </>
              )}
            </div>

            <div className="overflow-hidden">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100 leading-tight truncate">
                {headerTitle}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 truncate">
                {isGroup ? (
                  <span>tap for info • {chat.participantIds.length} members</span>
                ) : isOtherTyping ? (
                  <strong className="text-indigo-600 dark:text-indigo-400 font-bold">typing...</strong>
                ) : isOtherOnline ? (
                  <span className="text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    Online • tap for info
                  </span>
                ) : (
                  <span className="text-slate-400 dark:text-slate-500">tap for contact info</span>
                )}
              </p>
            </div>
          </button>
        </div>

        {/* Right Call & Overflow Controls */}
        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0 relative" ref={moreMenuRef}>
          <button
            type="button"
            onClick={() => handleStartCall('audio')}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors cursor-pointer"
            title={`Voice call ${headerTitle}`}
            aria-label="Start voice call"
          >
            <Phone className="w-4.5 h-4.5 sm:w-5 sm:h-5" />
          </button>

          <button
            type="button"
            onClick={() => handleStartCall('video')}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors cursor-pointer"
            title={`Video call ${headerTitle}`}
            aria-label="Start video call"
          >
            <Video className="w-5 h-5" />
          </button>

          <button
            onClick={() => setMoreMenuOpen(!moreMenuOpen)}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title="Options"
            aria-label="Conversation Options"
          >
            <MoreVertical className="w-5 h-5" />
          </button>

          {moreMenuOpen && (
            <div className="absolute top-12 right-0 w-56 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl py-2 z-40 animate-in fade-in zoom-in-95 duration-150">
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setShowProfileInfoModal(true);
                }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-[13px] font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors text-left cursor-pointer"
              >
                <Info className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>{isGroup ? 'Group info & members' : 'Contact info & edit name'}</span>
              </button>

              {isGroup && onRenameGroup && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setRenameText(chat.groupName || '');
                    setShowRenameModal(true);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-[13px] font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors text-left cursor-pointer"
                >
                  <Edit2 className="w-4 h-4 text-indigo-500" />
                  <span>Rename group</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  handleStartCall('audio');
                }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-[13px] font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors text-left cursor-pointer"
              >
                <Phone className="w-4 h-4 text-emerald-600" />
                <span>{isGroup ? 'Voice group call' : 'Voice call'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  handleStartCall('video');
                }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-[13px] font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors text-left cursor-pointer"
              >
                <Video className="w-4 h-4 text-indigo-600" />
                <span>{isGroup ? 'Video group call' : 'Video call'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setShowClearConfirm(true);
                }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-[13px] font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors text-left cursor-pointer"
              >
                <Trash2 className="w-4 h-4 text-amber-500" />
                <span>Clear chat</span>
              </button>

              {onDeleteChat && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setShowRemoveChatConfirm(true);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-[13px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors text-left cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 text-rose-500" />
                  <span>{isGroup ? 'Exit & remove group' : 'Remove chat'}</span>
                </button>
              )}

              <div className="h-px bg-slate-100 dark:bg-slate-700 my-1" />

              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setCurrentRoute('settings');
                }}
                className="w-full flex items-center justify-between px-4 py-2.5 text-[13px] font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors text-left cursor-pointer"
              >
                <span className="flex items-center gap-3">
                  <Settings className="w-4 h-4 text-slate-500" />
                  <span>Settings</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setShowSwitchAccountModal(true);
                }}
                className="w-full flex items-center justify-between px-4 py-2.5 text-[13px] font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors text-left cursor-pointer"
              >
                <span className="flex items-center gap-3">
                  <UserCheck className="w-4 h-4 text-emerald-600" />
                  <span>Switch account</span>
                </span>
                <span className="w-2 h-2 rounded-full bg-slate-900 dark:bg-emerald-400" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Messages Stream */}
      <div
        onClick={(e) => {
          if (activeActionMsgId) {
            setActiveActionMsgId(null);
            setConfirmDeleteMsgId(null);
          }
          if (!(e.target as HTMLElement)?.closest('textarea, input')) {
            if (document.activeElement === textareaRef.current) {
              textareaRef.current?.blur();
            }
          }
        }}
        className="flex-1 overflow-y-auto px-3 sm:px-4 py-4 space-y-3 touch-scroll"
      >
        {loadingMessages ? (
          <div className="py-12 text-center text-xs text-slate-400">
            <div className="w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            Loading messages...
          </div>
        ) : visibleMessages.length === 0 ? (
          <div className="py-16 text-center max-w-xs mx-auto space-y-2">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              No messages yet. Say hello!
            </p>
          </div>
        ) : (
          visibleMessages.map((msg) => {
            const isMe = msg.senderId === myUid || msg.senderId === user?.id;
            const isDeleted = Boolean(msg.deletedAt);
            const isEditing = editingMsgId === msg.id;
            const isActionOpen = activeActionMsgId === msg.id;
            const isDeleteConfirmOpen = confirmDeleteMsgId === msg.id;
            const timeStr = new Date(msg.createdAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            });

            if (isDeleted) {
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                >
                  <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl text-xs italic bg-slate-100 dark:bg-slate-800/60 text-slate-400 border border-slate-200/60 dark:border-slate-700/60">
                    <span>This message was deleted.</span>
                    <button
                      type="button"
                      onClick={() => handleDeleteMessageForMe(msg.id)}
                      className="p-1 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-rose-500 cursor-pointer"
                      title="Remove for me"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            }

            const isPureSticker =
              !isDeleted &&
              !isEditing &&
              !msg.text?.trim() &&
              msg.attachments?.length === 1 &&
              msg.attachments[0].fileType === 'sticker';

            const downloadableAtt =
              msg.attachments?.find((a) => a.fileType !== 'sticker') || null;

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} group relative ${
                  isActionOpen ? 'z-30' : 'z-0'
                }`}
              >
                {/* Sender name above incoming group messages */}
                {isGroup && !isMe && (
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 ml-1 mb-0.5">
                    {personalChatService.resolveContactName(
                      contactAliases,
                      msg.senderId,
                      msg.senderName || 'Member'
                    )}
                  </span>
                )}

                <div
                  onTouchStart={(e) => handleBubbleTouchStart(msg.id, e)}
                  onTouchMove={handleBubbleTouchMove}
                  onTouchEnd={handleBubbleTouchEnd}
                  onTouchCancel={handleBubbleTouchEnd}
                  onContextMenu={(e) => {
                    if (isEditing) return;
                    e.preventDefault();
                    setConfirmDeleteMsgId(null);
                    setActiveActionMsgId(msg.id);
                  }}
                  className={`max-w-[88%] sm:max-w-lg rounded-2xl break-words relative select-none ${
                    isPureSticker
                      ? 'p-1 bg-transparent'
                      : isMe
                      ? 'px-3.5 py-2 shadow-xs bg-indigo-600 text-white rounded-tr-xs'
                      : 'px-3.5 py-2 shadow-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700/80 rounded-tl-xs'
                  }`}
                >
                  {/* Attachments */}
                  {!isEditing && msg.attachments && msg.attachments.length > 0 && (
                    <div className={`space-y-1.5 ${isPureSticker ? 'mb-0.5' : 'mb-1.5'}`}>
                      {msg.attachments.map((att) => (
                        <div key={att.id}>
                          {att.fileType === 'sticker' ? (
                            <StickerBubbleCard attachment={att} />
                          ) : att.fileType === 'image' ? (
                            <img
                              src={att.url}
                              alt={att.fileName}
                              onClick={() => {
                                if (longPressTriggeredRef.current) {
                                  longPressTriggeredRef.current = false;
                                  return;
                                }
                                setPreviewAttachment(att);
                              }}
                              className="rounded-xl max-h-60 w-auto object-cover cursor-pointer hover:opacity-95 transition-opacity"
                            />
                          ) : att.fileType === 'video' ? (
                            <video
                              src={att.url}
                              controls
                              playsInline
                              preload="metadata"
                              className="rounded-xl max-h-60 w-full bg-black"
                            />
                          ) : att.fileType === 'audio' ? (
                            <WhatsAppVoicePlayer
                              url={att.url}
                              fileName={att.fileName}
                              isMe={isMe}
                              viewOnce={att.viewOnce}
                              attachmentId={att.id}
                            />
                          ) : (
                            <a
                              href={att.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`flex items-center gap-2 p-2 rounded-xl text-xs underline ${
                                isMe ? 'text-white' : 'text-indigo-600'
                              }`}
                            >
                              <FileText className="w-4 h-4 shrink-0" />
                              <span className="truncate">{att.fileName}</span>
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Large Clean Edit Box OR Message Text */}
                  {isEditing ? (
                    <div className="w-[260px] sm:w-[340px] max-w-full bg-white dark:bg-slate-900 rounded-2xl p-3 shadow-lg border border-indigo-200 dark:border-slate-700 text-slate-900 dark:text-slate-100">
                      <textarea
                        value={editValue}
                        onChange={(e) => {
                          setEditValue(e.target.value);
                          e.target.style.height = 'auto';
                          e.target.style.height = `${Math.min(e.target.scrollHeight, 240)}px`;
                        }}
                        rows={4}
                        className="w-full min-h-[96px] max-h-[240px] p-2.5 text-sm leading-relaxed rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
                        autoFocus
                      />
                      <div className="flex justify-end gap-2 mt-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMsgId(null);
                            setEditValue('');
                          }}
                          className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(msg.id)}
                          disabled={!editValue.trim()}
                          className="px-4 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 cursor-pointer"
                        >
                          Save Changes
                        </button>
                      </div>
                    </div>
                  ) : (
                    msg.text && (
                      <>
                        <p className="text-xs sm:text-[13px] whitespace-pre-wrap leading-relaxed select-text">
                          {msg.text}
                        </p>
                        {translatingMsgId === msg.id && (
                          <div className="mt-1 flex items-center gap-1 text-[11px] opacity-80">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>Translating...</span>
                          </div>
                        )}
                        {translatedByMsgId[msg.id] && (
                          <div
                            className={`mt-1.5 pt-1.5 border-t text-xs leading-relaxed ${
                              isMe
                                ? 'border-indigo-400/40 text-indigo-100'
                                : 'border-slate-200 dark:border-slate-700 text-indigo-700 dark:text-indigo-300'
                            }`}
                          >
                            {translatedByMsgId[msg.id]}
                          </div>
                        )}
                      </>
                    )
                  )}

                  {/* Timestamp & Read Status */}
                  {!isEditing && (
                    <div
                      className={`flex items-center justify-end gap-1.5 text-[10px] mt-1 select-none ${
                        isPureSticker
                          ? 'px-2 py-0.5 rounded-full bg-white/85 dark:bg-slate-800/85 text-slate-500 shadow-2xs w-fit ml-auto'
                          : isMe
                          ? 'text-indigo-200'
                          : 'text-slate-400'
                      }`}
                    >
                      {msg.editedAt && <span className="italic opacity-80">edited</span>}
                      <span>{timeStr}</span>
                      {isMe && (
                        <span className="shrink-0">
                          {msg.status === 'read' || (msg.readBy && msg.readBy.length > 1) ? (
                            <CheckCheck className="w-3.5 h-3.5 text-emerald-300" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                        </span>
                      )}
                    </div>
                  )}

                  {/* WhatsApp-Style Top-Right Chevron Trigger */}
                  {!isEditing && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDeleteMsgId(null);
                        setActiveActionMsgId(isActionOpen ? null : msg.id);
                      }}
                      className={`absolute top-1.5 right-1.5 w-6 h-6 rounded-full flex items-center justify-center transition-all cursor-pointer z-20 ${
                        isActionOpen
                          ? 'opacity-100'
                          : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
                      } ${
                        isMe && !isPureSticker
                          ? 'bg-indigo-600/85 text-indigo-100 hover:text-white hover:bg-indigo-700/90'
                          : 'bg-white/85 dark:bg-slate-800/90 text-slate-500 hover:text-slate-800 dark:text-slate-300 dark:hover:text-white shadow-2xs'
                      }`}
                      title="Message options"
                      aria-label="Message options"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                  )}

                  {/* WhatsApp-Style Vertical Floating Action Menu */}
                  {isActionOpen && !isEditing && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className={`absolute top-8 z-40 w-48 bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200/80 dark:border-slate-700 py-1.5 text-slate-700 dark:text-slate-200 animate-in fade-in zoom-in-95 duration-100 ${
                        isMe ? 'right-0' : 'left-0 sm:left-auto sm:right-0'
                      }`}
                    >
                      {!isDeleteConfirmOpen ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setForwardingPayload({
                                text: msg.text || '',
                                attachments: msg.attachments,
                              });
                              setActiveActionMsgId(null);
                            }}
                            className="w-full flex items-center gap-3 px-4 py-2 text-[13px] font-medium hover:bg-slate-100 dark:hover:bg-slate-700/70 transition-colors text-left cursor-pointer"
                          >
                            <Forward className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                            <span>Forward</span>
                          </button>

                          {msg.text && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleCopyMessage(msg.text)}
                                className="w-full flex items-center gap-3 px-4 py-2 text-[13px] font-medium hover:bg-slate-100 dark:hover:bg-slate-700/70 transition-colors text-left cursor-pointer"
                              >
                                <Copy className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                                <span>Copy</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  handleTranslateMessage(msg.id, msg.text);
                                  setActiveActionMsgId(null);
                                }}
                                className="w-full flex items-center gap-3 px-4 py-2 text-[13px] font-medium hover:bg-slate-100 dark:hover:bg-slate-700/70 transition-colors text-left cursor-pointer"
                              >
                                <Languages className="w-4 h-4 text-indigo-500" />
                                <span>{translatedByMsgId[msg.id] ? 'Original' : 'Translate'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  handleSpeakMessage(msg.id, msg.text);
                                  setActiveActionMsgId(null);
                                }}
                                className="w-full flex items-center gap-3 px-4 py-2 text-[13px] font-medium hover:bg-slate-100 dark:hover:bg-slate-700/70 transition-colors text-left cursor-pointer"
                              >
                                <Volume2 className="w-4 h-4 text-emerald-500" />
                                <span>{speakingMsgId === msg.id ? 'Stop' : 'Listen'}</span>
                              </button>
                            </>
                          )}

                          {downloadableAtt && (
                            <button
                              type="button"
                              onClick={() => {
                                const link = document.createElement('a');
                                link.href = downloadableAtt.url;
                                link.download = downloadableAtt.fileName || 'attachment';
                                link.target = '_blank';
                                link.rel = 'noopener noreferrer';
                                link.click();
                                setActiveActionMsgId(null);
                              }}
                              className="w-full flex items-center gap-3 px-4 py-2 text-[13px] font-medium hover:bg-slate-100 dark:hover:bg-slate-700/70 transition-colors text-left cursor-pointer"
                            >
                              <Download className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                              <span>Save as</span>
                            </button>
                          )}

                          {isMe && msg.text && (
                            <>
                              <div className="h-px bg-slate-100 dark:bg-slate-700/80 my-1" />
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMsgId(msg.id);
                                  setEditValue(msg.text);
                                  setActiveActionMsgId(null);
                                }}
                                className="w-full flex items-center gap-3 px-4 py-2 text-[13px] font-medium hover:bg-slate-100 dark:hover:bg-slate-700/70 transition-colors text-left cursor-pointer"
                              >
                                <Edit2 className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                                <span>Edit</span>
                              </button>
                            </>
                          )}

                          <div className="h-px bg-slate-100 dark:bg-slate-700/80 my-1" />
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteMsgId(msg.id)}
                            className="w-full flex items-center gap-3 px-4 py-2 text-[13px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors text-left cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                            <span>Delete</span>
                          </button>
                        </>
                      ) : (
                        <div className="p-2 space-y-1.5 text-xs font-semibold">
                          <button
                            type="button"
                            onClick={() => handleDeleteMessageForMe(msg.id)}
                            className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-600 text-left cursor-pointer"
                          >
                            Delete for Me
                          </button>
                          {isMe && (
                            <button
                              type="button"
                              onClick={() => handleDeleteMessageForEveryone(msg.id)}
                              className="w-full px-3 py-2 rounded-xl bg-rose-600 text-white hover:bg-rose-700 text-left cursor-pointer"
                            >
                              Delete for Everyone
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteMsgId(null);
                              setActiveActionMsgId(null);
                            }}
                            className="w-full px-3 py-1.5 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700 text-center cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {!isEditing &&
                  Boolean(msg.text?.trim()) &&
                  !(
                    Boolean(msg.attachments?.some((a) => a.fileType === 'audio')) &&
                    /^🎙️\s*Voice Message\s*\(\d+s\)$/i.test(msg.text.trim())
                  ) && (
                    <MessageReadAloudButton
                      messageId={msg.id}
                      text={msg.text}
                      alignRight={isMe}
                    />
                  )}
              </div>
            );
          })
        )}

        {/* Other user is typing animation */}
        {!isGroup && isOtherTyping && (
          <div className="flex items-center gap-2 text-xs text-slate-400 animate-in fade-in">
            <div className="flex gap-1 items-center bg-white dark:bg-slate-800 px-3 py-1.5 rounded-full border border-slate-200 dark:border-slate-700 shadow-2xs">
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-bounce" />
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-bounce [animation-delay:0.2s]" />
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-bounce [animation-delay:0.4s]" />
              <span className="text-[10px] font-semibold text-slate-500 ml-1">
                {headerTitle} is typing...
              </span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Message Composer Matching User Screenshot */}
      <div
        ref={composerWrapperRef}
        onPaste={handlePasteMedia}
        className="bg-slate-100/90 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 shrink-0"
      >
        <div className="p-2.5 sm:p-3">
          {showAIMagic && (
            <AIChatMagicPopover
              familyId={chat.familyId}
              draftText={text}
              recentMessages={visibleMessages.slice(-6).map((m) => ({
                senderName: m.senderName || 'Member',
                text: m.text || '',
              }))}
              onApplyText={(newText) => setText(newText)}
              speechSupported={speechSupported}
              isListeningSpeech={isListeningSpeech}
              onVoiceToText={handleToggleSpeechDictation}
              onClose={() => setShowAIMagic(false)}
            />
          )}

          <StagedAttachmentsTray
            items={stagedItems}
            onRemove={removeStagedItem}
            onRetry={retryStagedItem}
            onEditImage={(item) => setEditingStagedItem(item)}
          />

          {isRecording && (
            <WhatsAppRecordingBar
              stream={recordingStream}
              seconds={recordingSeconds}
              isLocked={isRecordingLocked}
              isPaused={isRecordingPaused}
              viewOnce={voiceViewOnce}
              dragOffset={recordingDragOffset}
              onTogglePause={togglePauseVoice}
              onToggleViewOnce={toggleVoiceViewOnce}
              onCancel={cancelVoice}
              onSend={stopAndSendVoice}
            />
          )}

          {/* Pill Composer kept mounted in DOM during recording so mobile keyboard stays open until lowered */}
          <div
            className={
              isRecording
                ? 'fixed bottom-0 left-0 w-px h-px opacity-0 pointer-events-none overflow-hidden'
                : 'flex items-end gap-2'
            }
            aria-hidden={isRecording}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip"
              onChange={handleFileSelect}
              className="hidden"
            />

            {/* Pill Capsule: [Emoji/Keyboard] [Message] [AI] [Paperclip] [Camera] */}
            <div className="flex-1 flex items-center gap-0.5 sm:gap-1 bg-white dark:bg-slate-800 rounded-full border border-slate-200 dark:border-slate-700 px-2 sm:px-3 py-1 shadow-xs focus-within:ring-2 focus-within:ring-emerald-500/30 min-w-0">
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

              <textarea
                ref={textareaRef}
                rows={1}
                value={text}
                onChange={handleTextChange}
                onKeyDown={handleKeyDown}
                onFocus={() => {
                  setShowAIMagic(false);
                  setShowTray(false);
                  setActiveActionMsgId(null);
                }}
                onClick={() => {
                  setShowAIMagic(false);
                  setShowTray(false);
                  setActiveActionMsgId(null);
                }}
                placeholder="Message"
                className="flex-1 min-w-0 bg-transparent border-0 outline-none focus:outline-none focus:ring-0 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 text-sm py-1.5 px-1 resize-none max-h-32 min-h-[38px] leading-snug"
              />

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

              {text.length === 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="p-1.5 sm:p-2 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors cursor-pointer shrink-0"
                    title="Attach photo, video or document"
                    aria-label="Attach file"
                  >
                    <Paperclip className="w-5 h-5 -rotate-45" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowDirectCamera(true)}
                    className="p-1.5 sm:p-2 text-slate-500 hover:text-emerald-600 dark:text-slate-400 dark:hover:text-emerald-400 transition-colors cursor-pointer shrink-0"
                    title="Camera: Snap photo or record video"
                    aria-label="Open camera"
                  >
                    <Camera className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>

            {/* Outside Right Circular Green Mic (hold/slide/tap) / Send Button */}
            {text.trim().length === 0 && stagedItems.length === 0 ? (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onPointerDown={handleMicPointerDown}
                style={{ touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}
                className="w-11 h-11 rounded-full bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white flex items-center justify-center shrink-0 shadow-md transition-all cursor-pointer select-none"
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
            onInsertEmoji={(emoji) => setText((prev) => prev + emoji)}
            onBackspace={() =>
              setText((prev) => {
                const chars = Array.from(prev);
                chars.pop();
                return chars.join('');
              })
            }
            onSendSticker={handleSendSticker}
          />
        )}
      </div>

      {/* Direct Camera Photo/Video Capture into this Personal/Group Chat */}
      <CameraShareModal
        isOpen={showDirectCamera}
        onClose={() => setShowDirectCamera(false)}
        personalChats={[]}
        chatRoomId={chat.id}
        directTargetLabel={headerTitle}
        onCaptureDirect={handleDirectCameraSend}
      />

      {/* Optional WhatsApp-Style Image Editor for any staged image */}
      <WhatsAppImageEditorModal
        isOpen={Boolean(editingStagedItem)}
        file={editingStagedItem?.file || null}
        initialCaption={text}
        targetLabel={headerTitle}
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

      <SwitchAccountModal
        isOpen={showSwitchAccountModal}
        onClose={() => setShowSwitchAccountModal(false)}
      />

      {/* Forward Message Modal */}
      <ForwardMessageModal
        isOpen={Boolean(forwardingPayload)}
        payload={forwardingPayload}
        onClose={() => setForwardingPayload(null)}
      />

      {/* Media Viewer Modal */}
      {previewAttachment && (
        <MediaViewerModal
          attachment={previewAttachment}
          onClose={() => setPreviewAttachment(null)}
        />
      )}

      {/* Clear Chat Confirmation Modal (Clear for Me vs Clear for Everyone) */}
      <Modal
        isOpen={showClearConfirm}
        onClose={() => !clearing && setShowClearConfirm(false)}
        title="Clear Chat?"
        maxWidth="sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Choose whether to clear messages only for yourself or for everyone in "{headerTitle}".
          </p>
          <div className="flex flex-col sm:flex-row justify-end gap-2 pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowClearConfirm(false)}
              disabled={clearing}
            >
              Cancel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={clearing}
              onClick={handleClearForMe}
            >
              Clear for Me
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={clearing}
              onClick={handleClearForEveryone}
              icon={<Trash2 className="w-3.5 h-3.5" />}
            >
              Clear for Everyone
            </Button>
          </div>
        </div>
      </Modal>

      {/* Confirm Remove Chat / Leave Group Modal */}
      <Modal
        isOpen={showRemoveChatConfirm}
        onClose={() => !removingChat && setShowRemoveChatConfirm(false)}
        title={isGroup ? 'Remove Group?' : 'Remove Chat?'}
        maxWidth="sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Remove "{headerTitle}" from your conversations?
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowRemoveChatConfirm(false)}
              disabled={removingChat}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={removingChat}
              onClick={handleConfirmRemoveChat}
              icon={<Trash2 className="w-3.5 h-3.5" />}
            >
              Remove
            </Button>
          </div>
        </div>
      </Modal>

      {/* Rename Group Modal */}
      <Modal
        isOpen={showRenameModal}
        onClose={() => !renaming && setShowRenameModal(false)}
        title="Rename Group"
        maxWidth="sm"
      >
        <form onSubmit={handleConfirmRenameGroup} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              Group Name
            </label>
            <input
              type="text"
              value={renameText}
              onChange={(e) => setRenameText(e.target.value)}
              placeholder="Enter group name"
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              autoFocus
              required
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowRenameModal(false)}
              disabled={renaming}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              loading={renaming}
              disabled={!renameText.trim()}
            >
              Save
            </Button>
          </div>
        </form>
      </Modal>

      {/* Contact / Group Profile Info & Edit Saved Display Name Modal */}
      <ContactProfileInfoModal
        isOpen={showProfileInfoModal}
        onClose={() => setShowProfileInfoModal(false)}
        currentUserId={myUid}
        aliases={contactAliases}
        contact={
          !isGroup && otherId
            ? ({
                userId: otherId,
                originalName: other?.name || 'Family Member',
                avatar: other?.avatar,
                email: other?.email,
                role: other?.role,
                isOnline: isOtherOnline,
              } as ContactProfileTarget)
            : null
        }
        group={
          isGroup
            ? ({
                groupName: chat.groupName || 'Private Group',
                canRename: Boolean(onRenameGroup),
                members: chat.participantIds.map((pid) => {
                  const info = chat.participantDetails?.[pid];
                  return {
                    userId: pid,
                    originalName: info?.name || 'Member',
                    avatar: info?.avatar,
                    email: info?.email,
                    role: info?.role,
                  };
                }),
              } as GroupProfileTarget)
            : null
        }
        onStartVoiceCall={() => handleStartCall('audio')}
        onStartVideoCall={() => handleStartCall('video')}
        onStartGroupCall={(type) => handleStartCall(type)}
        onTriggerRenameGroup={
          onRenameGroup
            ? () => {
                setRenameText(chat.groupName || '');
                setShowRenameModal(true);
              }
            : undefined
        }
      />
    </div>
  );
};
