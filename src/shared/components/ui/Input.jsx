// ============================================================================
// BIS Staff — Input Component
// ============================================================================

import React from 'react';

export default function Input({
  icon: Icon,
  label,
  error,
  className = '',
  ...props
}) {
  return (
    <div className={className}>
      {label && (
        <label className="block text-sm font-medium text-text-secondary mb-1.5">
          {label}
        </label>
      )}
      <div className="relative">
        {Icon && (
          <Icon className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4.5 h-4.5 text-text-muted pointer-events-none" />
        )}
        <input
          className={[
            'input-field',
            Icon && 'pl-11',
            error && 'border-red-500 focus:border-red-500 focus:ring-red-500/20',
          ].filter(Boolean).join(' ')}
          {...props}
        />
      </div>
      {error && (
        <p className="mt-1 text-xs text-red-400">{error}</p>
      )}
    </div>
  );
}
