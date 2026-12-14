import React, { useState, useMemo, useRef } from 'react';
import {
  Search,
  Smile,
  Sticker,
  Delete,
  Clock,
  Heart,
  Coffee,
  Sparkles,
  Car,
  Lightbulb,
  Flag,
  Plus,
  Send,
} from 'lucide-react';
import { Attachment, StickerMeta } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  REALISTIC_3D_STICKERS,
  GIF_REACTIONS,
  FUNNY_AND_FAMILY_STICKERS,
  StickerPreset,
  resolveStickerAsset,
  useFavouriteStickers,
} from '../../data/stickers';

interface EmojiCategory {
  id: string;
  label: string;
  emojis: string[];
}

const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'smileys',
    label: 'Smileys & People',
    emojis: [
      '😀', '😃', '😄', '😁', '😆', '🥹', '😅', '😂',
      '🤣', '🥲', '😊', '😇', '🙂', '🙃', '😉', '😌',
      '😍', '🥰', '😘', '😋', '😜', '🤪', '😎', '🤩',
      '🥳', '😏', '😒', '😔', '😢', '😭', '😤', '🤯',
      '🥺', '🤔', '🫡', '🤗', '🤭', '😴', '🤒', '🙏',
    ],
  },
  {
    id: 'hearts',
    label: 'Love & Family',
    emojis: [
      '💗', '❤️', '🧡', '💛', '💚', '💙', '💜', '🤍',
      '💖', '💘', '💝', '💞', '💕', '🫶', '🤝', '👍',
      '👏', '🙌', '🤲', '👪', '👨‍👩‍👧‍👦', '👶', '🏡', '💐',
    ],
  },
  {
    id: 'food',
    label: 'Food & Chai',
    emojis: [
      '☕', '🍵', '🍲', '🍛', '🍕', '🍔', '🍟', '🌮',
      '🍰', '🧁', '🍩', '🍪', '🍫', '🍿', '🍉', '🥭',
    ],
  },
  {
    id: 'celebrate',
    label: 'Fun & Celebrations',
    emojis: [
      '🎉', '🎊', '🎈', '🎁', '🎂', '✨', '🌟', '🔥',
      '💫', '🏆', '🥇', '🎯', '🎶', '📸', '🎥', '⚽',
    ],
  },
  {
    id: 'travel',
    label: 'Travel & Places',
    emojis: [
      '🚗', '🚕', '🚌', '✈️', '🚀', '🛵', '🏥', '🏫',
      '🕌', '🛒', '🛍️', '🏖️', '⛰️', '☀️', '🌙', '🌧️',
    ],
  },
  {
    id: 'symbols',
    label: 'Ideas & Symbols',
    emojis: [
      '💡', '✅', '❌', '⚠️', '📌', '📍', '🔔', '💬',
      '📞', '📝', '💰', '💳', '🔒', '🆘', '🏁', '💯',
    ],
  },
];

const CUSTOM_GRADIENTS = [
  { id: 'g1', cls: 'from-emerald-500 to-teal-600' },
  { id: 'g2', cls: 'from-indigo-500 to-purple-600' },
  { id: 'g3', cls: 'from-rose-500 to-orange-500' },
  { id: 'g4', cls: 'from-amber-400 to-orange-600' },
  { id: 'g5', cls: 'from-cyan-500 to-blue-600' },
];

const RECENT_EMOJIS_KEY = 'familyhub_recent_emojis_v1';

const readRecentEmojis = (): string[] => {
  try {
    const raw = localStorage.getItem(RECENT_EMOJIS_KEY);
    if (!raw) return ['💗', '🥰', '😂', '😎', '🙏', '👍', '🔥', '☕'];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0
      ? parsed
      : ['💗', '🥰', '😂', '😎', '🙏', '👍', '🔥', '☕'];
  } catch {
    return ['💗', '🥰', '😂', '😎'];
  }
};

function presetToStickerMeta(preset: StickerPreset): StickerMeta {
  return {
    ...(preset.stickerId ? { stickerId: preset.stickerId } : {}),
    ...(preset.imageUrl ? { imageUrl: preset.imageUrl } : {}),
    emoji: preset.emoji,
    caption: preset.caption,
    bgGradient: preset.bgGradient,
    textColor: preset.textColor,
    animation: preset.animation,
    pack: preset.pack,
  };
}

interface StickerEmojiTrayProps {
  onInsertEmoji: (emoji: string) => void;
  onBackspace: () => void;
  onSendSticker: (stickerAttachment: Attachment) => Promise<void> | void;
}

