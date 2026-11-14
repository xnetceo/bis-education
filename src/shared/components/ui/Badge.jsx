// ============================================================================
// BIS Staff — Badge / Status Capsule Component
// ============================================================================

import React from 'react';

const COLORS = {
  success: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/20',
  warning: 'bg-amber-500/15 text-amber-500 border-amber-500/20',
  error:   'bg-red-500/15 text-red-400 border-red-500/20',
  info:    'bg-sky-500/15 text-sky-400 border-sky-500/20',
  primary: 'bg-accent-primary/15 text-accent-primary border-accent-primary/20',
  neutral: 'bg-bg-tertiary text-text-secondary border-border-primary',
};

const SIZES = {
  xs: 'px-1.5 py-0.5 text-[10px]',
  sm: 'px-2 py-0.5 text-xs',
  md: 'px-2.5 py-1 text-xs',
  lg: 'px-3 py-1.5 text-sm',
};

export default function Badge({
  children,
  color = 'primary',
  size = 'sm',
  dot = false,
  className = '',
}) {
  const colorClass = COLORS[color] || COLORS.primary;
  const sizeClass = SIZES[size] || SIZES.sm;

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full font-bold border ${colorClass} ${sizeClass} ${className}`}>
      {dot && <span className={`w-1.5 h-1.5 rounded-full bg-current`} />}
      {children}
    </span>
  );
}
