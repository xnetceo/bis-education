// ============================================================================
// BIS Staff — Unified Theme Provider (Light Academic default / Dark Mode)
// Matches legacy style.css `body.theme-dark` without affecting Sidebar or Chat
// ============================================================================

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { STORAGE_KEYS } from '../utils/constants';

const ThemeContext = createContext(null);

function normalizeTheme(val) {
  return val === 'dark' ? 'dark' : 'light';
}

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(() => {
    if (typeof window !== 'undefined') {
      const stored =
        localStorage.getItem(STORAGE_KEYS.THEME) ||
        localStorage.getItem('theme');
      if (stored) return normalizeTheme(stored);
    }
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    const isDark = theme === 'dark';

    root.classList.remove('theme-brand', 'theme-everyday', 'theme-dark', 'dark', 'light');
    root.classList.add(isDark ? 'dark' : 'light');
    if (isDark) {
      root.classList.add('theme-dark');
    }

    body.classList.toggle('theme-dark', isDark);

    localStorage.setItem(STORAGE_KEYS.THEME, theme);
    localStorage.setItem('theme', theme);
  }, [theme]);

  const setTheme = useCallback((newTheme) => {
    setThemeState(normalizeTheme(newTheme));
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const cycleTheme = toggleTheme;

  return (
    <ThemeContext.Provider
      value={{
        theme,
        isDark: theme === 'dark',
        setTheme,
        toggleTheme,
        cycleTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
