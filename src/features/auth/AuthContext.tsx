import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { clearAllSessionCachedPdfs } from '../../services/pdfSessionCache';
import { socketService } from '../../services/socket';
import { resolveCanonicalTeacherId } from '../finance/financeUtils';
import { shouldClearSessionOnInitFailure } from './authRoutingUtils';
import { resolveApiUrl } from '../../shared/utils/apiBase';

export interface AuthUser {
  id: string;
  uuid?: string;
  name: string;
  phone: string;
  role: string;
  dbRole?: string;
  portalType?: 'student' | 'staff';
  redirectPath?: string;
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
  uiLanguage?: string;
}

const UUID_LIKE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuidLike(value: unknown): boolean {
  return UUID_LIKE_RE.test(String(value || '').trim());
}

export function formatRoleLabelUz(dbRole?: string | null, fallbackRole?: string | null): string {
  const r = String(dbRole || fallbackRole || '').trim().toLowerCase();
  if (r === 'director' || r === 'direktor') return 'Direktor';
  if (r === 'admin' || r === 'administrator' || r === 'super_admin' || r === 'owner') return 'Admin';
  if (r === 'reception' || r === 'qabulxona') return 'Qabulxona';
  if (r === 'support_teacher' || r.includes('support') || r.includes('yordamchi')) {
    return 'Support ustoz';
  }
  if (r === 'student' || r === "o'quvchi" || r === 'oquvchi') return "O'quvchi";
  if (r === 'parent' || r === 'ota-ona') return 'Ota-ona';
  return "O'qituvchi";
}

export function formatSafeDisplayId(
  rawId?: string | null,
  dbRole?: string | null,
  phone?: string | null
): string {
  const candidate = String(rawId || '').trim();
  if (candidate && !isUuidLike(candidate)) return candidate;
  const cleanPhone = String(phone || '').trim();
  if (cleanPhone && !isUuidLike(cleanPhone)) return cleanPhone;
  const r = String(dbRole || '').trim().toLowerCase();
  if (r === 'director') return 'DIR-01';
  if (r === 'admin' || r === 'super_admin' || r === 'owner') return 'ADM-01';
  if (r === 'reception') return 'REC-01';
  if (r === 'support_teacher') return 'SP-01';
  if (r === 'student') return 'S-01';
  return 'T-01';
}

export function getDefaultHomeRoute(user: Partial<AuthUser> | null | undefined): string {
  if (!user) return '/login';
  const explicit = String(user.redirectPath || '').trim();
  if (explicit && explicit.startsWith('/')) return explicit;

  const dbRole = String(user.dbRole || user.role || '').trim().toLowerCase();
  if (dbRole === 'student' || dbRole === "o'quvchi" || dbRole === 'oquvchi') {
    return '/student/home';
  }
  if (dbRole === 'parent' || dbRole === 'ota-ona') {
    return '/parent/home';
  }
  if (dbRole === 'admin' || dbRole === 'super_admin' || dbRole === 'owner') {
    return '/admin';
  }
  if (dbRole === 'director' || dbRole === 'direktor') {
    return '/director/dashboard';
  }
  if (dbRole === 'reception') {
    return '/reception/dashboard';
  }
  if (dbRole === 'support_teacher' || dbRole.includes('support') || dbRole.includes('yordamchi')) {
    return '/app/support';
  }
  return '/app/home';
}

interface AuthContextType {
  user: AuthUser | null;
  token: string | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (
    identifierOrCreds:
      | string
      | { identifier: string; password: string; role?: string; portal?: 'student' | 'staff' | 'director' | 'parent' },
    passwordArg?: string
  ) => Promise<{ ok: boolean; error?: string; user?: AuthUser; redirectPath?: string }>;
  register: (payload: {
    fullName: string;
    phone: string;
    password: string;
    role?: 'main_teacher' | 'support_teacher';
    branch?: string;
  }) => Promise<{ ok: boolean; assignedId?: string; error?: string; user?: AuthUser }>;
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

export function detectAppPlatform(): string {
  if (typeof window === 'undefined') return 'web_desktop';
  const ua = String(navigator.userAgent || '').toLowerCase();
  const isCapacitor = Boolean((window as any).Capacitor?.isNativePlatform?.());
  const isTauri = Boolean((window as any).__TAURI__ || (window as any).__TAURI_INTERNALS__);
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as any)?.standalone === true;
  if (isCapacitor) {
    if (/iphone|ipad|ipod/.test(ua)) return 'ios_app';
    return 'android_apk';
  }
  if (isTauri) {
    if (/mac/.test(ua)) return 'macos_app';
    return 'windows_app';
  }
  if (isStandalone) return 'pwa';
  if (/android|iphone|ipad|ipod|mobile/i.test(ua) || window.innerWidth <= 920) {
    return 'web_mobile';
  }
  return 'web_desktop';
}

