import React, { useState, useEffect } from 'react';
import { Modal } from '../ui/Modal';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { personalChatService } from '../../services/personalChatService';
import { useToast } from '../../context/ToastContext';
import {
  Edit2,
  Check,
  RotateCcw,
  Phone,
  Video,
  MessageSquare,
  Mail,
  Shield,
  Users,
  ArrowLeft,
} from 'lucide-react';

export interface ContactProfileTarget {
  userId: string;
  originalName: string;
  avatar?: string;
  email?: string;
  phone?: string;
  role?: string;
  isOnline?: boolean;
  familyId?: string;
  isExternal?: boolean;
}

export interface GroupProfileTarget {
  groupName: string;
  members: ContactProfileTarget[];
  canRename?: boolean;
}

interface ContactProfileInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUserId: string;
  aliases: Record<string, string>;
  contact?: ContactProfileTarget | null;
  group?: GroupProfileTarget | null;
  onStartVoiceCall?: (target: ContactProfileTarget) => void;
  onStartVideoCall?: (target: ContactProfileTarget) => void;
  onStartGroupCall?: (type: 'audio' | 'video') => void;
  onOpenChat?: (target: ContactProfileTarget) => void;
  onTriggerRenameGroup?: () => void;
}

export const ContactProfileInfoModal: React.FC<ContactProfileInfoModalProps> = ({
  isOpen,
  onClose,
  currentUserId,
  aliases,
  contact = null,
  group = null,
  onStartVoiceCall,
  onStartVideoCall,
  onStartGroupCall,
  onOpenChat,
  onTriggerRenameGroup,
}) => {
  const { showSuccess, showError } = useToast();
  const [selectedMember, setSelectedMember] = useState<ContactProfileTarget | null>(null);
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [saving, setSaving] = useState(false);

  const activeContact = selectedMember || contact;

  useEffect(() => {
    if (!isOpen) {
      setSelectedMember(null);
      setIsEditingName(false);
      return;
    }
    const target = selectedMember || contact;
    if (target) {
      const saved = aliases[target.userId]?.trim() || '';
      setDraftName(saved || target.originalName);
      setIsEditingName(false);
    }
  }, [isOpen, contact?.userId, selectedMember?.userId, aliases]);

  const handleSaveName = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeContact || !currentUserId) return;
    const trimmed = draftName.trim();
    if (!trimmed) {
      showError('Please enter a name.');
      return;
    }

    setSaving(true);
    try {
      const nextValue = trimmed === activeContact.originalName ? '' : trimmed;
      await personalChatService.setContactAlias(currentUserId, activeContact.userId, nextValue);
      setIsEditingName(false);
      showSuccess(nextValue ? `Saved name as "${trimmed}"` : 'Reset to original name');
    } catch (err: any) {
      showError(err?.message || 'Could not update saved name.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetOriginal = async () => {
    if (!activeContact || !currentUserId) return;
    setSaving(true);
    try {
      await personalChatService.setContactAlias(currentUserId, activeContact.userId, '');
      setDraftName(activeContact.originalName);
      setIsEditingName(false);
      showSuccess('Restored original name');
    } catch (err: any) {
      showError(err?.message || 'Could not reset name.');
    } finally {
      setSaving(false);
    }
  };

  // Group Info view when opened on a group and no individual member is drilled into
  if (group && !activeContact) {
    return (
      <Modal isOpen={isOpen} onClose={onClose} title="Group Info" maxWidth="md">
        <div className="space-y-5">
          <div className="flex flex-col items-center text-center gap-2.5 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="w-16 h-16 rounded-full bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center ring-4 ring-indigo-500/15">
              <Users className="w-8 h-8" />
            </div>
            <div className="space-y-0.5">
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                {group.groupName}
              </h3>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Group • {group.members.length} participants
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              {onStartGroupCall && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      onClose();
                      onStartGroupCall('audio');
                    }}
                    icon={<Phone className="w-4 h-4 text-emerald-600" />}
                  >
                    Voice Call
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      onClose();
                      onStartGroupCall('video');
                    }}
                    icon={<Video className="w-4 h-4 text-indigo-600" />}
                  >
                    Video Call
                  </Button>
                </>
              )}
              {group.canRename && onTriggerRenameGroup && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    onClose();
                    onTriggerRenameGroup();
                  }}
                  icon={<Edit2 className="w-4 h-4" />}
                >
                  Rename
                </Button>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1">
              Participants (Tap to view info or edit name)
            </p>
            <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
              {group.members.map((m) => {
                const isSelf = m.userId === currentUserId;
                const displayName = personalChatService.resolveContactName(
                  aliases,
                  m.userId,
                  m.originalName
                );
                const hasAlias = Boolean(aliases[m.userId]?.trim() && aliases[m.userId]?.trim() !== m.originalName);

                return (
                  <button
                    key={m.userId}
                    type="button"
                    disabled={isSelf}
                    onClick={() => {
                      if (!isSelf) setSelectedMember(m);
                    }}
                    className={`w-full flex items-center justify-between gap-3 p-2.5 rounded-2xl text-left transition-colors ${
                      isSelf
                        ? 'bg-slate-50/70 dark:bg-slate-800/30 opacity-85 cursor-default'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar src={m.avatar} name={displayName} size="md" status={m.isOnline ? 'online' : undefined} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                            {displayName}
                          </p>
                          {isSelf && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300">
                              You
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {hasAlias ? `Original: ${m.originalName} • ` : ''}
                          {m.role || 'Member'}
                        </p>
                      </div>
                    </div>
                    {!isSelf && (
                      <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 shrink-0 flex items-center gap-1">
                        <Edit2 className="w-3.5 h-3.5" /> Edit
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </Modal>
    );
  }

  if (!activeContact) return null;

  const customAlias = aliases[activeContact.userId]?.trim() || '';
  const effectiveName = customAlias || activeContact.originalName || 'Family Member';
  const hasCustomName = Boolean(customAlias && customAlias !== activeContact.originalName);

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Contact Profile Info" maxWidth="md">
      <div className="space-y-5">
        {selectedMember && group && (
          <button
            type="button"
            onClick={() => {
              setSelectedMember(null);
              setIsEditingName(false);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to {group.groupName}</span>
          </button>
        )}

        {/* Header Card */}
        <div className="flex flex-col items-center text-center gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <Avatar
            src={activeContact.avatar}
            name={effectiveName}
            size="xl"
            status={activeContact.isOnline ? 'online' : undefined}
            className="ring-4 ring-emerald-500/20"
          />
          <div className="space-y-1 max-w-full px-2">
            <h3 className="text-lg font-extrabold text-slate-900 dark:text-slate-100 truncate">
              {effectiveName}
            </h3>
            {hasCustomName && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Original name: <span className="font-semibold">{activeContact.originalName}</span>
              </p>
            )}
            <div className="flex items-center justify-center gap-2 pt-0.5">
              {activeContact.role && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300 capitalize">
                  <Shield className="w-3 h-3" />
                  {activeContact.role}
                </span>
              )}
              {activeContact.isOnline !== undefined && (
                <span
                  className={`text-[11px] font-bold ${
                    activeContact.isOnline ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                  }`}
                >
                  {activeContact.isOnline ? '● Online' : 'Offline'}
                </span>
              )}
            </div>
          </div>

          {/* Quick Actions */}
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {onOpenChat && (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  onClose();
                  onOpenChat(activeContact);
                }}
                icon={<MessageSquare className="w-4 h-4" />}
              >
                Message
              </Button>
            )}
            {onStartVoiceCall && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  onClose();
                  onStartVoiceCall(activeContact);
                }}
                icon={<Phone className="w-4 h-4 text-emerald-600" />}
              >
                Voice Call
              </Button>
            )}
            {onStartVideoCall && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  onClose();
                  onStartVideoCall(activeContact);
                }}
                icon={<Video className="w-4 h-4 text-indigo-600" />}
              >
                Video Call
              </Button>
            )}
          </div>
        </div>

        {/* Custom Display Name Editor */}
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                Saved Display Name
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Save your own custom name for this contact in chats & calls
              </p>
            </div>
            {!isEditingName && (
              <button
                type="button"
                onClick={() => {
                  setDraftName(effectiveName);
                  setIsEditingName(true);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors cursor-pointer shrink-0"
              >
                <Edit2 className="w-3.5 h-3.5" />
                Edit Name
              </button>
            )}
          </div>

          {isEditingName ? (
            <form onSubmit={handleSaveName} className="space-y-2.5 pt-1">
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                maxLength={60}
                placeholder="Enter custom contact name..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-indigo-400 dark:border-indigo-500 text-sm font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                autoFocus
              />
              <div className="flex items-center justify-between gap-2">
                {hasCustomName ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleResetOriginal}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset original
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setIsEditingName(false)}
                    disabled={saving}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    variant="primary"
                    loading={saving}
                    icon={<Check className="w-3.5 h-3.5" />}
                  >
                    Save Name
                  </Button>
                </div>
              </div>
            </form>
          ) : (
            <div className="flex items-center justify-between pt-1">
              <span className="text-sm font-bold text-slate-800 dark:text-slate-200">
                {effectiveName}
              </span>
              {hasCustomName && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleResetOriginal}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-rose-600 dark:text-slate-400 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Use original
                </button>
              )}
            </div>
          )}
        </div>

        {/* Contact Details (Email / Phone) */}
        {(activeContact.email || activeContact.phone) && (
          <div className="space-y-2 rounded-2xl border border-slate-100 dark:border-slate-800 p-3.5">
            {activeContact.email && (
              <div className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                <span className="truncate font-medium">{activeContact.email}</span>
              </div>
            )}
            {activeContact.phone && (
              <div className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                <Phone className="w-4 h-4 text-slate-400 shrink-0" />
                <span className="font-medium">{activeContact.phone}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
