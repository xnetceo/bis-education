import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import type { User, UserRole, AuthState, LoginCredentials } from '../../shared/types';
import { api } from '../../services/api';

const DEMO_USERS: Array<User & { password: string }> = [
    {
        id: '1001',
        name: 'Javohir Abdurasulov',
        phone: '+998 90 123 45 67',
        role: 'staff',
        email: 'javohir@bis-school.uz',
        avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=160&auto=format&fit=crop&q=80',
        createdAt: '2024-01-01T00:00:00.000Z',
        password: 'bis2024',
    },
    {
        id: '1002',
        name: 'Aziza Karimova',
        phone: '+998 90 234 56 78',
        role: 'staff',
        email: 'aziza@bis-school.uz',
        avatar: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=160&auto=format&fit=crop&q=80',
        createdAt: '2024-01-01T00:00:00.000Z',
        password: 'bis2024',
    },
    {
        id: '1003',
        name: 'Admin CEO',
        phone: '1003',
        role: 'admin',
        email: 'admin@bis-school.uz',
        createdAt: '2024-01-01T00:00:00.000Z',
        password: 'admin123',
    },
    {
        id: 'admin',
        name: 'Admin CEO',
        phone: '1003',
        role: 'admin',
        email: 'admin@bis-school.uz',
        createdAt: '2024-01-01T00:00:00.000Z',
        password: 'bis2024admin',
    },
    {
        id: '1004',
        name: 'Resepshn',
        phone: '1004',
        role: 'staff',
        createdAt: '2024-01-01T00:00:00.000Z',
        password: 'bis2024',
    },
    {
        id: '2001',
        name: 'Sardor Aliyev',
        phone: '+998 90 456 78 90',
        role: 'student',
        createdAt: '2024-01-01T00:00:00.000Z',
        password: 'student123',
    },
    {
        id: '2002',
        name: 'Malika Toshmatova',
        phone: '+998 97 888 99 11',
        role: 'student',
        createdAt: '2024-01-01T00:00:00.000Z',
        password: 'student123',
    },
];

interface AuthContextType extends AuthState {
    currentProfile: User | null;
    currentRole: UserRole | null;
    login: (credentials: LoginCredentials) => Promise<void>;
    quickDemoLogin: (role?: UserRole) => void;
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

    const initializeAuth = useCallback(async () => {
        const storedUser = localStorage.getItem('user');
        const accessToken = localStorage.getItem('accessToken');
        const refreshToken = localStorage.getItem('refreshToken');

        if (storedUser && accessToken && refreshToken) {
            try {
                const user = JSON.parse(storedUser);
                setState({
                    user,
                    role: user.role,
                    isAuthenticated: true,
                    isLoading: false,
                    accessToken,
                    refreshToken,
                });
                return;
            } catch {
                clearAuth();
                return;
            }
        }
        setState(prev => ({ ...prev, isLoading: false }));
    }, [clearAuth]);

    useEffect(() => {
        initializeAuth();
    }, [initializeAuth]);

    const persistSession = (user: User, accessToken: string, refreshToken: string) => {
        localStorage.setItem('user', JSON.stringify(user));
        localStorage.setItem('accessToken', accessToken);
        localStorage.setItem('refreshToken', refreshToken);
        setState({
            user,
            role: user.role,
            isAuthenticated: true,
            isLoading: false,
            accessToken,
            refreshToken,
        });
    };

    const login = async (credentials: LoginCredentials) => {
        setState(prev => ({ ...prev, isLoading: true }));
        try {
            const { user, accessToken, refreshToken } = await api.login(credentials);
            persistSession(user, accessToken, refreshToken);
        } catch (error: any) {
            // If backend server (:4000) is offline, allow verified demo credentials cleanly
            const isNetworkOffline = !error?.response;
            if (isNetworkOffline) {
                const matched = DEMO_USERS.find(
                    (u) =>
                        u.id === credentials.identifier &&
                        u.password === credentials.password &&
                        u.role === credentials.role
                );
                if (matched) {
                    const { password: _pw, ...safeUser } = matched;
                    persistSession(
                        safeUser,
                        `demo-access-${safeUser.id}`,
                        `demo-refresh-${safeUser.id}`
                    );
                    return;
                }
            }
            setState(prev => ({ ...prev, isLoading: false }));
            throw error;
        }
    };

    const quickDemoLogin = useCallback((targetRole: UserRole = 'staff') => {
        const matched = DEMO_USERS.find((u) => u.role === targetRole) || DEMO_USERS[0];
        const { password: _pw, ...safeUser } = matched;
        persistSession(safeUser, `demo-access-${safeUser.id}`, `demo-refresh-${safeUser.id}`);
    }, []);

    const updateProfile = useCallback((patch: Partial<User>) => {
        setState((prev) => {
            if (!prev.user) return prev;
            const updated = { ...prev.user, ...patch };
            localStorage.setItem('user', JSON.stringify(updated));
            return { ...prev, user: updated };
        });
    }, []);

    const logout = async () => {
        setState(prev => ({ ...prev, isLoading: true }));
        try {
            if (state.accessToken && !state.accessToken.startsWith('demo-')) {
                await api.logout();
            }
        } catch {
            // Ignore network error on logout
        } finally {
            clearAuth();
        }
    };

    const refreshUser = async () => {
        if (state.accessToken?.startsWith('demo-')) return;
        try {
            const user = await api.getMe();
            localStorage.setItem('user', JSON.stringify(user));
            setState(prev => ({ ...prev, user, role: user.role }));
        } catch {
            clearAuth();
        }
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
                quickDemoLogin,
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
