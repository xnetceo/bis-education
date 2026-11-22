import React, { createContext, useContext, useState, useCallback, useRef, useMemo } from 'react';

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timersRef = useRef({});

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    if (timersRef.current[id]) {
      clearTimeout(timersRef.current[id]);
      delete timersRef.current[id];
    }
  }, []);

  const addToast = useCallback(
    (message, type = 'info', options = {}) => {
      if (!message) return null;

      // Silent in-place save UX: suppress routine success/info popups unless undo or explicit force is requested.
      const hasUndo = Boolean(options?.onUndo);
      const isForced = Boolean(options?.force);
      if ((type === 'success' || type === 'info') && !hasUndo && !isForced) {
        return null;
      }

      // Clear all previous timers so only 1 concise notification ever appears
      Object.keys(timersRef.current).forEach((key) => {
        clearTimeout(timersRef.current[key]);
        delete timersRef.current[key];
      });

      const id = Date.now() + Math.random();
      const duration = options?.duration || (type === 'error' ? 3600 : 2800);
      const undoCallback = options?.onUndo || null;

      const displayMsg =
        type === 'error' && !String(message).trim() ? 'Qaytadan urining' : message;

      const toastObj = { id, message: displayMsg, type, undoCallback };
      setToasts([toastObj]);

      timersRef.current[id] = setTimeout(() => {
        removeToast(id);
      }, duration);

      return id;
    },
    [removeToast]
  );

  const toast = useMemo(
    () => ({
      info: (msg, opts) => addToast(msg, 'info', opts),
      success: (msg, opts) => addToast(msg, 'success', opts),
      warning: (msg, opts) => addToast(msg, 'warning', opts),
      error: (msg, opts) => addToast(msg, 'error', opts),
    }),
    [addToast]
  );

  return (
    <ToastContext.Provider
      value={{
        toasts,
        toast,
        addToast,
        showToast: addToast,
        removeToast,
        dismissToast: removeToast,
      }}
    >
      {children}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}

export default useToast;
