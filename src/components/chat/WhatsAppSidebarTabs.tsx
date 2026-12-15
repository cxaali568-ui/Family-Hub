import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  Bot,
  Camera,
  ChevronRight,
  ExternalLink,
  Film,
  Music,
  Phone,
  PhoneMissed,
  Play,
  Sparkles,
  Square,
  Users,
  Video,
} from 'lucide-react';
import {
  CallParticipantInfo,
  CallSession,
  CallType,
  Family,
  FamilyMember,
  PersonalChat,
  User,
} from '../../types';
import { callService } from '../../services/callService';
import { personalChatService } from '../../services/personalChatService';
import { DEFAULT_RINGTONE_PRESETS, ringtoneService } from '../../services/ringtoneService';
import { Avatar } from '../ui/Avatar';

interface QuickCallTarget {
  id: string;
  key: string;
  name: string;
  avatar?: string;
  subtitle: string;
  isGroup: boolean;
  familyId: string;
  chatId: string;
  calleeIds: string[];
  participantDetails: Record<string, CallParticipantInfo>;
}

function formatCallListTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase();
  }
  const diffDays = Math.floor((now.getTime() - d.getTime()) / (24 * 60 * 60 * 1000));
  if (diffDays <= 1) return 'Yesterday';
  return d.toLocaleDateString([], { day: '2-digit', month: '2-digit', year: '2-digit' });
}