const APP_PORTAL_LOCK = String(import.meta.env.VITE_APP_PORTAL || '').trim().toLowerCase();

function normalizeAuthUser(raw: any): AuthUser {
  const rawId = String(raw?.id || raw?.display_code || '').trim();
  const uuid = String(raw?.uuid || raw?.user_id || '').trim();
  const dbRole = String(raw?.dbRole || raw?.db_role || raw?.rawRole || '').trim().toLowerCase();
  const roleStr = String(raw?.role || "O'qituvchi");
  const roleLow = roleStr.toLowerCase();
  const inferredDbRole =
    dbRole ||
    (roleLow === 'student' || roleLow.includes("o'quvchi")
      ? 'student'
      : roleLow === 'reception' || roleLow === 'qabulxona'
        ? 'reception'
        : roleLow === 'director' || roleLow === 'direktor'
          ? 'director'
          : roleLow === 'admin' || roleLow === 'administrator' || roleLow === 'super_admin' || roleLow === 'owner'
            ? 'admin'
            : roleLow.includes('support') || roleLow.includes('yordamchi')
              ? 'support_teacher'
              : 'main_teacher');
  const safeId = formatSafeDisplayId(rawId, inferredDbRole, raw?.phone);
  const displayRole = formatRoleLabelUz(inferredDbRole, roleStr);
  const portalType: 'student' | 'staff' =
    raw?.portalType === 'student' || inferredDbRole === 'student' ? 'student' : 'staff';
  const redirectPath =
    String(raw?.redirectPath || '').trim() ||
    getDefaultHomeRoute({ dbRole: inferredDbRole, role: displayRole });

  return {
    id: safeId,
    uuid,
    name: String(raw?.name || raw?.full_name || displayRole),
    phone: String(raw?.phone || ''),
    role: displayRole,
    dbRole: inferredDbRole,
    portalType,
    redirectPath,
    email: String(raw?.email || ''),
    avatar: String(raw?.avatarUrl || raw?.avatar || raw?.avatar_gcs_url || ''),
    avatarUrl: String(raw?.avatarUrl || raw?.avatar || raw?.avatar_gcs_url || ''),
    branch: String(raw?.branch || raw?.branch_name || ''),
    title: String(raw?.title || raw?.title_badge || ''),
    telegram: String(raw?.telegramHandle || raw?.telegram || raw?.telegram_handle || ''),
    telegramHandle: String(raw?.telegramHandle || raw?.telegram || raw?.telegram_handle || ''),
    bio: String(raw?.bio || raw?.bio_text || ''),
    sharePct: (() => {
      const candidate = raw?.sharePct ?? raw?.base_salary_share_pct ?? raw?.salary_share_pct;
      if (candidate === null || candidate === undefined || candidate === '') return undefined;
      const n = Number(candidate);
      return Number.isFinite(n) && n >= 0 && n <= 100 ? n : undefined;
    })(),
    cardNumber: String(raw?.payoutCardNumber || raw?.cardNumber || raw?.payout_card_number || ''),
    payoutCardNumber: String(raw?.payoutCardNumber || raw?.cardNumber || raw?.payout_card_number || ''),
    notificationsEnabled: Boolean(raw?.notificationsEnabled ?? raw?.notifications_enabled ?? false),
    notifyBeforeMinutes: Number(raw?.notifyBeforeMinutes ?? raw?.notify_before_minutes ?? 10),
    uiThemeMode: String(raw?.uiThemeMode || raw?.ui_theme_mode || 'light'),
    uiLanguage: String(raw?.uiLanguage || raw?.ui_language || 'uz'),
  };
}

interface RefreshOutcome {
  token: string;
  user: AuthUser;
  status: number;
}

