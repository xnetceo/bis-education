// ============================================================================
// BIS Staff — Card Component
// ============================================================================

import React from 'react';

export default function Card({
  children,
  hover = false,
  selected = false,
  className = '',
  padding = 'p-5',
  onClick,
  ...props
}) {
  return (
    <div
      className={[
        'card-base',
        padding,
        hover && 'card-hover cursor-pointer',
        selected && 'card-selected',
        className,
      ].filter(Boolean).join(' ')}
      onClick={onClick}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardTitle({ children, className = '' }) {
  return (
    <h3 className={`font-bold text-lg text-text-primary ${className}`}>
      {children}
    </h3>
  );
}

export function CardDescription({ children, className = '' }) {
  return (
    <p className={`text-sm text-text-muted mt-1 ${className}`}>
      {children}
    </p>
  );
}