function formatCallDurationShort(startedAt?: string, endedAt?: string): string {
  if (!startedAt || !endedAt) return '';
  const sec = Math.max(
    0,
    Math.round((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 1000)
  );
  if (!sec || isNaN(sec)) return '';
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}m ${rem}s`;
}

// ============================================================
// 1. WhatsApp-Style Calls Tab (Ringtone Card + Recent + Quick Call)
// ============================================================
interface WhatsAppCallsTabViewProps {
  currentUser: User | null;
  myUid: string;
  family: Family | null;
  chatRoomId: string;
  members: FamilyMember[];
  personalChats: PersonalChat[];
  contactAliases: Record<string, string>;
  onStartCall: (input: {
    familyId: string;
    chatId: string;
    chatName: string;
    isGroup: boolean;
    type: CallType;
    calleeIds: string[];
    participantDetails: Record<string, CallParticipantInfo>;
  }) => Promise<void>;
  onOpenRingtoneModal: () => void;
}

export const WhatsAppCallsTabView: React.FC<WhatsAppCallsTabViewProps> = ({
  currentUser,
  myUid,
  family,
  chatRoomId,
  members,
  personalChats,
  contactAliases,
  onStartCall,
  onOpenRingtoneModal,
}) => {
  const [recentCalls, setRecentCalls] = useState<CallSession[]>([]);
  const [pref, setPref] = useState(() => ringtoneService.getPreference(myUid));
  const [previewing, setPreviewing] = useState(false);

  useEffect(() => {
    setPref(ringtoneService.getPreference(myUid));
    const unsubPref = ringtoneService.subscribe(() => {
      setPref(ringtoneService.getPreference(myUid));
    });
    return () => {
      unsubPref();
    };
  }, [myUid]);

  useEffect(() => {
    if (!myUid) {
      setRecentCalls([]);
      return;
    }
    return callService.subscribeRecentCalls(myUid, setRecentCalls);
  }, [myUid]);

  const activeToneLabel = useMemo(() => {
    if (pref.mode === 'custom') {
      return pref.customFileName || 'Custom Caller Tune';
    }
    return (
      DEFAULT_RINGTONE_PRESETS.find((p) => p.id === pref.presetId)?.name || 'Family Marimba'
    );
  }, [pref]);

  const quickTargets = useMemo<QuickCallTarget[]>(() => {
    if (!currentUser || !myUid) return [];
    const list: QuickCallTarget[] = [];
    const seenSingleIds = new Set<string>();

    const meDetail: CallParticipantInfo = {
      id: myUid,
      name: currentUser.name || currentUser.fullName || 'You',
      avatar: currentUser.avatar || currentUser.profileImage || '',
    };

    const resolveMemberUid = (m: FamilyMember) =>
      m.userId ||
      (family?.id && m.id?.startsWith(`${family.id}_`) ? m.id.slice(family.id.length + 1) : m.id);

    // 1. Family Group Call row
    if (family) {
      const famCallees = Array.from(
        new Set(
          members
            .filter((m) => !m.status || m.status === 'active' || (m.status as string) === 'approved')
            .map(resolveMemberUid)
            .filter((id): id is string => Boolean(id) && id !== myUid)
        )
      ).slice(0, 7);

      if (famCallees.length > 0) {
        const participantDetails: Record<string, CallParticipantInfo> = { [myUid]: meDetail };
        members.forEach((m) => {
          const mid = resolveMemberUid(m);
          if (mid && mid !== myUid) {
            participantDetails[mid] = {
              id: mid,
              name: personalChatService.resolveContactName(
                contactAliases,
                mid,
                m.userName || 'Member'
              ),
              avatar: m.userPhoto || '',
            };
          }
        });
        list.push({
          id: family.id,
          key: `group_${family.id}`,
          name: family.name || 'Family Group',
          avatar: family.photo || family.avatar,
          subtitle: `Group call · ${famCallees.length + 1} members`,
          isGroup: true,
          familyId: family.id,
          chatId: chatRoomId || `${family.id}_general`,
          calleeIds: famCallees,
          participantDetails,
        });
      }
    }

    // 2. Active Family Members
    members.forEach((m) => {
      const mid = resolveMemberUid(m);
      if (!mid || mid === myUid || m.status === 'removed' || seenSingleIds.has(mid)) return;
      seenSingleIds.add(mid);
      const displayName = personalChatService.resolveContactName(
        contactAliases,
        mid,
        m.userName || 'Family Member'
      );
      const famId = family?.id || 'direct';
      list.push({
        id: mid,
        key: `member_${mid}`,
        name: displayName,
        avatar: m.userPhoto,
        subtitle: m.role === 'owner' ? 'Family Owner' : m.role === 'admin' ? 'Admin' : 'Family Member',
        isGroup: false,
        familyId: famId,
        chatId: personalChatService.getPersonalChatId(famId, myUid, mid),
        calleeIds: [mid],
        participantDetails: {
          [myUid]: meDetail,
          [mid]: { id: mid, name: displayName, avatar: m.userPhoto || '' },
        },
      });
    });

    // 3. Direct / External Personal Contacts not already listed
    personalChats.forEach((chat) => {
      if (chat.isGroup) return;
      const otherId = chat.participantIds.find((id) => id !== myUid);
      if (!otherId || seenSingleIds.has(otherId)) return;
      seenSingleIds.add(otherId);
      const info = chat.participantDetails?.[otherId];
      const displayName = personalChatService.resolveContactName(
        contactAliases,
        otherId,
        info?.name || 'Contact'
      );
      const famId = chat.isDirectExternal ? 'direct' : chat.familyId || family?.id || 'direct';
      list.push({
        id: otherId,
        key: `personal_${otherId}`,
        name: displayName,
        avatar: info?.avatar,
        subtitle: chat.isDirectExternal ? 'Direct Contact' : 'Family Contact',
        isGroup: false,
        familyId: famId,
        chatId: chat.id,
        calleeIds: [otherId],
        participantDetails: {
          [myUid]: meDetail,
          [otherId]: { id: otherId, name: displayName, avatar: info?.avatar || '' },
        },
      });
    });

    return list;
  }, [currentUser, myUid, family, chatRoomId, members, personalChats, contactAliases]);

  const handleTogglePreview = async () => {
    if (previewing) {
      ringtoneService.stopActivePlayback();
      setPreviewing(false);
      return;
    }
    setPreviewing(true);
    await ringtoneService.startIncomingRingtone(myUid, { loop: false });
    setTimeout(() => setPreviewing(false), 3000);
  };

  const handleRedial = (session: CallSession, type: CallType) => {
    if (!currentUser || !myUid) return;
    const isOut = session.callerId === myUid;
    const targetIds = isOut
      ? session.calleeIds
      : session.isGroup
      ? Array.from(
          new Set([session.callerId, ...(session.calleeIds || [])].filter((id) => id !== myUid))
        )
      : [session.callerId];

    if (!targetIds.length) return;
    void onStartCall({
      familyId: session.familyId || family?.id || 'direct',
      chatId: session.chatId,
      chatName: session.chatName,
      isGroup: Boolean(session.isGroup),
      type,
      calleeIds: targetIds,
      participantDetails: session.participantDetails || {},
    });
  };

  return (
    <div className="flex-1 overflow-y-auto touch-scroll bg-white dark:bg-slate-900 pb-6">
      {/* Call Ringtone & Caller Tune Quick Config Card */}
      <div className="p-3.5 sm:p-4 border-b border-slate-100 dark:border-slate-800">
        <div className="p-3.5 rounded-2xl bg-emerald-50/75 dark:bg-emerald-950/35 border border-emerald-200/70 dark:border-emerald-900/50 space-y-2.5">
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                <Music className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                  Ringtone & Caller Tune
                </p>
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold truncate">
                  {pref.mode === 'custom' && pref.customMediaType === 'video' ? '🎬 ' : '♫ '}
                  {activeToneLabel}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleTogglePreview}
                className="w-9 h-9 rounded-xl bg-white dark:bg-slate-800 border border-emerald-200/80 dark:border-slate-700 text-emerald-700 dark:text-emerald-300 flex items-center justify-center cursor-pointer hover:bg-emerald-100/60 transition-colors"
                title={previewing ? 'Stop preview' : 'Preview active tone'}
                aria-label={previewing ? 'Stop preview' : 'Preview active tone'}
              >
                {previewing ? (
                  <Square className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current" />
                )}
              </button>

              <button
                type="button"
                onClick={onOpenRingtoneModal}
                className="px-3 h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer transition-colors"
              >
                Change
              </button>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
            Set custom audio or short video clips — callers hear or watch your tune until you answer.
          </p>
        </div>
      </div>

      {/* Recent Call History */}
      {recentCalls.length > 0 && (
        <div className="pt-2 pb-1 border-b border-slate-100 dark:border-slate-800/80">
          <p className="px-4 py-1.5 text-xs font-bold text-slate-500 dark:text-slate-400">
            Recent
          </p>
          <div>
            {recentCalls.slice(0, 12).map((call) => {
              const isOutgoing = call.callerId === myUid;
              const isMissedOrDeclined =
                !isOutgoing && (call.status === 'missed' || call.status === 'declined');
              const otherEntry = !call.isGroup
                ? Object.values(call.participantDetails || {}).find((p) => p.id !== myUid)
                : undefined;

              const rawTitle = call.isGroup
                ? call.chatName || 'Family Group'
                : otherEntry?.name ||
                  (isOutgoing ? call.chatName : call.callerName) ||
                  'Family Call';
              const displayTitle =
                !call.isGroup && otherEntry?.id
                  ? personalChatService.resolveContactName(contactAliases, otherEntry.id, rawTitle)
                  : rawTitle;
              const avatarSrc = call.isGroup
                ? family?.photo || family?.avatar
                : otherEntry?.avatar || (!isOutgoing ? call.callerAvatar : undefined);
              const duration = formatCallDurationShort(call.startedAt, call.endedAt);

              return (
                <div
                  key={call.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {call.isGroup && !avatarSrc ? (
                      <div className="w-10 h-10 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                        <Users className="w-4.5 h-4.5" />
                      </div>
                    ) : (
                      <Avatar src={avatarSrc} name={displayTitle} size="md" />
                    )}

                    <div className="min-w-0">
                      <p
                        className={`text-[14px] font-bold truncate ${
                          isMissedOrDeclined
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {displayTitle}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5 truncate">
                        {isMissedOrDeclined ? (
                          <PhoneMissed className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                        ) : isOutgoing ? (
                          <ArrowUpRight className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        ) : (
                          <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        )}
                        <span className="truncate">
                          {formatCallListTime(call.createdAt)}
                          {duration ? ` · ${duration}` : ''}
                        </span>
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRedial(call, call.type)}
                    className="w-9 h-9 rounded-full text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                    title={call.type === 'video' ? 'Video call back' : 'Voice call back'}
                    aria-label={call.type === 'video' ? 'Video call back' : 'Voice call back'}
                  >
                    {call.type === 'video' ? (
                      <Video className="w-4.5 h-4.5" />
                    ) : (
                      <Phone className="w-4.5 h-4.5" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Quick Start Call Contacts */}
      <div className="pt-2">
        <p className="px-4 py-1.5 text-xs font-bold text-slate-500 dark:text-slate-400">
          Start a call
        </p>

        {quickTargets.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-slate-400">
            Add family members or contacts to start voice & video calls.
          </p>
        ) : (
          <div>
            {quickTargets.map((target) => (
              <div
                key={target.key}
                className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {target.isGroup && !target.avatar ? (
                    <div className="w-10 h-10 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                      <Users className="w-4.5 h-4.5" />
                    </div>
                  ) : (
                    <Avatar src={target.avatar} name={target.name} size="md" />
                  )}

                  <div className="min-w-0">
                    <p className="text-[14px] font-bold text-slate-900 dark:text-slate-100 truncate">
                      {target.name}
                    </p>
                    <p className="text-[11px] text-slate-400 truncate capitalize">
                      {target.subtitle}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      void onStartCall({
                        familyId: target.familyId,
                        chatId: target.chatId,
                        chatName: target.name,
                        isGroup: target.isGroup,
                        type: 'audio',
                        calleeIds: target.calleeIds,
                        participantDetails: target.participantDetails,
                      })
                    }
                    className="w-9 h-9 rounded-full text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 flex items-center justify-center cursor-pointer transition-colors"
                    title={`Voice call ${target.name}`}
                    aria-label={`Voice call ${target.name}`}
                  >
                    <Phone className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onStartCall({
                        familyId: target.familyId,
                        chatId: target.chatId,
                        chatName: target.name,
                        isGroup: target.isGroup,
                        type: 'video',
                        calleeIds: target.calleeIds,
                        participantDetails: target.participantDetails,
                      })
                    }
                    className="w-9 h-9 rounded-full text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 flex items-center justify-center cursor-pointer transition-colors"
                    title={`Video call ${target.name}`}
                    aria-label={`Video call ${target.name}`}
                  >
                    <Video className="w-4.5 h-4.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================
// 2. Clean WhatsApp Business-Style Tools Tab
// ============================================================
interface WhatsAppToolsTabViewProps {
  myUid: string;
  activeChatsCount?: number;
  statusCount?: number;
  onOpenFamilyAI: () => void;
  onOpenRingtoneModal: () => void;
  onOpenUpdates: () => void;
  onOpenUrgent: () => void;
  onOpenNewGroup: () => void;
}

export const WhatsAppToolsTabView: React.FC<WhatsAppToolsTabViewProps> = ({
  myUid,
  activeChatsCount = 0,
  statusCount = 0,
  onOpenFamilyAI,
  onOpenRingtoneModal,
  onOpenUpdates,
  onOpenUrgent,
  onOpenNewGroup,
}) => {
  const [pref, setPref] = useState(() => ringtoneService.getPreference(myUid));
  const [recentCallsCount, setRecentCallsCount] = useState(0);

  useEffect(() => {
    setPref(ringtoneService.getPreference(myUid));
    return ringtoneService.subscribe(() => {
      setPref(ringtoneService.getPreference(myUid));
    });
  }, [myUid]);

  useEffect(() => {
    if (!myUid) {
      setRecentCallsCount(0);
      return;
    }
    return callService.subscribeRecentCalls(myUid, (list) => {
      setRecentCallsCount(list.length);
    });
  }, [myUid]);

  const activeToneName =
    pref.mode === 'custom'
      ? pref.customFileName || 'Custom Media Tune'
      : DEFAULT_RINGTONE_PRESETS.find((p) => p.id === pref.presetId)?.name || 'Family Marimba';

  return (
    <div className="flex-1 overflow-y-auto touch-scroll bg-white dark:bg-slate-900 p-4 space-y-6">
      {/* Activity Overview (3 Clean Bordered Metric Tiles) */}
      <div className="space-y-2.5">
        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
          Activity overview
        </p>

        <div className="grid grid-cols-3 gap-2">
          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <p className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums leading-tight">
              {activeChatsCount}
            </p>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-1 truncate">
              Active chats
            </p>
          </div>

          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <p className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums leading-tight">
              {statusCount}
            </p>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-1 truncate">
              Statuses
            </p>
          </div>

          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <p className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums leading-tight">
              {recentCallsCount}
            </p>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-1 truncate">
              Recent calls
            </p>
          </div>
        </div>
      </div>

      {/* AI Tools List (Clean WhatsApp Business Rows) */}
      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
          AI tools
        </p>

        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
          <a
            href="https://gemini.google.com/app"
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-xl px-1.5 -mx-1.5 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-9 h-9 rounded-lg text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                <Sparkles className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              </div>
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-slate-900 dark:text-white truncate">
                  Google Gemini
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  Smart AI chat, writing & fast answers
                </p>
              </div>
            </div>
            <ExternalLink className="w-4 h-4 text-slate-400 shrink-0" />
          </a>

          <a
            href="https://notebooklm.google.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-xl px-1.5 -mx-1.5 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-9 h-9 rounded-lg text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                <BookOpen className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-slate-900 dark:text-white truncate">
                  NotebookLM
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  AI notes, PDFs & audio summaries
                </p>
              </div>
            </div>
            <ExternalLink className="w-4 h-4 text-slate-400 shrink-0" />
          </a>

          <a
            href="https://labs.google/fx/tools/flow"
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-xl px-1.5 -mx-1.5 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-9 h-9 rounded-lg text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                <Film className="w-5 h-5 text-violet-600 dark:text-violet-400" />
              </div>
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-slate-900 dark:text-white truncate">
                  Google Flow
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  AI filmmaking & visual creation
                </p>
              </div>
            </div>
            <ExternalLink className="w-4 h-4 text-slate-400 shrink-0" />
          </a>

          <button
            type="button"
            onClick={onOpenFamilyAI}
            className="w-full py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-xl px-1.5 -mx-1.5 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-9 h-9 rounded-lg text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                <Bot className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-slate-900 dark:text-white truncate">
                  Family AI
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  In-app family assistant & planner
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
        </div>
      </div>

      {/* Manage & Calling Section */}
      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
          Manage & calling
        </p>

        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
          <button
            type="button"
            onClick={onOpenRingtoneModal}
            className="w-full py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-xl px-1.5 -mx-1.5 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-9 h-9 rounded-lg text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                <Music className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-[14px] font-semibold text-slate-900 dark:text-white truncate">
                    Call ringtone & caller tune
                  </p>
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  Active: {activeToneName}
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>

          <button
            type="button"
            onClick={onOpenUpdates}
            className="w-full py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-xl px-1.5 -mx-1.5 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-9 h-9 rounded-lg text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                <Camera className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-slate-900 dark:text-white truncate">
                  Status updates
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  Share photos, voice, music or collages for 24h
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>

          <button
            type="button"
            onClick={onOpenUrgent}
            className="w-full py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-xl px-1.5 -mx-1.5 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-9 h-9 rounded-lg text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                <Phone className="w-5 h-5 text-rose-500" />
              </div>
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-slate-900 dark:text-white truncate">
                  Broadcast urgent alert
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  Send an immediate priority alert to family
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>

          <button
            type="button"
            onClick={onOpenNewGroup}
            className="w-full py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-xl px-1.5 -mx-1.5 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-9 h-9 rounded-lg text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                <Users className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-slate-900 dark:text-white truncate">
                  Create private group
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  Organise chats with selected family members
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
        </div>
      </div>
    </div>
  );
};
