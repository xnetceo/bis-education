// ============================================================================
// BIS Staff — Progress Bar
// ============================================================================

import React from 'react';

export default function ProgressBar({
  value = 0,
  max = 100,
  size = 'sm',
  color = 'primary',
  showLabel = false,
  className = '',
}) {
  const percent = Math.min(100, Math.max(0, (value / max) * 100));
  const heights = { xs: 'h-1', sm: 'h-1.5', md: 'h-2', lg: 'h-3' };
  const colors = {
    primary: 'bg-gradient-to-r from-accent-primary to-accent-secondary',
    success: 'bg-emerald-500',
    warning: 'bg-amber-500',
    error:   'bg-red-500',
  };

  return (
    <div className={className}>
      <div className={`w-full ${heights[size] || heights.sm} bg-bg-tertiary rounded-full overflow-hidden`}>
        <div
          className={`h-full rounded-full transition-all duration-500 ${colors[color] || colors.primary}`}
          style={{ width: percent + '%' }}
        />
      </div>
      {showLabel && (
        <div className="flex justify-between mt-1 text-xs text-text-muted">
          <span>{value}</span>
          <span>{Math.round(percent)}%</span>
        </div>
      )}
    </div>
  );
}
