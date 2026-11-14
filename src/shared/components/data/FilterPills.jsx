// ============================================================================
// BIS Staff — Filter Pills (day-pill-btn lardan)
// ============================================================================

import React from 'react';

export default function FilterPills({ items, active, onChange, className = '' }) {
  return (
    <div className={`flex gap-2 flex-wrap ${className}`}>
      {items.map(item => (
        <button
          key={item.id}
          onClick={() => onChange(item.id)}
          className={[
            'px-3 py-1.5 rounded-lg text-sm font-medium transition-all',
            active === item.id
              ? 'bg-accent-primary text-white shadow-lg shadow-accent-primary/30'
              : 'border border-border-primary text-text-secondary hover:border-accent-primary hover:text-accent-primary',
          ].join(' ')}
        >
          {item.label}
          {item.count !== undefined && (
            <span className="ml-1.5 opacity-70">({item.count})</span>
          )}
        </button>
      ))}
    </div>
  );
}
