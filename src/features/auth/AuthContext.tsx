import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { resolveCanonicalTeacherId } from '../finance/financeUtils';

export interface AuthUser {
  id: string;
  uuid?: string;
  name: string;
  phone: string;
  role: string;
  email: string;
  avatar?: string;
  avatarUrl?: string;
  branch?: string;
  title?: string;
  telegram?: string;
  telegramHandle?: string;
  bio?: string;
  sharePct?: number;
  cardNumber?: string;
  payoutCardNumber?: string;
  notificationsEnabled?: boolean;
  notifyBeforeMinutes?: number;
  uiThemeMode?: string;
}

interface AuthContextType {
  user: AuthUser | null;
  token: string | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (identifier: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  refreshSession: () => Promise<string | null>;
  logout: () => Promise<void>;
  updateAuthUser: (patch: Partial<AuthUser>) => void;
  updateProfile: (patch: Partial<AuthUser>) => void;
}

const AuthContext = createContext<AuthContextType | null>(null);

const TOKEN_STORAGE_KEY = 'bis_access_token';
const REFRESH_TOKEN_STORAGE_KEY = 'bis_refresh_token';
const USER_STORAGE_KEY = 'bis_auth_user';

export function detectClientAppMode(): 'web_desktop' | 'web_mobile' {
  if (typeof window === 'undefined') return 'web_desktop';
  const ua = navigator.userAgent || '';
  if (/android|iphone|ipad|ipod|mobile/i.test(ua) || window.innerWidth <= 920) {
    return 'web_mobile';
  }
  return 'web_desktop';
}

function normalizeAuthUser(raw: any): AuthUser {
  const id = String(raw?.id || raw?.display_code || '202601').trim();
  const uuid = String(
    raw?.uuid ||
      raw?.user_id ||
      (id === '202602'
        ? 'b1ffcd88-8d1c-4ef8-bb6d-6bb9bd380b22'
        : 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11')
  ).trim();
  const defaultName =
    id === '202602' || uuid === 'b1ffcd88-8d1c-4ef8-bb6d-6bb9bd380b22'
      ? 'Axunov Diyorbek'
      : 'Javohir Abdurasulov';

  return {
    id,
    uuid,
    name: String(raw?.name || raw?.full_name || defaultName),
    phone: String(raw?.phone || '+998 90 123 45 67'),
    role: String(raw?.role || "O'qituvchi"),
    email: String(raw?.email || 'teacher@bis.uz'),
    avatar: String(raw?.avatarUrl || raw?.avatar || raw?.avatar_gcs_url || ''),
    avatarUrl: String(raw?.avatarUrl || raw?.avatar || raw?.avatar_gcs_url || ''),
    branch: String(raw?.branch || raw?.branch_name || 'Toshkent - Yunusobod filiali'),
    title: String(raw?.title || raw?.title_badge || 'IELTS 8.0 • CELTA Certified'),
    telegram: String(raw?.telegramHandle || raw?.telegram || raw?.telegram_handle || '@bis_teacher'),
    telegramHandle: String(raw?.telegramHandle || raw?.telegram || raw?.telegram_handle || '@bis_teacher'),
    bio: String(raw?.bio || raw?.bio_text || ''),
    sharePct: 50,
    cardNumber: String(raw?.payoutCardNumber || raw?.cardNumber || raw?.payout_card_number || '8600 4924 7712 3821'),
    payoutCardNumber: String(raw?.payoutCardNumber || raw?.cardNumber || raw?.payout_card_number || '8600 4924 7712 3821'),
    notificationsEnabled: Boolean(raw?.notificationsEnabled ?? raw?.notifications_enabled ?? false),
    notifyBeforeMinutes: Number(raw?.notifyBeforeMinutes ?? raw?.notify_before_minutes ?? 10),
    uiThemeMode: String(raw?.uiThemeMode || raw?.ui_theme_mode || 'light'),
  };
}

let inFlightRefreshPromise: Promise<{ token: string; user: AuthUser } | null> | null = null;

export async function refreshAuthTokenSilently(): Promise<{
  token: string;
  user: AuthUser;
} | null> {
  if (inFlightRefreshPromise) return inFlightRefreshPromise;

  const storedRefresh =
    typeof window !== 'undefined'
      ? localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY)
      : null;
  if (!storedRefresh) return null;

  inFlightRefreshPromise = (async () => {
    try {
      const appMode = detectClientAppMode();
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-App-Mode': appMode,
        },
        body: JSON.stringify({
          refreshToken: storedRefresh,
          appMode,
        }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data.ok && data.accessToken && data.user) {
        const normalized = normalizeAuthUser(data.user);
        localStorage.setItem(TOKEN_STORAGE_KEY, data.accessToken);
        if (data.refreshToken) {
          localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, data.refreshToken);
        }
        localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(normalized));
        return { token: data.accessToken, user: normalized };
      }
      return null;
    } catch {
      return null;
    } finally {
      inFlightRefreshPromise = null;
    }
  })();

  return inFlightRefreshPromise;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const cached = localStorage.getItem(USER_STORAGE_KEY);
      const token = localStorage.getItem(TOKEN_STORAGE_KEY);
      if (cached && token) {
        return normalizeAuthUser(JSON.parse(cached));
      }
    } catch {
      // ignore
    }
    return null;
  });
  const [token, setToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const refreshSession = useCallback(async (): Promise<string | null> => {
    const refreshed = await refreshAuthTokenSilently();
    if (refreshed) {
      setToken(refreshed.token);
      setUser(refreshed.user);
      return refreshed.token;
    }
    return null;
  }, []);

  useEffect(() => {
    let mounted = true;
    const initializeAuth = async () => {
      try {
        const savedToken = localStorage.getItem(TOKEN_STORAGE_KEY);
        const savedRefresh = localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
        const savedUserStr = localStorage.getItem(USER_STORAGE_KEY);

        if (!savedToken && !savedRefresh) {
          if (mounted) {
            setToken(null);
            setUser(null);
            setIsLoading(false);
          }
          return;
        }

        const appMode = detectClientAppMode();
        if (savedToken) {
          const res = await fetch('/api/auth/me', {
            headers: {
              Authorization: `Bearer ${savedToken}`,
              'X-App-Mode': appMode,
            },
          });

          if (res.ok) {
            const data = await res.json();
            if (data.ok && data.user && mounted) {
              const normalized = normalizeAuthUser(data.user);
              setToken(savedToken);
              setUser(normalized);
              localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(normalized));
              setIsLoading(false);
              return;
            }
          }
        }

        // Token expired or server restarted -> silently refresh via refresh_token in Supabase!
        const refreshed = await refreshAuthTokenSilently();
        if (refreshed && mounted) {
          setToken(refreshed.token);
          setUser(refreshed.user);
          setIsLoading(false);
          return;
        }

        // If network error but cached user exists, keep cached user instead of logging out
        if (savedUserStr && savedToken && mounted) {
          try {
            const parsed = normalizeAuthUser(JSON.parse(savedUserStr));
            setToken(savedToken);
            setUser(parsed);
            setIsLoading(false);
            return;
          } catch {
            // ignore
          }
        }

        localStorage.removeItem(TOKEN_STORAGE_KEY);
        localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
        localStorage.removeItem(USER_STORAGE_KEY);
        if (mounted) {
          setToken(null);
          setUser(null);
        }
      } catch {
        const savedToken = localStorage.getItem(TOKEN_STORAGE_KEY);
        const savedUserStr = localStorage.getItem(USER_STORAGE_KEY);
        if (savedToken && savedUserStr && mounted) {
          try {
            setToken(savedToken);
            setUser(normalizeAuthUser(JSON.parse(savedUserStr)));
          } catch {
            setToken(null);
            setUser(null);
          }
        }
      } finally {
        if (mounted) {
          setIsLoading(false);
        }
      }
    };

    initializeAuth();
    return () => {
      mounted = false;
    };
  }, []);

  const login = useCallback(
    async (
      identifier: string,
      password: string
    ): Promise<{ ok: boolean; error?: string }> => {
      const cleanId = (identifier || '').trim();
      if (!cleanId) {
        return { ok: false, error: 'Foydalanuvchi ID raqamini kiriting' };
      }
      if (!password) {
        return { ok: false, error: 'Parolni kiriting' };
      }

      try {
        const appMode = detectClientAppMode();
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-App-Mode': appMode,
          },
          body: JSON.stringify({
            identifier: cleanId,
            password,
            appMode,
          }),
        });

        const data = await res.json();
        if (!res.ok || !data.ok) {
          return {
            ok: false,
            error: data.error || "Foydalanuvchi ID yoki parol noto'g'ri",
          };
        }

        const accessToken = data.accessToken;
        const refreshToken = data.refreshToken || '';
        const authUser = normalizeAuthUser(data.user);

        localStorage.setItem(TOKEN_STORAGE_KEY, accessToken);
        if (refreshToken) {
          localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, refreshToken);
        }
        localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(authUser));
        setToken(accessToken);
        setUser(authUser);

        return { ok: true };
      } catch {
        return {
          ok: false,
          error: "Server bilan bog'lanishda xatolik yuz berdi",
        };
      }
    },
    []
  );

  const logout = useCallback(async () => {
    const currentToken = localStorage.getItem(TOKEN_STORAGE_KEY);
    const appMode = detectClientAppMode();
    if (currentToken) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${currentToken}`,
            'X-App-Mode': appMode,
          },
          body: JSON.stringify({ accessToken: currentToken, appMode }),
        });
      } catch {
        // ignore network error on logout
      }
    }
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
    setToken(null);
    setUser(null);
  }, []);

  const updateAuthUser = useCallback((patch: Partial<AuthUser>) => {
    setUser((prev) => {
      if (!prev) return prev;
      const updated = normalizeAuthUser({
        ...prev,
        ...patch,
        id: patch.id || prev.id || resolveCanonicalTeacherId(prev.id),
      });
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(updated));
      return updated;
    });
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        accessToken: token,
        isAuthenticated: Boolean(user && token),
        isLoading,
        login,
        refreshSession,
        logout,
        updateAuthUser,
        updateProfile: updateAuthUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
