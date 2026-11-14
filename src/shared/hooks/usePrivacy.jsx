// ============================================================================
// BIS Staff — Privacy Mode Hook
// ============================================================================

import { createContext, useContext, useState, useCallback } from 'react';
import { STORAGE_KEYS } from '../utils/constants';

const PrivacyContext = createContext(null);

export function PrivacyProvider({ children }) {
  const [privacyMode, setPrivacyState] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem(STORAGE_KEYS.PRIVACY) === 'true';
    }
    return false;
  });

  const togglePrivacy = useCallback(() => {
    setPrivacyState(prev => {
      const next = !prev;
      localStorage.setItem(STORAGE_KEYS.PRIVACY, String(next));
      return next;
    });
  }, []);

  const setPrivacy = useCallback((value) => {
    localStorage.setItem(STORAGE_KEYS.PRIVACY, String(value));
    setPrivacyState(value);
  }, []);

  return (
    <PrivacyContext.Provider value={{ privacyMode, togglePrivacy, setPrivacy }}>
      {children}
    </PrivacyContext.Provider>
  );
}

export function usePrivacy() {
  const context = useContext(PrivacyContext);
  if (!context) {
    throw new Error('usePrivacy must be used within a PrivacyProvider');
  }
  return context;
}
