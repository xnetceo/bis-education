// ============================================================================
// BIS Staff — Loading Spinner
// ============================================================================

import React from 'react';

export default function Spinner({ size = 'md', className = '' }) {
  const sizes = {
    sm: 'h-5 w-5 border-2',
    md: 'h-8 w-8 border-3',
    lg: 'h-12 w-12 border-4',
  };

  return (
    <div className={`${sizes[size] || sizes.md} rounded-full border-accent-primary border-t-transparent animate-spin ${className}`} />
  );
}

export function FullPageSpinner() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-bg-primary">
      <Spinner size="lg" />
    </div>
  );
}
