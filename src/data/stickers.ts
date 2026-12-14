import { useState, useEffect, useCallback } from 'react';
import { StickerMeta } from '../types';

import stickerChaiLove from '../assets/images/sticker_chai_love_1795104864148.jpg';
import stickerBiryaniFeast from '../assets/images/sticker_biryani_feast_1795104863483.jpg';
import stickerLaughCry from '../assets/images/sticker_laugh_cry_1795104863829.jpg';
import stickerHeartBouquet from '../assets/images/sticker_heart_bouquet_1795104863966.jpg';
import stickerOnMyWay from '../assets/images/sticker_on_my_way_1795104864245.jpg';
import stickerSalamLantern from '../assets/images/sticker_salam_lantern_1795104864010.jpg';
import stickerMindBlown from '../assets/images/sticker_mind_blown_1795104863412.jpg';
import stickerSaluteOk from '../assets/images/sticker_salute_ok_1795104863569.jpg';

export interface StickerPreset {
  id: string;
  stickerId?: string;
  imageUrl?: string;
  emoji: string;
  caption: string;
  keywords: string;
  bgGradient: string;
  textColor?: string;
  animation: StickerMeta['animation'];
  pack: 'gif' | 'funny' | 'family' | 'custom';
}

export const REALISTIC_3D_STICKERS: StickerPreset[] = [
  {
    id: '3d_chai_love',
    stickerId: '3d_chai_love',
    imageUrl: stickerChaiLove,
    emoji: '☕',
    caption: 'Chai Time!',
    keywords: 'chai tea coffee love break 3d',
    bgGradient: 'from-amber-50 to-orange-100',
    textColor: 'text-slate-900',
    animation: 'float',
    pack: 'family',
  },
  {
    id: '3d_biryani_feast',
    stickerId: '3d_biryani_feast',
    imageUrl: stickerBiryaniFeast,
    emoji: '🍲',
    caption: 'Khaana Ready Hai!',
    keywords: 'biryani food dinner lunch khaana hungry 3d',
    bgGradient: 'from-orange-50 to-amber-100',
    textColor: 'text-slate-900',
    animation: 'wiggle',
    pack: 'family',
  },
  {
    id: '3d_laugh_cry',
    stickerId: '3d_laugh_cry',
    imageUrl: stickerLaughCry,
    emoji: '🤣',
    caption: 'Hahaha LOL!',
    keywords: 'laugh haha lol funny comedy 3d',
    bgGradient: 'from-yellow-50 to-amber-100',
    textColor: 'text-slate-900',
    animation: 'bounce',
    pack: 'funny',
  },
  {
    id: '3d_heart_bouquet',
    stickerId: '3d_heart_bouquet',
    imageUrl: stickerHeartBouquet,
    emoji: '🧸',
    caption: 'Bohat Sara Pyar',
    keywords: 'love bear heart rose pyar cute family 3d',
    bgGradient: 'from-rose-50 to-pink-100',
    textColor: 'text-slate-900',
    animation: 'pulse',
    pack: 'family',
  },
  {
    id: '3d_on_my_way',
    stickerId: '3d_on_my_way',
    imageUrl: stickerOnMyWay,
    emoji: '🚗',
    caption: 'Bas Pohanch Raha!',
    keywords: 'car omw coming driving way home 3d',
    bgGradient: 'from-emerald-50 to-teal-100',
    textColor: 'text-slate-900',
    animation: 'float',
    pack: 'family',
  },
  {
    id: '3d_salam_lantern',
    stickerId: '3d_salam_lantern',
    imageUrl: stickerSalamLantern,
    emoji: '🏮',
    caption: 'Assalamu Alaikum',
    keywords: 'salam dua mashallah mubarak night lantern 3d',
    bgGradient: 'from-indigo-50 to-amber-100',
    textColor: 'text-slate-900',
    animation: 'float',
    pack: 'family',
  },
  {
    id: '3d_mind_blown',
    stickerId: '3d_mind_blown',
    imageUrl: stickerMindBlown,
    emoji: '😎',
    caption: 'Full Swag!',
    keywords: 'cool swag boss wow sunglasses party 3d',
    bgGradient: 'from-sky-50 to-indigo-100',
    textColor: 'text-slate-900',
    animation: 'wiggle',
    pack: 'funny',
  },
  {
    id: '3d_salute_ok',
    stickerId: '3d_salute_ok',
    imageUrl: stickerSaluteOk,
    emoji: '👍',
    caption: 'Ji Bilkul Done!',
    keywords: 'ok done yes sir thumbs up shabash 3d',
    bgGradient: 'from-emerald-50 to-lime-100',
    textColor: 'text-slate-900',
    animation: 'bounce',
    pack: 'funny',
  },
];