let inFlightRefreshPromise: Promise<RefreshOutcome | null> | null = null;
let lastRefreshHttpStatus: number | null = null;

async function refreshAuthTokenDetailed(): Promise<{
  result: { token: string; user: AuthUser } | null;
  status: number | null;
}> {
  const storedRefresh =
    typeof window !== 'undefined'
      ? localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY)
      : null;
  if (!storedRefresh) {
    lastRefreshHttpStatus = null;
    return { result: null, status: null };
  }

  if (inFlightRefreshPromise) {
    const shared = await inFlightRefreshPromise;
    return {
      result: shared ? { token: shared.token, user: shared.user } : null,
      status: shared ? shared.status : lastRefreshHttpStatus,
    };
  }

  inFlightRefreshPromise = (async () => {
    try {
      const appMode = detectClientAppMode();
      const appPlatform = detectAppPlatform();
      const res = await fetch(resolveApiUrl('/api/auth/refresh'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-App-Mode': appMode,
          'X-App-Platform': appPlatform,
        },
        body: JSON.stringify({
          refreshToken: storedRefresh,
          appMode,
          appPlatform,
        }),
      });
      lastRefreshHttpStatus = res.status;
      if (!res.ok) return null;
      const data = await res.json();
      if (data.ok && data.accessToken && data.user) {
        const normalized = normalizeAuthUser(data.user);
        localStorage.setItem(TOKEN_STORAGE_KEY, data.accessToken);
        if (data.refreshToken) {
          localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, data.refreshToken);
        }
        const rtJwt = data.realtimeJwt || data.supabaseAccessToken || '';
        if (rtJwt) {
          socketService.setRealtimeAuthToken(rtJwt);
        }
        localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(normalized));
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('bis-auth-refreshed', {
              detail: { token: data.accessToken, user: normalized },
            })
          );
        }
        return { token: data.accessToken, user: normalized, status: res.status };
      }
      return null;
    } catch {
      lastRefreshHttpStatus = 0;
      return null;
    } finally {
      inFlightRefreshPromise = null;
    }
  })();

  const outcome = await inFlightRefreshPromise;
  return {
    result: outcome ? { token: outcome.token, user: outcome.user } : null,
    status: outcome ? outcome.status : lastRefreshHttpStatus,
  };
}