export const StickerEmojiTray: React.FC<StickerEmojiTrayProps> = ({
  onInsertEmoji,
  onBackspace,
  onSendSticker,
}) => {
  const { user } = useAuth();
  const { showSuccess } = useToast();
  const { favourites, isFavourited, toggleFavourite } = useFavouriteStickers(user?.id);

  const [activeTab, setActiveTab] = useState<'emoji' | 'gif' | 'stickers'>('stickers');
  const [search, setSearch] = useState('');
  const [recentEmojis, setRecentEmojis] = useState<string[]>(() => readRecentEmojis());

  // Custom Sticker Creator inside Stickers tab
  const [showCustomCreator, setShowCustomCreator] = useState(false);
  const [customEmoji, setCustomEmoji] = useState('😂');
  const [customCaption, setCustomCaption] = useState('');
  const [customGradIdx, setCustomGradIdx] = useState(0);

  const scrollRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const handlePickEmoji = (emoji: string) => {
    onInsertEmoji(emoji);
    const updated = [emoji, ...recentEmojis.filter((e) => e !== emoji)].slice(0, 12);
    setRecentEmojis(updated);
    try {
      localStorage.setItem(RECENT_EMOJIS_KEY, JSON.stringify(updated));
    } catch {}
  };

  const handleSendStickerMeta = (meta: StickerMeta) => {
    const resolved = resolveStickerAsset(meta);
    const att: Attachment = {
      id: `stk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      fileName: `${resolved.caption || resolved.emoji}.sticker`,
      fileType: 'sticker',
      fileSize: 0,
      url: resolved.imageUrl || '',
      stickerMeta: {
        ...meta,
        emoji: resolved.emoji,
        ...(resolved.stickerId ? { stickerId: resolved.stickerId } : {}),
        ...(resolved.imageUrl ? { imageUrl: resolved.imageUrl } : {}),
      },
    };
    onSendSticker(att);
  };

  const handleTapStickerPreset = (preset: StickerPreset) => {
    handleSendStickerMeta(presetToStickerMeta(preset));
  };

  const handleToggleFavPreset = (e: React.MouseEvent, meta: StickerMeta) => {
    e.stopPropagation();
    e.preventDefault();
    const res = toggleFavourite(meta);
    showSuccess(res.saved ? 'Saved to Favourites ❤️' : 'Removed from Favourites');
  };

  const handleSendCustomSticker = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customCaption.trim() && !customEmoji) return;
    handleSendStickerMeta({
      emoji: customEmoji || '🎉',
      caption: customCaption.trim(),
      bgGradient: CUSTOM_GRADIENTS[customGradIdx]?.cls || CUSTOM_GRADIENTS[0].cls,
      animation: 'bounce',
      pack: 'custom',
    });
    setCustomCaption('');
    setShowCustomCreator(false);
  };

  const filteredGifs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return GIF_REACTIONS;
    return GIF_REACTIONS.filter(
      (g) => g.caption.toLowerCase().includes(q) || g.keywords.toLowerCase().includes(q)
    );
  }, [search]);

  const filtered3DStickers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return REALISTIC_3D_STICKERS;
    return REALISTIC_3D_STICKERS.filter(
      (s) => s.caption.toLowerCase().includes(q) || s.keywords.toLowerCase().includes(q)
    );
  }, [search]);

  const filteredTactileStickers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return FUNNY_AND_FAMILY_STICKERS;
    return FUNNY_AND_FAMILY_STICKERS.filter(
      (s) => s.caption.toLowerCase().includes(q) || s.keywords.toLowerCase().includes(q)
    );
  }, [search]);

  const filteredFavourites = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return favourites;
    return favourites.filter(
      (f) =>
        (f.stickerMeta.caption || '').toLowerCase().includes(q) ||
        (f.stickerMeta.emoji || '').includes(q)
    );
  }, [favourites, search]);

  const scrollToCategory = (catId: string) => {
    setActiveTab('emoji');
    setTimeout(() => {
      const target = sectionRefs.current[catId];
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 30);
  };

  return (
    <div className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 rounded-t-3xl shadow-2xl pt-2 pb-1.5 px-3 select-none animate-in slide-in-from-bottom-3 duration-150">
      {/* Top Drag Handle */}
      <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mb-2.5" />

      {/* Search + Segmented Emoji / GIF / Stickers Switcher + Backspace */}
      <div className="flex items-center gap-2 mb-2.5">
        <div className="relative flex items-center">
          <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mr-1.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search"
            className="w-20 sm:w-28 text-xs bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-full px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          />
        </div>

        {/* 3-Tab Pill Switcher */}
        <div className="flex-1 max-w-[230px] mx-auto flex items-center rounded-full border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 p-0.5">
          <button
            type="button"
            onClick={() => setActiveTab('emoji')}
            className={`flex-1 py-1.5 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              activeTab === 'emoji'
                ? 'bg-white dark:bg-slate-700 text-emerald-600 dark:text-emerald-400 shadow-2xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
            }`}
            title="Emojis"
            aria-label="Emojis"
          >
            <Smile className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('gif')}
            className={`flex-1 py-1.5 rounded-full text-[11px] font-black tracking-wide flex items-center justify-center transition-colors cursor-pointer ${
              activeTab === 'gif'
                ? 'bg-white dark:bg-slate-700 text-emerald-600 dark:text-emerald-400 shadow-2xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
            }`}
            title="Animated GIF Reactions"
            aria-label="GIF Reactions"
          >
            GIF
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('stickers')}
            className={`flex-1 py-1.5 rounded-full flex items-center justify-center gap-1 transition-colors cursor-pointer ${
              activeTab === 'stickers'
                ? 'bg-white dark:bg-slate-700 text-emerald-600 dark:text-emerald-400 shadow-2xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
            }`}
            title="3D Stickers & Favourites"
            aria-label="Stickers"
          >
            <Sticker className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={onBackspace}
          className="p-2 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          title="Backspace"
          aria-label="Backspace"
        >
          <Delete className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div
        ref={scrollRef}
        className="h-60 sm:h-72 overflow-y-auto pr-1 space-y-3.5 touch-scroll"
      >
        {activeTab === 'emoji' && (
          <>
            {!search.trim() && (
              <div
                ref={(el) => {
                  sectionRefs.current['recents'] = el;
                }}
              >
                <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5 px-1">
                  Recents
                </p>
                <div className="grid grid-cols-8 gap-1">
                  {recentEmojis.map((emoji) => (
                    <button
                      key={`rec-${emoji}`}
                      type="button"
                      onClick={() => handlePickEmoji(emoji)}
                      className="h-9 flex items-center justify-center text-2xl rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-125 transition-transform cursor-pointer"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {EMOJI_CATEGORIES.map((cat) => {
              if (search.trim() && !cat.label.toLowerCase().includes(search.trim().toLowerCase())) {
                return null;
              }
              return (
                <div
                  key={cat.id}
                  ref={(el) => {
                    sectionRefs.current[cat.id] = el;
                  }}
                >
                  <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5 px-1">
                    {cat.label}
                  </p>
                  <div className="grid grid-cols-8 gap-1">
                    {cat.emojis.map((emoji) => (
                      <button
                        key={`${cat.id}-${emoji}`}
                        type="button"
                        onClick={() => handlePickEmoji(emoji)}
                        className="h-9 flex items-center justify-center text-2xl rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-125 transition-transform cursor-pointer"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </>
        )}

        {activeTab === 'gif' && (
          <div className="space-y-2">
            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 px-1">
              Animated GIF Reactions · Tap to send, ❤️ to save
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {filteredGifs.map((g) => {
                const meta = presetToStickerMeta(g);
                const fav = isFavourited(meta);
                return (
                  <div key={g.id} className="relative group/tile">
                    <button
                      type="button"
                      onClick={() => handleTapStickerPreset(g)}
                      className={`w-full rounded-2xl p-3 bg-gradient-to-br ${g.bgGradient} text-white flex flex-col items-center justify-center text-center shadow-[0_8px_18px_-6px_rgba(15,23,42,0.28),inset_0_1px_0_rgba(255,255,255,0.35)] hover:scale-102 active:scale-95 transition-transform cursor-pointer`}
                    >
                      <span
                        className={`text-3xl mb-1 drop-shadow-sm ${
                          g.animation === 'bounce'
                            ? 'animate-bounce'
                            : g.animation === 'pulse'
                            ? 'animate-pulse'
                            : ''
                        }`}
                      >
                        {g.emoji}
                      </span>
                      <span className="text-[11px] font-black leading-tight">{g.caption}</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleToggleFavPreset(e, meta)}
                      aria-label={fav ? 'Remove from favourites' : 'Save to favourites'}
                      title={fav ? 'Saved in Favourites' : 'Save to Favourites'}
                      className={`absolute top-1.5 right-1.5 w-7 h-7 rounded-full flex items-center justify-center shadow-sm transition-all cursor-pointer ${
                        fav
                          ? 'bg-rose-500 text-white'
                          : 'bg-black/25 text-white/90 hover:bg-rose-500'
                      }`}
                    >
                      <Heart className={`w-3.5 h-3.5 ${fav ? 'fill-current' : ''}`} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'stickers' && (
          <div className="space-y-3.5">
            {/* Header + Custom Maker Toggle */}
            <div className="flex items-center justify-between px-1">
              <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                3D Stickers · Tap to send, ❤️ to save
              </p>
              <button
                type="button"
                onClick={() => setShowCustomCreator((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold hover:bg-emerald-100 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>{showCustomCreator ? 'Close Maker' : 'Create Sticker'}</span>
              </button>
            </div>

            {/* Built-In Custom Sticker Maker */}
            {showCustomCreator && (
              <form
                onSubmit={handleSendCustomSticker}
                className="p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 space-y-2"
              >
                <div className="flex items-center gap-2">
                  <select
                    value={customEmoji}
                    onChange={(e) => setCustomEmoji(e.target.value)}
                    className="h-9 px-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-lg cursor-pointer"
                    aria-label="Sticker emoji"
                  >
                    {['😂', '❤️', '🥳', '🔥', '☕', '🍲', '🚗', '😎', '🙏', '✨', '🍕', '🥺'].map(
                      (em) => (
                        <option key={em} value={em}>
                          {em}
                        </option>
                      )
                    )}
                  </select>
                  <input
                    type="text"
                    value={customCaption}
                    onChange={(e) => setCustomCaption(e.target.value)}
                    placeholder="Type sticker text (e.g. Chai Lao!)"
                    maxLength={28}
                    className="flex-1 h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="submit"
                    className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold text-slate-400 mr-1">Color:</span>
                  {CUSTOM_GRADIENTS.map((g, idx) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setCustomGradIdx(idx)}
                      className={`w-5 h-5 rounded-full bg-gradient-to-br ${g.cls} cursor-pointer ${
                        customGradIdx === idx ? 'ring-2 ring-slate-900 dark:ring-white scale-110' : ''
                      }`}
                      aria-label={`Color ${idx + 1}`}
                    />
                  ))}
                </div>
              </form>
            )}

            {/* 1. 1-Click Favourites Section */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-extrabold text-rose-600 dark:text-rose-400 flex items-center gap-1">
                  <Heart className="w-3.5 h-3.5 fill-current" />
                  Favourites ({filteredFavourites.length})
                </span>
              </div>

              {filteredFavourites.length === 0 ? (
                <div className="px-3 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-dashed border-slate-200 dark:border-slate-700 text-[11px] text-slate-500 dark:text-slate-400">
                  Tap the ❤️ icon on any sticker here or in a chat message to save it to your Favourites in 1 click.
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {filteredFavourites.map((favItem) => {
                    const resolved = resolveStickerAsset(favItem.stickerMeta);
                    return (
                      <div key={favItem.id} className="relative">
                        <button
                          type="button"
                          onClick={() => handleSendStickerMeta(favItem.stickerMeta)}
                          className="w-full rounded-2xl p-1.5 bg-white dark:bg-slate-800 border border-rose-200/80 dark:border-rose-900/50 shadow-sm hover:shadow-md active:scale-95 transition-all flex flex-col items-center text-center cursor-pointer"
                        >
                          {resolved.imageUrl ? (
                            <div className="w-full aspect-square rounded-xl overflow-hidden bg-slate-50 dark:bg-slate-900 mb-1">
                              <img
                                src={resolved.imageUrl}
                                alt={resolved.caption || 'Favourite sticker'}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            </div>
                          ) : (
                            <div
                              className={`w-full py-2.5 rounded-xl bg-gradient-to-br ${
                                resolved.bgGradient || 'from-amber-400 to-rose-500'
                              } flex items-center justify-center mb-1`}
                            >
                              <span className="text-2xl drop-shadow-sm">{resolved.emoji}</span>
                            </div>
                          )}
                          <span className="text-[10px] font-bold text-slate-800 dark:text-slate-100 truncate w-full px-1">
                            {resolved.caption || resolved.emoji}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => handleToggleFavPreset(e, favItem.stickerMeta)}
                          aria-label="Remove from favourites"
                          title="Remove from Favourites"
                          className="absolute top-1 right-1 w-6 h-6 rounded-full bg-rose-500 text-white shadow flex items-center justify-center cursor-pointer hover:bg-rose-600"
                        >
                          <Heart className="w-3 h-3 fill-current" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 2. Realistic 3D Die-Cut Stickers Grid */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300 px-1">
                3D Realistic Stickers
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {filtered3DStickers.map((stk) => {
                  const meta = presetToStickerMeta(stk);
                  const fav = isFavourited(meta);
                  return (
                    <div key={stk.id} className="relative group/tile">
                      <button
                        type="button"
                        onClick={() => handleTapStickerPreset(stk)}
                        className="w-full rounded-2xl p-1.5 bg-white dark:bg-slate-800/95 border border-slate-200/90 dark:border-slate-700 shadow-[0_8px_20px_-8px_rgba(15,23,42,0.2)] hover:shadow-md hover:-translate-y-0.5 active:scale-95 transition-all flex flex-col items-center text-center cursor-pointer"
                      >
                        <div className="w-full aspect-square rounded-xl overflow-hidden bg-slate-50 dark:bg-slate-900 mb-1.5">
                          <img
                            src={stk.imageUrl}
                            alt={stk.caption}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                            loading="lazy"
                          />
                        </div>
                        <span className="text-[11px] font-extrabold text-slate-800 dark:text-slate-100 leading-tight px-1 pb-0.5 truncate w-full">
                          {stk.caption}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => handleToggleFavPreset(e, meta)}
                        aria-label={fav ? 'Remove from favourites' : 'Save to favourites'}
                        title={fav ? 'Saved in Favourites' : 'Save to Favourites (1 click)'}
                        className={`absolute top-2 right-2 w-7 h-7 rounded-full flex items-center justify-center shadow-sm border transition-all cursor-pointer ${
                          fav
                            ? 'bg-rose-500 text-white border-white dark:border-slate-900'
                            : 'bg-white/90 dark:bg-slate-900/90 text-slate-400 hover:text-rose-500 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <Heart className={`w-3.5 h-3.5 ${fav ? 'fill-current' : ''}`} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3. Classic Tactile Family & Funny 3D Cards */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300 px-1">
                Funny & Family 3D Cards
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {filteredTactileStickers.map((stk) => {
                  const meta = presetToStickerMeta(stk);
                  const fav = isFavourited(meta);
                  return (
                    <div key={stk.id} className="relative group/tile">
                      <button
                        type="button"
                        onClick={() => handleTapStickerPreset(stk)}
                        className={`w-full rounded-2xl p-2.5 bg-gradient-to-br ${stk.bgGradient} ${
                          stk.textColor || 'text-white'
                        } flex flex-col items-center justify-center text-center shadow-[0_8px_18px_-6px_rgba(15,23,42,0.28),inset_0_1px_0_rgba(255,255,255,0.4)] hover:scale-102 active:scale-95 transition-transform cursor-pointer`}
                      >
                        <span className="text-3xl mb-1 drop-shadow-[0_4px_4px_rgba(0,0,0,0.25)]">
                          {stk.emoji}
                        </span>
                        <span className="text-[11px] font-black leading-tight">{stk.caption}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleToggleFavPreset(e, meta)}
                        aria-label={fav ? 'Remove from favourites' : 'Save to favourites'}
                        title={fav ? 'Saved in Favourites' : 'Save to Favourites (1 click)'}
                        className={`absolute top-1.5 right-1.5 w-7 h-7 rounded-full flex items-center justify-center shadow-sm transition-all cursor-pointer ${
                          fav
                            ? 'bg-rose-500 text-white'
                            : 'bg-black/25 text-white/90 hover:bg-rose-500'
                        }`}
                      >
                        <Heart className={`w-3.5 h-3.5 ${fav ? 'fill-current' : ''}`} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Category Strip */}
      <div className="flex items-center justify-around pt-1.5 mt-1 border-t border-slate-100 dark:border-slate-800 text-slate-400">
        <button
          type="button"
          onClick={() => scrollToCategory('recents')}
          className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          title="Recents"
        >
          <Clock className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => scrollToCategory('smileys')}
          className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          title="Smileys"
        >
          <Smile className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => scrollToCategory('hearts')}
          className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          title="Love & Family"
        >
          <Heart className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => scrollToCategory('food')}
          className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          title="Food & Chai"
        >
          <Coffee className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => scrollToCategory('celebrate')}
          className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          title="Celebrations"
        >
          <Sparkles className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => scrollToCategory('travel')}
          className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          title="Travel"
        >
          <Car className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => scrollToCategory('symbols')}
          className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          title="Symbols"
        >
          <Lightbulb className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('stickers')}
          className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-emerald-600 cursor-pointer"
          title="3D Stickers & Favourites"
        >
          <Flag className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