export const GIF_REACTIONS: StickerPreset[] = [
  {
    id: 'gif_lol',
    stickerId: 'gif_lol',
    emoji: '🤣',
    caption: 'HAHAHA LOL!',
    keywords: 'laugh funny haha lol comedy meme',
    bgGradient: 'from-amber-400 via-orange-500 to-rose-500',
    animation: 'bounce',
    pack: 'gif',
  },
  {
    id: 'gif_love',
    stickerId: 'gif_love',
    emoji: '😍',
    caption: 'SO MUCH LOVE ❤️',
    keywords: 'love heart cute pyar',
    bgGradient: 'from-pink-500 via-rose-500 to-red-500',
    animation: 'pulse',
    pack: 'gif',
  },
  {
    id: 'gif_party',
    stickerId: 'gif_party',
    emoji: '🥳',
    caption: 'PARTY TIME!',
    keywords: 'party celebrate mubarak congrats',
    bgGradient: 'from-violet-500 via-purple-500 to-fuchsia-500',
    animation: 'bounce',
    pack: 'gif',
  },
  {
    id: 'gif_mindblown',
    stickerId: 'gif_mindblown',
    emoji: '🤯',
    caption: 'MIND BLOWN!',
    keywords: 'wow shocked crazy amazing',
    bgGradient: 'from-indigo-500 via-blue-600 to-cyan-500',
    animation: 'pulse',
    pack: 'gif',
  },
  {
    id: 'gif_clap',
    stickerId: 'gif_clap',
    emoji: '👏',
    caption: 'SHABASH!',
    keywords: 'clap bravo well done shabash',
    bgGradient: 'from-emerald-500 via-teal-500 to-cyan-600',
    animation: 'bounce',
    pack: 'gif',
  },
  {
    id: 'gif_fire',
    stickerId: 'gif_fire',
    emoji: '🔥',
    caption: 'NEXT LEVEL!',
    keywords: 'fire lit awesome zabardast',
    bgGradient: 'from-orange-500 via-red-500 to-amber-500',
    animation: 'pulse',
    pack: 'gif',
  },
  {
    id: 'gif_sleep',
    stickerId: 'gif_sleep',
    emoji: '😴',
    caption: 'NEED SLEEP...',
    keywords: 'sleep tired goodnight neend',
    bgGradient: 'from-slate-700 via-indigo-900 to-slate-900',
    animation: 'float',
    pack: 'gif',
  },
  {
    id: 'gif_cool',
    stickerId: 'gif_cool',
    emoji: '😎',
    caption: 'BOSS MODE ON',
    keywords: 'cool boss swag chill',
    bgGradient: 'from-cyan-500 via-sky-600 to-indigo-600',
    animation: 'wiggle',
    pack: 'gif',
  },
];

export const FUNNY_AND_FAMILY_STICKERS: StickerPreset[] = [
  {
    id: 'stk_kyascene',
    stickerId: 'stk_kyascene',
    emoji: '😜',
    caption: 'Kya Scene Hai?',
    keywords: 'kya scene funny joke meme',
    bgGradient: 'from-fuchsia-500 to-purple-600',
    animation: 'wiggle',
    pack: 'funny',
  },
  {
    id: 'stk_mashallah',
    stickerId: 'stk_mashallah',
    emoji: '✨',
    caption: 'MashaAllah!',
    keywords: 'mashallah blessing cute nice',
    bgGradient: 'from-teal-500 to-emerald-600',
    animation: 'pulse',
    pack: 'family',
  },
  {
    id: 'stk_jazakallah',
    stickerId: 'stk_jazakallah',
    emoji: '🤲',
    caption: 'JazakAllah!',
    keywords: 'thanks thank you dua jazakallah',
    bgGradient: 'from-indigo-500 to-blue-600',
    animation: 'float',
    pack: 'family',
  },
  {
    id: 'stk_treat',
    stickerId: 'stk_treat',
    emoji: '🍕',
    caption: 'Treat Do Yaar!',
    keywords: 'pizza treat party hungry funny',
    bgGradient: 'from-rose-500 to-orange-500',
    animation: 'bounce',
    pack: 'funny',
  },
  {
    id: 'stk_please',
    stickerId: 'stk_please',
    emoji: '🥺',
    caption: 'Please Maan Jao!',
    keywords: 'please sorry cute puppy',
    bgGradient: 'from-sky-500 to-indigo-500',
    animation: 'pulse',
    pack: 'funny',
  },
  {
    id: 'stk_subah',
    stickerId: 'stk_subah',
    emoji: '☀️',
    caption: 'Subah Bakhair!',
    keywords: 'good morning salam subah',
    bgGradient: 'from-amber-400 to-yellow-500',
    textColor: 'text-slate-900',
    animation: 'float',
    pack: 'family',
  },
  {
    id: 'stk_night',
    stickerId: 'stk_night',
    emoji: '🌙',
    caption: 'Shab Bakhair!',
    keywords: 'good night moon sleep',
    bgGradient: 'from-indigo-800 to-slate-900',
    animation: 'float',
    pack: 'family',
  },
  {
    id: 'stk_drama',
    stickerId: 'stk_drama',
    emoji: '🍿',
    caption: 'Full Drama Mode!',
    keywords: 'popcorn drama gossip funny',
    bgGradient: 'from-purple-600 to-pink-600',
    animation: 'bounce',
    pack: 'funny',
  },
];

