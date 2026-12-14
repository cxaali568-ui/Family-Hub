import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useFamily } from '../../context/FamilyContext';
import { useToast } from '../../context/ToastContext';
import { auth } from '../../lib/firebase';
import { chatService } from '../../services/chatService';
import { personalChatService } from '../../services/personalChatService';
import { Attachment, PersonalChat } from '../../types';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Avatar } from '../ui/Avatar';
import { Check, Forward, Search, Send, Users } from 'lucide-react';

export interface ForwardPayload {
  text: string;
  attachments?: Attachment[];
}

interface ForwardMessageModalProps {
  isOpen: boolean;
  payload: ForwardPayload | null;
  onClose: () => void;
}

interface ForwardTarget {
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

export const ForwardMessageModal: React.FC<ForwardMessageModalProps> = ({
  isOpen,
  payload,
  onClose,
}) => {
  const { user } = useAuth();
  const { family, members } = useFamily();
  const { showError, showSuccess } = useToast();
  const myUid = auth.currentUser?.uid || user?.id || '';

  const [personalChats, setPersonalChats] = useState<PersonalChat[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<Record<string, boolean>>({});
  const [sending, setSending] = useState(false);

  const contactAliases = useMemo(
    () => (myUid ? personalChatService.getContactAliases(myUid) : {}),
    [myUid]
  );

  useEffect(() => {
    if (!isOpen || !myUid) {
      setSelectedKeys({});
      setSearchQuery('');
      return;
    }

    const unsub = personalChatService.subscribeUserPersonalChats(
      family?.id || 'direct',
      myUid,
      (chats: PersonalChat[]) => setPersonalChats(chats)
    );
    return () => unsub();
  }, [isOpen, family?.id, myUid]);

  const targets = useMemo<ForwardTarget[]>(() => {
    const list: ForwardTarget[] = [];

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

    const coveredIds = new Set<string>();
    personalChats.forEach((c) => {
      const otherId = c.isGroup ? '' : c.participantIds.find((id) => id !== myUid) || '';
      if (otherId) coveredIds.add(otherId);
      const other = otherId ? c.participantDetails?.[otherId] : undefined;
      const label = c.isGroup
        ? c.groupName || 'Private Group'
        : personalChatService.resolveContactName(contactAliases, otherId, other?.name || 'Direct Chat');
      list.push({
        key: `pchat_${c.id}`,
        kind: 'personal',
        label,
        subtitle: c.isGroup ? `Group • ${c.participantIds.length} members` : 'Direct chat',
        avatar: c.isGroup ? undefined : other?.avatar,
        isGroup: Boolean(c.isGroup),
        chat: c,
      });
    });

    members.forEach((m) => {
      const mId =
        m.userId ||
        (family?.id && m.id?.startsWith(`${family.id}_`) ? m.id.slice(family.id.length + 1) : m.id);
      if (!mId || mId === myUid || m.status === 'removed' || coveredIds.has(mId)) return;
      const label = personalChatService.resolveContactName(
        contactAliases,
        mId,
        m.userName || 'Family Member'
      );
      list.push({
        key: `member_${mId}`,
        kind: 'member',
        label,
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

    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (t) => t.label.toLowerCase().includes(q) || t.subtitle.toLowerCase().includes(q)
    );
  }, [family, members, personalChats, myUid, contactAliases, searchQuery]);

  const selectedTargets = useMemo(
    () => targets.filter((t) => selectedKeys[t.key]),
    [targets, selectedKeys]
  );

  const toggleKey = (key: string) => {
    setSelectedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleForwardSend = async () => {
    if (!payload || !user || selectedTargets.length === 0) return;

    setSending(true);
    try {
      const forwardedAttachments = payload.attachments?.length ? payload.attachments : undefined;
      const forwardedText = payload.text || '';
      const firstAttType = forwardedAttachments?.[0]?.fileType;
      const personalType: 'text' | 'image' | 'file' | 'voice' =
        firstAttType === 'audio'
          ? 'voice'
          : firstAttType === 'image'
          ? 'image'
          : forwardedAttachments?.length
          ? 'file'
          : 'text';

      for (const target of selectedTargets) {
        if (target.kind === 'family' && family) {
          const roomId = `${family.id}_general`;
          await chatService.ensureChatRoomExists(
            roomId,
            family.id,
            family.name || 'Family Group',
            myUid
          );
          await chatService.sendMessage({
            chatRoomId: roomId,
            familyId: family.id,
            sender: user,
            text: forwardedText,
            attachments: forwardedAttachments,
          });
        } else if (target.kind === 'personal' && target.chat) {
          const chat = target.chat;
          const otherId = chat.isGroup
            ? 'group'
            : chat.participantIds.find((id) => id !== myUid) || '';
          await personalChatService.sendPersonalMessage({
            chatId: chat.id,
            familyId: chat.familyId || family?.id || 'direct',
            sender: user,
            recipient: {
              id: otherId,
              name: target.label,
            },
            participantIds: chat.participantIds,
            text: forwardedText,
            attachments: forwardedAttachments,
            type: personalType,
          });
        } else if (target.kind === 'member' && target.member && family) {
          const ensuredChat = await personalChatService.ensurePersonalChatExists({
            familyId: family.id,
            currentUser: user,
            otherMember: target.member,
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
            text: forwardedText,
            attachments: forwardedAttachments,
            type: personalType,
          });
        }
      }

      showSuccess(
        `Forwarded to ${selectedTargets.length} ${selectedTargets.length === 1 ? 'chat' : 'chats'}`
      );
      onClose();
    } catch (err: any) {
      showError(err?.message || 'Could not forward message.');
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={() => !sending && onClose()} title="Forward to..." maxWidth="sm">
      <div className="space-y-3">
        {payload && (
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
            <Forward className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="truncate">
              {payload.text?.trim()
                ? payload.text
                : payload.attachments?.[0]?.fileName || 'Media attachment'}
            </span>
          </div>
        )}

        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search chats or contacts..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl">
          {targets.length === 0 ? (
            <p className="p-4 text-center text-xs text-slate-400">No chats found.</p>
          ) : (
            targets.map((target) => {
              const checked = Boolean(selectedKeys[target.key]);
              return (
                <button
                  key={target.key}
                  type="button"
                  onClick={() => toggleKey(target.key)}
                  className={`w-full p-2.5 flex items-center justify-between gap-2.5 text-left cursor-pointer transition-colors ${
                    checked
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {target.isGroup && !target.avatar ? (
                      <div className="w-9 h-9 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                        <Users className="w-4 h-4" />
                      </div>
                    ) : (
                      <Avatar src={target.avatar} name={target.label} size="sm" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {target.label}
                      </p>
                      <p className="text-[10px] text-slate-400 truncate">{target.subtitle}</p>
                    </div>
                  </div>

                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center border shrink-0 transition-colors ${
                      checked
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    {checked && <Check className="w-3 h-3" />}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="outline" size="sm" onClick={onClose} disabled={sending}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            loading={sending}
            disabled={selectedTargets.length === 0}
            onClick={handleForwardSend}
            icon={<Send className="w-3.5 h-3.5" />}
          >
            Forward {selectedTargets.length > 0 ? `(${selectedTargets.length})` : ''}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
