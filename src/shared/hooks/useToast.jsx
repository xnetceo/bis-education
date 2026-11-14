// ============================================================================
// BIS Staff — Toast / Snackbar tizimi (app.js:244-258 dan)
// ============================================================================

import { createContext, useContext, useState, useCallback, useRef } from 'react';

const ToastContext = createContext(null);

let toastId = 0;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timersRef = useRef({});

  const addToast = useCallback((message, options = {}) => {
    const id = ++toastId;
    const toast = {
      id,
      message,
      type: options.type || 'info',      // info | success | warning | error
      duration: options.duration || 4000,
      undoCallback: options.onUndo || null,
    };
    setToasts(prev => [...prev, toast]);

    // Auto-dismiss
    timersRef.current[id] = setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
      delete timersRef.current[id];
    }, toast.duration);

    return id;
  }, []);

  const removeToast = useCallback((id) => {
    if (timersRef.current[id]) {
      clearTimeout(timersRef.current[id]);
      delete timersRef.current[id];
    }
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const toast = {
    info:    (msg, opts) => addToast(msg, { ...opts, type: 'info' }),
    success: (msg, opts) => addToast(msg, { ...opts, type: 'success' }),
    warning: (msg, opts) => addToast(msg, { ...opts, type: 'warning' }),
    error:   (msg, opts) => addToast(msg, { ...opts, type: 'error' }),
  };

  return (
    <ToastContext.Provider value={{ toasts, toast, removeToast }}>
      {children}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
}
