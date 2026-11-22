// ============================================================================
// BIS Staff — Compact Error / Undo Alert Renderer
// ============================================================================

import React from 'react';
import { X, AlertTriangle, AlertCircle, RotateCcw } from 'lucide-react';
import { useToast } from '../../hooks/useToast';

const ICONS = {
  warning: AlertTriangle,
  error: AlertCircle,
  info: RotateCcw,
  success: RotateCcw,
};

const STYLES = {
  error: 'border-red-500/45 bg-red-600/95 text-white shadow-red-950/30',
  warning: 'border-amber-500/45 bg-amber-600/95 text-white shadow-amber-950/25',
  info: 'border-slate-700/60 bg-slate-900/95 text-white shadow-slate-950/30',
  success: 'border-slate-700/60 bg-slate-900/95 text-white shadow-slate-950/30',
};

export default function ToastStack() {
  const { toasts, removeToast } = useToast();

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed top-4 right-4 z-[1600] flex flex-col gap-2 max-w-xs pointer-events-none"
      role="status"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const Icon = ICONS[toast.type] || AlertCircle;
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border shadow-lg backdrop-blur-md animate-fadeIn ${STYLES[toast.type] || STYLES.error}`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span className="text-xs font-semibold leading-snug flex-1">{toast.message}</span>
            {toast.undoCallback && (
              <button
                type="button"
                onClick={() => {
                  toast.undoCallback();
                  removeToast(toast.id);
                }}
                className="text-xs font-bold underline underline-offset-2 shrink-0 hover:opacity-85"
              >
                Bekor qilish
              </button>
            )}
            <button
              type="button"
              aria-label="Yopish"
              onClick={() => removeToast(toast.id)}
              className="p-0.5 rounded-md hover:bg-white/15 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
