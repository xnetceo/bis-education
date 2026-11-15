import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import type { User, UserRole, AuthState, LoginCredentials } from '../../shared/types';

const ACCESS_TOKEN_KEY = 'bis_access_token';
const REFRESH_TOKEN_KEY = 'bis_refresh_token';

interface AuthContextType extends AuthState {
  currentProfile: User | null;
  currentRole: UserRole | null;
  login: (credentials: LoginCredentials) => Promise<void>;
  updateProfile: (patch: Partial<User>) => void;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  hasRole: (roles: UserRole[]) => boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    role: null,
    isAuthenticated: false,
    isLoading: true,
    accessToken: null,
    refreshToken: null,
  });

  const clearAuth = useCallback(() => {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
    localStorage.removeItem('user');
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('bis_auth');
    setState({
      user: null,
      role: null,
      isAuthenticated: false,
      isLoading: false,
      accessToken: null,
      refreshToken: null,
    });
  }, []);

  const persistSession = useCallback((user: User, accessToken: string, refreshToken: string) => {
    const normalizedUser: User = { ...user, role: user.role || 'staff' };
    localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    // Clean up legacy insecure auth keys
    localStorage.removeItem('user');
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('bis_auth');
    setState({
      user: normalizedUser,
      role: normalizedUser.role,
      isAuthenticated: true,
      isLoading: false,
      accessToken,
      refreshToken,
    });
  }, []);

  const initializeAuth = useCallback(async () => {
    const accessToken = localStorage.getItem(ACCESS_TOKEN_KEY);
    const refreshToken = localStorage.getItem(REFRESH_TOKEN_KEY) || '';

    if (!accessToken) {
      clearAuth();
      return;
    }

    try {
      const res = await fetch('/api/auth/me', {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });
      if (!res.ok) {
        clearAuth();
        return;
      }
      const data = await res.json();
      if (data?.ok && data?.user?.id) {
        persistSession(data.user, accessToken, refreshToken);
        return;
      }
      clearAuth();
    } catch {
      clearAuth();
    }
  }, [clearAuth, persistSession]);

  useEffect(() => {
    initializeAuth();
  }, [initializeAuth]);

  const login = async (credentials: LoginCredentials) => {
    const idInput = (credentials.identifier || '').trim();
    const passInput = credentials.password || '';

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          identifier: idInput,
          password: passInput,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.accessToken || !data?.user) {
        throw new Error(
          data?.message || "ID raqami yoki parol noto'g'ri. Qayta tekshirib kiriting."
        );
      }

      persistSession(
        data.user,
        data.accessToken,
        data.refreshToken || data.accessToken
      );
    } catch (err) {
      throw err instanceof Error
        ? err
        : new Error("ID raqami yoki parol noto'g'ri. Qayta tekshirib kiriting.");
    }
  };

  const updateProfile = useCallback((patch: Partial<User>) => {
    setState((prev) => {
      if (!prev.user) return prev;
      return { ...prev, user: { ...prev.user, ...patch } };
    });
  }, []);

  const logout = async () => {
    const token = localStorage.getItem(ACCESS_TOKEN_KEY);
    if (token) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }).catch(() => {});
    }
    clearAuth();
  };

  const refreshUser = async () => {
    await initializeAuth();
  };

  const hasRole = (roles: UserRole[]): boolean => {
    return state.role ? roles.includes(state.role) : false;
  };

  return (
    <AuthContext.Provider
      value={{
        ...state,
        currentProfile: state.user,
        currentRole: state.role,
        login,
        updateProfile,
        logout,
        refreshUser,
        hasRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
