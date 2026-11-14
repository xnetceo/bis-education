// ============================================================================
// BIS Staff — Toast Stack Renderer
// ============================================================================

import React from 'react';
import { X, CheckCircle, AlertTriangle, Info, AlertCircle } from 'lucide-react';
import { useToast } from '../../hooks/useToast';

const ICONS = {
  info:    Info,
  success: CheckCircle,
  warning: AlertTriangle,
  error:   AlertCircle,
};

const COLORS = {
  info:    'border-sky-500/30 bg-sky-500/10',
  success: 'border-emerald-500/30 bg-emerald-500/10',
  warning: 'border-amber-500/30 bg-amber-500/10',
  error:   'border-red-500/30 bg-red-500/10',
};

export default function ToastStack() {
  const { toasts, removeToast } = useToast();

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-6 right-6 z-[100] flex flex-col gap-2 max-w-sm">
      {toasts.map(toast => {
        const Icon = ICONS[toast.type] || Info;
        return (
          <div
            key={toast.id}
            className={`flex items-center gap-3 px-4 py-3 rounded-xl border shadow-lg backdrop-blur-sm animate-slideUp ${COLORS[toast.type] || COLORS.info}`}
          >
            <Icon className="w-5 h-5 shrink-0" />
            <span className="text-sm font-medium text-text-primary flex-1">{toast.message}</span>
            {toast.undoCallback && (
              <button
                onClick={() => { toast.undoCallback(); removeToast(toast.id); }}
                className="text-xs font-bold text-accent-primary hover:underline shrink-0"
              >
                Bekor qilish
              </button>
            )}
            <button
              onClick={() => removeToast(toast.id)}
              className="p-1 rounded-lg hover:bg-bg-hover text-text-muted shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
