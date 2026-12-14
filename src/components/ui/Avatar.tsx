import React from 'react';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl';
  status?: 'online' | 'away' | 'offline';
  className?: string;
}

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  size = 'md',
  status,
  className = '',
}) => {
  const [imageError, setImageError] = React.useState(false);

  const normalizedSrc = React.useMemo(() => {
    const raw = (src || '').trim();
    if (!raw) return '';
    if (raw.includes('api.dicebear.com/7.x/initials')) return '';
    return raw;
  }, [src]);

  React.useEffect(() => {
    setImageError(false);
  }, [normalizedSrc]);

  const sizeClasses = {
    xs: 'w-6 h-6 text-[10px]',
    sm: 'w-8 h-8 text-xs',
    md: 'w-10 h-10 text-sm font-semibold',
    lg: 'w-12 h-12 text-base font-semibold',
    xl: 'w-16 h-16 text-xl font-bold',
    '2xl': 'w-24 h-24 sm:w-28 sm:h-28 text-2xl font-bold',
    '3xl': 'w-28 h-28 sm:w-36 sm:h-36 text-3xl font-bold',
  };

  const statusDotSizes = {
    xs: 'w-1.5 h-1.5',
    sm: 'w-2 h-2',
    md: 'w-2.5 h-2.5',
    lg: 'w-3 h-3',
    xl: 'w-3.5 h-3.5',
    '2xl': 'w-4 h-4',
    '3xl': 'w-5 h-5',
  };

  const statusColors = {
    online: 'bg-emerald-500 ring-white dark:ring-slate-900',
    away: 'bg-amber-500 ring-white dark:ring-slate-900',
    offline: 'bg-slate-300 dark:bg-slate-600 ring-white dark:ring-slate-900',
  };

  const safeName = (name || 'User').trim();
  const initials = safeName
    .split(/\s+/)
    .filter(Boolean)
    .map(p => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'U';

  // Pick deterministic friendly background color based on name
  const bgColors = [
    'bg-indigo-500 text-white',
    'bg-emerald-500 text-white',
    'bg-rose-500 text-white',
    'bg-sky-500 text-white',
    'bg-violet-500 text-white',
    'bg-amber-500 text-white',
  ];
  const charCode1 = safeName.charCodeAt(0) || 65;
  const charCode2 = safeName.charCodeAt(1) || 0;
  const colorIndex = (charCode1 + charCode2) % bgColors.length;

  return (
    <div className={`relative inline-block shrink-0 select-none ${className}`}>
      {normalizedSrc && !imageError ? (
        <img
          src={normalizedSrc}
          alt={safeName}
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          onError={() => setImageError(true)}
          className={`${sizeClasses[size]} rounded-full object-cover ring-1 ring-black/5 shadow-xs`}
        />
      ) : (
        <div
          className={`${sizeClasses[size]} ${bgColors[colorIndex]} rounded-full flex items-center justify-center font-bold ring-1 ring-black/5 shadow-xs`}
        >
          {initials}
        </div>
      )}

      {status && (
        <span
          className={`absolute bottom-0 right-0 rounded-full ring-2 ${statusDotSizes[size]} ${statusColors[status]}`}
          title={status}
        />
      )}
    </div>
  );
};