export const ALL_STICKER_PRESETS: StickerPreset[] = [
  ...REALISTIC_3D_STICKERS,
  ...FUNNY_AND_FAMILY_STICKERS,
  ...GIF_REACTIONS,
];

const STICKER_BY_ID: Record<string, StickerPreset> = Object.fromEntries(
  ALL_STICKER_PRESETS.map((s) => [s.stickerId || s.id, s])
);

export function resolveStickerAsset(meta?: StickerMeta): {
  imageUrl?: string;
  stickerId?: string;
  emoji: string;
  caption?: string;
  bgGradient?: string;
  textColor?: string;
  animation?: StickerMeta['animation'];
} {
  if (!meta) {
    return { emoji: '🎉' };
  }
  const preset = meta.stickerId ? STICKER_BY_ID[meta.stickerId] : undefined;
  return {
    stickerId: meta.stickerId || preset?.stickerId,
    imageUrl: preset?.imageUrl || meta.imageUrl,
    emoji: meta.emoji || preset?.emoji || '🎉',
    caption: meta.caption ?? preset?.caption,
    bgGradient: meta.bgGradient || preset?.bgGradient,
    textColor: meta.textColor || preset?.textColor,
    animation: meta.animation || preset?.animation || 'none',
  };
}

export interface FavouriteStickerEntry {
  id: string;
  stickerMeta: StickerMeta;
  savedAt: string;
}

const FAV_CHANGE_EVENT = 'familyhub-fav-stickers-changed';

function favStorageKey(userId?: string): string {
  return `familyhub_fav_stickers_${userId || 'guest'}`;
}

export function getStickerKey(meta?: StickerMeta): string {
  if (!meta) return '';
  if (meta.stickerId) return `id:${meta.stickerId}`;
  return `custom:${meta.emoji || ''}::${(meta.caption || '').trim()}::${meta.bgGradient || ''}`;
}

export function getFavouriteStickers(userId?: string): FavouriteStickerEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(favStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function isStickerFavourited(userId: string | undefined, meta?: StickerMeta): boolean {
  const key = getStickerKey(meta);
  if (!key) return false;
  return getFavouriteStickers(userId).some((item) => item.id === key);
}

export function toggleFavouriteSticker(
  userId: string | undefined,
  meta: StickerMeta
): { saved: boolean; items: FavouriteStickerEntry[] } {
  const key = getStickerKey(meta);
  if (!key) return { saved: false, items: [] };

  const current = getFavouriteStickers(userId);
  const exists = current.some((item) => item.id === key);

  const sanitizedMeta: StickerMeta = {
    ...(meta.stickerId ? { stickerId: meta.stickerId } : {}),
    ...(meta.imageUrl ? { imageUrl: meta.imageUrl } : {}),
    emoji: meta.emoji || '🎉',
    ...(meta.caption ? { caption: meta.caption } : {}),
    ...(meta.bgGradient ? { bgGradient: meta.bgGradient } : {}),
    ...(meta.textColor ? { textColor: meta.textColor } : {}),
    ...(meta.animation ? { animation: meta.animation } : {}),
    ...(meta.pack ? { pack: meta.pack } : {}),
  };

  const next = exists
    ? current.filter((item) => item.id !== key)
    : [{ id: key, stickerMeta: sanitizedMeta, savedAt: new Date().toISOString() }, ...current].slice(0, 40);

  try {
    localStorage.setItem(favStorageKey(userId), JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(FAV_CHANGE_EVENT, { detail: { userId } }));
  } catch {}

  return { saved: !exists, items: next };
}

export function useFavouriteStickers(userId?: string) {
  const [favourites, setFavourites] = useState<FavouriteStickerEntry[]>(() =>
    getFavouriteStickers(userId)
  );

  useEffect(() => {
    setFavourites(getFavouriteStickers(userId));
    const handleSync = () => setFavourites(getFavouriteStickers(userId));
    window.addEventListener(FAV_CHANGE_EVENT, handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener(FAV_CHANGE_EVENT, handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, [userId]);

  const isFavourited = useCallback(
    (meta?: StickerMeta) => {
      const key = getStickerKey(meta);
      if (!key) return false;
      return favourites.some((item) => item.id === key);
    },
    [favourites]
  );

  const toggleFavourite = useCallback(
    (meta: StickerMeta) => toggleFavouriteSticker(userId, meta),
    [userId]
  );

  return { favourites, isFavourited, toggleFavourite };
}
