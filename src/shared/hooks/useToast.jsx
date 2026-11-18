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

      // Clear all previous timers so only 1 toast ever appears at a time
      Object.keys(timersRef.current).forEach((key) => {
        clearTimeout(timersRef.current[key]);
        delete timersRef.current[key];
      });

      const id = Date.now() + Math.random();
      const duration = options.duration || 3200;
      const undoCallback = options.onUndo || null;

      const toastObj = { id, message, type, undoCallback };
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