export async function refreshAuthTokenSilently(): Promise<{
  token: string;
  user: AuthUser;
} | null> {
  const { result } = await refreshAuthTokenDetailed();
  return result;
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

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleRefreshed = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.token && detail?.user) {
        setToken(detail.token);
        setUser(detail.user);
      }
    };
    window.addEventListener('bis-auth-refreshed', handleRefreshed);
    return () => window.removeEventListener('bis-auth-refreshed', handleRefreshed);
  }, []);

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
    if (typeof window === 'undefined') return;
    const handleStorage = (ev: StorageEvent) => {
      if (
        ev.key !== TOKEN_STORAGE_KEY &&
        ev.key !== USER_STORAGE_KEY &&
        ev.key !== null
      ) {
        return;
      }
      const nextToken = localStorage.getItem(TOKEN_STORAGE_KEY);
      const nextUserRaw = localStorage.getItem(USER_STORAGE_KEY);
      if (!nextToken || !nextUserRaw) {
        setToken(null);
        setUser(null);
        return;
      }
      try {
        setToken(nextToken);
        setUser(normalizeAuthUser(JSON.parse(nextUserRaw)));
      } catch {
        // ignore malformed cache
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  useEffect(() => {
    let mounted = true;
    const initializeAuth = async () => {
      let meStatus: number | null = null;
      let refreshStatus: number | null = null;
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
        const appPlatform = detectAppPlatform();
        if (savedToken) {
          try {
            const res = await fetch(resolveApiUrl('/api/auth/me'), {
              headers: {
                Authorization: `Bearer ${savedToken}`,
                'X-App-Mode': appMode,
                'X-App-Platform': appPlatform,
              },
            });
            meStatus = res.status;

            if (res.ok) {
              const data = await res.json();
              if (data.ok && data.user) {
                const normalized = normalizeAuthUser(data.user);
                const rtJwt = data.realtimeJwt || data.supabaseAccessToken || '';
                if (rtJwt) {
                  socketService.setRealtimeAuthToken(rtJwt);
                }
                localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(normalized));
                if (mounted) {
                  setToken(localStorage.getItem(TOKEN_STORAGE_KEY) || savedToken);
                  setUser(normalized);
                  setIsLoading(false);
                }
                return;
              }
            }
          } catch {
            meStatus = 0;
          }
        }

        if (!mounted) return;

        // Token expired or server restarted -> silently refresh via refresh_token!
        const refreshAttempt = await refreshAuthTokenDetailed();
        refreshStatus = refreshAttempt.status;
        if (refreshAttempt.result) {
          if (mounted) {
            setToken(refreshAttempt.result.token);
            setUser(refreshAttempt.result.user);
            setIsLoading(false);
          }
          return;
        }

        if (!mounted) return;

        const shouldClear = shouldClearSessionOnInitFailure({
          meStatus,
          refreshStatus,
          hasCachedUser: Boolean(savedUserStr && savedToken),
        });

        if (!shouldClear && savedUserStr && savedToken) {
          try {
            const parsed = normalizeAuthUser(JSON.parse(savedUserStr));
            if (mounted) {
              setToken(localStorage.getItem(TOKEN_STORAGE_KEY) || savedToken);
              setUser(parsed);
              setIsLoading(false);
            }
            return;
          } catch {
            // fall through and clear corrupt cache
          }
        }

        if (!mounted) return;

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
      identifierOrCreds:
        | string
        | { identifier: string; password: string; role?: string; portal?: 'student' | 'staff' | 'director' | 'parent' },
      passwordArg?: string
    ): Promise<{ ok: boolean; error?: string; user?: AuthUser; redirectPath?: string }> => {
      const isObjectCall =
        typeof identifierOrCreds === 'object' && identifierOrCreds !== null;
      const rawIdentifier = isObjectCall
        ? identifierOrCreds.identifier
        : identifierOrCreds;
      const rawPassword = isObjectCall
        ? identifierOrCreds.password
        : passwordArg || '';
      const portal: 'student' | 'staff' | 'director' | 'parent' =
        isObjectCall && identifierOrCreds.portal === 'student'
          ? 'student'
          : isObjectCall && identifierOrCreds.portal === 'parent'
            ? 'parent'
            : isObjectCall && identifierOrCreds.portal === 'director'
              ? 'director'
              : 'staff';

      const cleanId = String(rawIdentifier || '').trim();
      if (!cleanId) {
        const msg = 'Foydalanuvchi ID raqamini kiriting';
        if (isObjectCall) throw new Error(msg);
        return { ok: false, error: msg };
      }
      if (!rawPassword) {
        const msg = 'Parolni kiriting';
        if (isObjectCall) throw new Error(msg);
        return { ok: false, error: msg };
      }

      let res: Response;
      let data: any;
      try {
        const appMode = detectClientAppMode();
        const appPlatform = detectAppPlatform();
        res = await fetch(resolveApiUrl('/api/auth/login'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-App-Mode': appMode,
            'X-App-Platform': appPlatform,
          },
          body: JSON.stringify({
            identifier: cleanId,
            password: rawPassword,
            portal: portal === 'director' ? 'staff' : portal,
            appMode,
            appPlatform,
          }),
        });
        data = await res.json();
      } catch {
        const msg = "Aloqa uzildi, internetni tekshirib qayta urinib ko'ring";
        if (isObjectCall) throw new Error(msg);
        return { ok: false, error: msg };
      }

      if (!res.ok || !data?.ok) {
        const msg = data?.error || "ID raqami yoki parol noto'g'ri. Qayta urinib ko'ring.";
        if (isObjectCall) throw new Error(msg);
        return { ok: false, error: msg };
      }

      const accessToken = data.accessToken;
      const refreshToken = data.refreshToken || '';
      const authUser = normalizeAuthUser({
        ...data.user,
        redirectPath: data.redirectPath || data.user?.redirectPath,
      });

      // Enforce build-time portal lock for dedicated native apps (Student / Teacher / Director)
      const effectiveRole = String(authUser.dbRole || '').toLowerCase();
      if (APP_PORTAL_LOCK === 'student' && effectiveRole !== 'student') {
        const msg = "Bu ilova faqat o'quvchilar uchun. O'qituvchi yoki rahbariyat ilovasidan kiring.";
        if (isObjectCall) throw new Error(msg);
        return { ok: false, error: msg };
      }
      if (APP_PORTAL_LOCK === 'teacher' && effectiveRole === 'student') {
        const msg = "Bu ilova o'qituvchilar uchun. O'quvchilar ilovasidan kiring.";
        if (isObjectCall) throw new Error(msg);
        return { ok: false, error: msg };
      }
      if (APP_PORTAL_LOCK === 'parent' && effectiveRole !== 'parent') {
        const msg = 'Bu ilova faqat ota-onalar uchun.';
        if (isObjectCall) throw new Error(msg);
        return { ok: false, error: msg };
      }
      if (APP_PORTAL_LOCK === 'director' && !['director', 'admin', 'super_admin', 'owner'].includes(effectiveRole)) {
        const msg = 'Bu ilova faqat rahbariyat (Direktor / Admin) uchun.';
        if (isObjectCall) throw new Error(msg);
        return { ok: false, error: msg };
      }

      const redirectPath =
        effectiveRole === 'director'
          ? '/director/dashboard'
          : effectiveRole === 'parent'
            ? '/parent/home'
            : data.redirectPath || authUser.redirectPath || getDefaultHomeRoute(authUser);
      const rtJwt = data.realtimeJwt || data.supabaseAccessToken || '';
      if (rtJwt) {
        socketService.setRealtimeAuthToken(rtJwt);
      }

      localStorage.setItem(TOKEN_STORAGE_KEY, accessToken);
      if (refreshToken) {
        localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, refreshToken);
      }
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(authUser));
      setToken(accessToken);
      setUser(authUser);

      return { ok: true, user: authUser, redirectPath };
    },
    []
  );

  const register = useCallback(
    async (payload: {
      fullName: string;
      phone: string;
      password: string;
      role?: 'main_teacher' | 'support_teacher';
      branch?: string;
    }): Promise<{ ok: boolean; assignedId?: string; error?: string; user?: AuthUser }> => {
      const fullName = String(payload.fullName || '').trim();
      const phone = String(payload.phone || '').trim();
      const password = String(payload.password || '');

      if (fullName.length < 3) {
        throw new Error("To'liq ism-familiyangizni kiriting");
      }
      if (phone.replace(/\D/g, '').length < 9) {
        throw new Error("To'g'ri telefon raqamini kiriting");
      }
      if (password.length < 6) {
        throw new Error("Parol kamida 6 ta belgidan iborat bo'lishi kerak");
      }

      let res: Response;
      let data: any;
      try {
        const appMode = detectClientAppMode();
        res = await fetch(resolveApiUrl('/api/auth/register'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-App-Mode': appMode,
          },
          body: JSON.stringify({
            fullName,
            phone,
            password,
            role: payload.role || 'main_teacher',
            branch: payload.branch || 'Asosiy filial',
            appMode,
          }),
        });
        data = await res.json();
      } catch {
        throw new Error("Tarmoq xatoligi yuz berdi. Qayta urinib ko'ring.");
      }

      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || data?.message || "Ro'yxatdan o'tib bo'lmadi. Qayta urinib ko'ring.");
      }

      const accessToken = data.accessToken;
      const refreshToken = data.refreshToken || '';
      const authUser = normalizeAuthUser(data.user);
      const assignedId = String(data.assignedId || authUser.id || '').trim();
      const rtJwt = data.realtimeJwt || data.supabaseAccessToken || '';
      if (rtJwt) {
        socketService.setRealtimeAuthToken(rtJwt);
      }

      localStorage.setItem(TOKEN_STORAGE_KEY, accessToken);
      if (refreshToken) {
        localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, refreshToken);
      }
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(authUser));
      setToken(accessToken);
      setUser(authUser);

      return { ok: true, assignedId, user: authUser };
    },
    []
  );

  const logout = useCallback(async () => {
    const currentToken = localStorage.getItem(TOKEN_STORAGE_KEY);
    const appMode = detectClientAppMode();
    if (currentToken) {
      try {
        await fetch(resolveApiUrl('/api/auth/logout'), {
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
    socketService.setRealtimeAuthToken(null);
    // Keep permanently saved textbooks in IndexedDB across logouts; clear RAM only
    void clearAllSessionCachedPdfs({ includePersistent: false });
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
        register,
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
