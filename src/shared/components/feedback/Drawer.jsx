// ============================================================================
// BIS Staff — Drawer / Slide Panel (app.js:274-285 dan)
// ============================================================================

import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export default function Drawer({
  isOpen,
  onClose,
  title,
  children,
  side = 'right',
  width = 'w-[420px]',
}) {
  const backdropRef = useRef(null);

  useEffect(() => {
    if (isOpen) document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, [isOpen]);

  useEffect(() => {
    const handleEsc = (e) => { if (e.key === 'Escape' && onClose) onClose(); };
    if (isOpen) window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const slideClass = side === 'right'
    ? 'right-0 animate-slide-in-right'
    : 'left-0 animate-slideUp';

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-[90] bg-black/50 backdrop-blur-sm animate-fadeIn"
      onClick={(e) => { if (e.target === backdropRef.current && onClose) onClose(); }}
    >
      <div className={`fixed top-0 bottom-0 ${slideClass} ${width} max-w-full bg-bg-card border-l border-border-primary shadow-2xl flex flex-col`}>
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border-primary shrink-0">
          <h2 className="text-lg font-bold text-text-primary">{title}</h2>
          <button onClick={onClose} className="p-2 rounded-xl hover:bg-bg-hover text-text-muted transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>
        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {children}
        </div>
      </div>
    </div>
  );
}
