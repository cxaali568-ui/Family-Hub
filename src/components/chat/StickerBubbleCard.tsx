import React, { useState } from 'react';
import { Heart } from 'lucide-react';
import { Attachment } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { resolveStickerAsset, useFavouriteStickers } from '../../data/stickers';

interface StickerBubbleCardProps {
  attachment: Attachment;
}

export const StickerBubbleCard: React.FC<StickerBubbleCardProps> = ({ attachment }) => {
  const { user } = useAuth();
  const { showSuccess } = useToast();
  const { isFavourited, toggleFavourite } = useFavouriteStickers(user?.id);
  const [imgFailed, setImgFailed] = useState(false);

  const meta = attachment.stickerMeta;
  const resolved = resolveStickerAsset(meta);
  const emoji = resolved.emoji || '🎉';
  const caption = resolved.caption || '';
  const bgGradient = resolved.bgGradient || 'from-amber-400 via-orange-500 to-rose-500';
  const textColor = resolved.textColor || 'text-white';
  const animation = resolved.animation || 'none';
  const favourited = isFavourited(meta);

  const handleToggleFav = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (!meta) return;
    const res = toggleFavourite(meta);
    showSuccess(res.saved ? 'Saved to Favourites ❤️' : 'Removed from Favourites');
  };

  const animClass =
    animation === 'bounce'
      ? 'animate-bounce'
      : animation === 'pulse'
      ? 'animate-pulse'
      : animation === 'wiggle'
      ? 'hover:rotate-6 active:scale-95 transition-transform'
      : animation === 'float'
      ? 'transition-transform duration-300 hover:-translate-y-1'
      : '';

  // 1. Realistic 3D Die-Cut Sticker Card (with image asset)
  if (resolved.imageUrl && !imgFailed) {
    return (
      <div className="relative group/stk inline-flex flex-col items-center select-none">
        <div className="relative w-36 sm:w-40 rounded-3xl bg-white dark:bg-slate-900 p-1.5 shadow-[0_14px_30px_-8px_rgba(15,23,42,0.28)] ring-1 ring-slate-200/90 dark:ring-slate-700/80 transition-transform duration-200 hover:-translate-y-0.5">
          <div className="relative overflow-hidden rounded-[20px] bg-slate-50 dark:bg-slate-800 aspect-square">
            <img
              src={resolved.imageUrl}
              alt={caption || '3D Family Sticker'}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
              loading="lazy"
            />
          </div>
          {caption && (
            <div className="pt-1.5 pb-0.5 px-2 text-center">
              <span className="block text-[11px] sm:text-xs font-extrabold tracking-tight text-slate-800 dark:text-slate-100 truncate">
                {caption}
              </span>
            </div>
          )}

          {/* 1-Click Heart Favourite Button */}
          <button
            type="button"
            onClick={handleToggleFav}
            title={favourited ? 'Remove from Favourites' : 'Save to Favourites (1 click)'}
            aria-label={favourited ? 'Remove sticker from favourites' : 'Save sticker to favourites'}
            className={`absolute -top-2 -right-2 w-8 h-8 rounded-full flex items-center justify-center shadow-md border transition-all duration-150 active:scale-90 cursor-pointer z-10 ${
              favourited
                ? 'bg-rose-500 text-white border-white dark:border-slate-900 opacity-100 scale-100'
                : 'bg-white/95 dark:bg-slate-800/95 text-slate-400 hover:text-rose-500 border-slate-200 dark:border-slate-700 opacity-90 sm:opacity-0 sm:group-hover/stk:opacity-100'
            }`}
          >
            <Heart className={`w-4 h-4 ${favourited ? 'fill-current' : ''}`} />
          </button>
        </div>
      </div>
    );
  }

  // 2. Pure big emoji sticker without text box
  if (bgGradient === 'transparent') {
    return (
      <div className="relative group/stk inline-flex flex-col items-center justify-center py-1 px-2 select-none">
        <span className={`text-6xl sm:text-7xl leading-none drop-shadow-md ${animClass}`}>
          {emoji}
        </span>
        {caption && (
          <span className="mt-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
            {caption}
          </span>
        )}
        {meta && (
          <button
            type="button"
            onClick={handleToggleFav}
            title={favourited ? 'Remove from Favourites' : 'Save to Favourites (1 click)'}
            aria-label={favourited ? 'Remove sticker from favourites' : 'Save sticker to favourites'}
            className={`absolute -top-1 -right-1 w-7 h-7 rounded-full flex items-center justify-center shadow-sm border transition-all duration-150 cursor-pointer ${
              favourited
                ? 'bg-rose-500 text-white border-white opacity-100'
                : 'bg-white/95 dark:bg-slate-800/95 text-slate-400 hover:text-rose-500 border-slate-200 dark:border-slate-700 opacity-85 sm:opacity-0 sm:group-hover/stk:opacity-100'
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${favourited ? 'fill-current' : ''}`} />
          </button>
        )}
      </div>
    );
  }

  // 3. Tactile 3D Embossed Sticker Card (for custom & classic stickers)
  return (
    <div className="relative group/stk inline-flex">
      <div
        className={`inline-flex flex-col items-center justify-center rounded-3xl px-5 py-3.5 bg-gradient-to-br ${bgGradient} ${textColor} shadow-[0_14px_26px_-8px_rgba(15,23,42,0.3),inset_0_2px_0_rgba(255,255,255,0.45)] border-2 border-white/80 dark:border-slate-800/70 select-none min-w-[140px] max-w-[220px] text-center transition-transform duration-200 hover:-translate-y-0.5`}
      >
        <span
          className={`text-5xl leading-none mb-1.5 drop-shadow-[0_6px_8px_rgba(0,0,0,0.28)] ${animClass}`}
        >
          {emoji}
        </span>
        {caption && (
          <span className="text-xs sm:text-[13px] font-black tracking-tight leading-snug drop-shadow-xs">
            {caption}
          </span>
        )}
      </div>

      {meta && (
        <button
          type="button"
          onClick={handleToggleFav}
          title={favourited ? 'Remove from Favourites' : 'Save to Favourites (1 click)'}
          aria-label={favourited ? 'Remove sticker from favourites' : 'Save sticker to favourites'}
          className={`absolute -top-2 -right-2 w-8 h-8 rounded-full flex items-center justify-center shadow-md border transition-all duration-150 active:scale-90 cursor-pointer z-10 ${
            favourited
              ? 'bg-rose-500 text-white border-white dark:border-slate-900 opacity-100 scale-100'
              : 'bg-white/95 dark:bg-slate-800/95 text-slate-400 hover:text-rose-500 border-slate-200 dark:border-slate-700 opacity-90 sm:opacity-0 sm:group-hover/stk:opacity-100'
          }`}
        >
          <Heart className={`w-4 h-4 ${favourited ? 'fill-current' : ''}`} />
        </button>
      )}
    </div>
  );
};
