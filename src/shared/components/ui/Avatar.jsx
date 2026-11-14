// ============================================================================
// BIS Staff — Avatar Component
// ============================================================================

import React from 'react';
import { getInitials } from '../../utils/format';

const SIZES = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-16 h-16 text-lg',
  '2xl': 'w-24 h-24 text-2xl',
};

export default function Avatar({
  name = '',
  src,
  size = 'md',
  online,
  className = '',
}) {
  const sizeClass = SIZES[size] || SIZES.md;

  return (
    <div className={`relative shrink-0 ${className}`}>
      {src ? (
        <img
          src={src}
          alt={name}
          className={`${sizeClass} rounded-full object-cover`}
        />
      ) : (
        <div className={`${sizeClass} rounded-full bg-gradient-to-br from-accent-primary to-accent-secondary flex items-center justify-center font-bold text-white`}>
          {getInitials(name || '?')}
        </div>
      )}
      {online !== undefined && (
        <span className={`absolute right-0 bottom-0 w-3 h-3 rounded-full ring-2 ring-bg-primary ${online ? 'bg-emerald-500' : 'bg-gray-400'}`} />
      )}
    </div>
  );
}
