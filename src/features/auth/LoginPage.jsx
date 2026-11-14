import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { Eye, EyeOff, Loader2, AlertCircle, ArrowLeft, Shield, Key, Users, Crown, X } from 'lucide-react';

const ROLE_ICONS = {
    staff: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-7 h-7">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M7 8h.01" />
            <path d="M7 12h.01" />
            <path d="M7 16h.01" />
            <path d="M11 8h6" />
            <path d="M11 12h6" />
            <path d="M11 16h6" />
        </svg>
    ),
    student: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-7 h-7">
            <path d="M2 3l10 4 10-4" />
            <path d="M22 7v6" />
            <path d="M6 7v6a6 6 0 0 0 12 0V7" />
        </svg>
    )
};

const ROLE_INFO = {
    staff: {
        title: 'Xodim / Ustoz',
        desc: 'O\'qituvchi kabineti, guruhlar, jurnal, to\'lovlar',
        badge: 'BIS Staff',
        icon: Users,
        gradient: 'from-indigo-500 to-purple-600'
    },
    student: {
        title: 'O\'quvchi',
        desc: 'Dars jadvali, vazifalar, reyting, to\'lovlar',
        badge: 'BIS Student',
        icon: Users,
        gradient: 'from-indigo-500 to-purple-600'
    }
};

export default function LoginPage() {
    const { login } = useAuth();
    const navigate = useNavigate();
    const [selectedRole, setSelectedRole] = useState(null);
    const [identifier, setIdentifier] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
    const [showAdminPanel, setShowAdminPanel] = useState(false);
    const [adminPassword, setAdminPassword] = useState('');

    const handleRoleSelect = (role) => {
        setSelectedRole(role);
        setError('');
    };

    const handleBack = () => {
        setSelectedRole(null);
        setError('');
        setPassword('');
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');

        if (!identifier.trim() || !password.trim()) {
            setError('ID raqami va parolni kiriting');
            return;
        }

        setIsLoading(true);

        try {
            await new Promise(r => setTimeout(r, 300));
            await login({
                identifier: identifier.trim(),
                password: password.trim(),
                role: selectedRole
            });
            navigate('/app/home');
        } catch (err) {
            setError(err?.response?.data?.message || 'ID raqami yoki parol noto\'g\'ri. Qayta urinib ko\'ring.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleAdminLogin = async (e) => {
        e.preventDefault();
        setError('');
        if (adminPassword === 'bis2024admin' || adminPassword === 'admin123') {
            setIsLoading(true);
            try {
                await login({
                    identifier: adminPassword === 'admin123' ? '1003' : 'admin',
                    password: adminPassword,
                    role: 'admin'
                });
                setShowAdminPanel(false);
                navigate('/app/home');
            } catch (err) {
                setError(err?.response?.data?.message || 'Admin kirishda xatolik yuz berdi');
            } finally {
                setIsLoading(false);
            }
        } else {
            setError('Admin paroli noto\'g\'ri');
        }
    };

    return (
        <div className="min-h-screen w-full flex items-center justify-center p-4 bg-bg-primary relative">
            <div className="dot-pattern" aria-hidden="true" />

            {/* Admin Panel Trigger - hidden combo */}
            <div className="fixed bottom-4 right-4 z-50">
                <button
                    onClick={() => setShowAdminPanel(true)}
                    className="text-text-muted/30 hover:text-text-muted/60 transition-colors text-xs"
                    title="Admin panel"
                >
                    <Shield className="w-5 h-5" />
                </button>
            </div>

            <div className="w-full max-w-md relative z-10">
                {/* Brand Header - BIS + English School */}
                <div className="flex items-center justify-center gap-3 mb-8">
                    <div className="flex items-center gap-3">
                        <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-accent-primary to-accent-secondary flex items-center justify-center font-extrabold text-white text-2xl tracking-wider shadow-lg shadow-accent-primary/40">
                            BIS
                        </div>
                        <div className="text-left">
                            <div className="text-xl font-extrabold text-text-primary tracking-tight">BIS</div>
                            <div className="text-xs text-text-muted">English School</div>
                        </div>
                    </div>
                </div>

                {/* Main Card */}
                <div className="glass-strong rounded-3xl p-8 shadow-2xl animate-scaleIn">
                    {/* STEP 1: Role Selection */}
                    {!selectedRole && !showAdminPanel ? (
                        <div className="space-y-6 animate-fadeIn">
                            <div className="text-center">
                                <h1 className="text-2xl font-extrabold text-text-primary tracking-tight">Profilni tanlang</h1>
                                <p className="text-sm text-text-muted mt-1">Davom etish uchun rolingizni belgilang</p>
                            </div>

                            <div className="space-y-4">
                                {['staff', 'student'].map((role) => {
                                    const info = ROLE_INFO[role];
                                    const IconComp = info.icon;
                                    return (
                                        <button
                                            key={role}
                                            type="button"
                                            onClick={() => handleRoleSelect(role)}
                                            className="relative group w-full p-5 rounded-2xl border-2 transition-all duration-300 flex items-center gap-4 overflow-hidden
                        border-border-primary bg-bg-card hover:border-accent-primary/50 hover:bg-accent-primary/5 hover:shadow-xl hover:shadow-accent-primary/10 hover:-translate-y-1"
                                        >
                                            {/* Gradient border glow on hover */}
                                            <div className="absolute inset-0 rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-300 bg-gradient-to-r from-accent-primary/10 via-transparent to-accent-secondary/10 pointer-events-none" />

                                            <div className={`relative w-14 h-14 rounded-xl flex items-center justify-center group-hover:scale-110 transition-transform duration-300 bg-gradient-to-br ${info.gradient} text-white`}>
                                                <IconComp className="w-7 h-7" />
                                            </div>

                                            <div className="relative flex-1 text-left">
                                                <div className="font-semibold text-text-primary">{info.title}</div>
                                                <div className="text-sm text-text-muted mt-0.5">{info.desc}</div>
                                            </div>

                                            <span className={`relative px-3 py-1 rounded-full text-xs font-bold bg-gradient-to-r ${info.gradient} text-white opacity-0 group-hover:opacity-100 transition-opacity`}>
                                                {info.badge}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>

                            <p className="text-center text-xs text-text-muted">
                                Faqat admin tomonidan kiritilgan ID va parol bilan kirish mumkin
                            </p>
                        </div>
                    ) : showAdminPanel ? (
                        /* ADMIN PANEL */
                        <div className="space-y-6 animate-fadeIn">
                            <div className="flex items-center justify-between">
                                <button
                                    type="button"
                                    onClick={() => { setShowAdminPanel(false); setError(''); setAdminPassword(''); }}
                                    className="inline-flex items-center gap-1.5 text-sm text-text-muted hover:text-text-primary transition-colors"
                                >
                                    <ArrowLeft className="w-4 h-4" />
                                    <span>Orqaga</span>
                                </button>
                                <span className="px-3 py-1 rounded-full text-xs font-bold bg-gradient-to-r from-amber-500 to-orange-600 text-white">
                                    CEO / Admin Panel
                                </span>
                            </div>

                            <div className="text-center">
                                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center mx-auto mb-4 shadow-lg shadow-amber-500/30">
                                    <Crown className="w-7 h-7 text-white" />
                                </div>
                                <h2 className="text-xl font-extrabold text-text-primary">Admin Kirish</h2>
                                <p className="text-sm text-text-muted mt-1">Barcha foydalanuvchilar parollarini ko'rish uchun parolni kiriting</p>
                            </div>

                            {error && (
                                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm flex items-center gap-2 animate-slideDown">
                                    <AlertCircle className="w-4 h-4 shrink-0" />
                                    <span>{error}</span>
                                </div>
                            )}

                            <form onSubmit={handleAdminLogin} className="space-y-4">
                                <div>
                                    <label className="block text-sm font-medium text-text-secondary mb-2">Admin Paroli</label>
                                    <div className="relative">
                                        <input
                                            type="password"
                                            value={adminPassword}
                                            onChange={(e) => setAdminPassword(e.target.value)}
                                            placeholder="Admin parolini kiriting"
                                            className="input-field input-field-with-icon pr-12"
                                            autoComplete="current-password"
                                            autoFocus
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowAdminPanel(false)}
                                            className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary transition-colors"
                                        >
                                            <X className="w-4 h-4" />
                                        </button>
                                    </div>
                                </div>

                                <button
                                    type="submit"
                                    disabled={isLoading}
                                    className="w-full btn-primary py-3 justify-center gap-2"
                                >
                                    {isLoading ? (
                                        <>
                                            <Loader2 className="w-5 h-5 animate-spin" />
                                            <span>Tekshirilmoqda...</span>
                                        </>
                                    ) : (
                                        <>
                                            <Key className="w-5 h-5" />
                                            <span>Kirish</span>
                                        </>
                                    )}
                                </button>
                            </form>

                            <p className="text-center text-xs text-text-muted">
                                Parol: <span className="font-mono text-accent-primary">bis2024admin</span>
                            </p>
                        </div>
                    ) : (
                        /* STEP 2: Credentials Form */
                        <form onSubmit={handleSubmit} className="space-y-5 animate-slideUp">
                            <div className="flex items-center justify-between">
                                <button
                                    type="button"
                                    onClick={handleBack}
                                    className="inline-flex items-center gap-1.5 text-sm text-text-muted hover:text-text-primary transition-colors"
                                >
                                    <ArrowLeft className="w-4 h-4" />
                                    <span>Orqaga</span>
                                </button>
                                <span className="px-3 py-1 rounded-full text-xs font-medium bg-accent-primary/15 text-accent-primary border border-accent-primary/30">
                                    {selectedRole === 'staff' ? 'Xodim' : 'O\'quvchi'}
                                </span>
                            </div>

                            <div className="text-center">
                                <h2 className="text-xl font-extrabold text-text-primary">Hisobga kirish</h2>
                                <p className="text-sm text-text-muted mt-1">ID raqamingiz va parolingizni kiriting</p>
                            </div>

                            {error && (
                                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm flex items-center gap-2 animate-slideDown">
                                    <AlertCircle className="w-4 h-4 shrink-0" />
                                    <span>{error}</span>
                                </div>
                            )}

                            <div className="space-y-4">
                                <div>
                                    <label className="block text-sm font-medium text-text-secondary mb-2">
                                        {selectedRole === 'staff' ? 'Xodim ID raqami' : 'Talaba ID raqami'}
                                    </label>
                                    <div className="relative">
                                        <input
                                            type="text"
                                            value={identifier}
                                            onChange={(e) => setIdentifier(e.target.value.replace(/\D/g, ''))}
                                            placeholder={selectedRole === 'staff' ? 'Masalan: 1001' : 'Masalan: 2001'}
                                            className="input-field input-field-with-icon"
                                            disabled={isLoading}
                                            autoFocus
                                            inputMode="numeric"
                                            maxLength={5}
                                        />
                                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted">
                                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                {selectedRole === 'staff' ? (
                                                    <>
                                                        <rect x="3" y="4" width="18" height="16" rx="2" />
                                                        <path d="M7 8h.01" />
                                                        <path d="M7 12h.01" />
                                                        <path d="M7 16h.01" />
                                                        <path d="M11 8h6" />
                                                        <path d="M11 12h6" />
                                                        <path d="M11 16h6" />
                                                    </>
                                                ) : (
                                                    <>
                                                        <path d="M2 3l10 4 10-4" />
                                                        <path d="M22 7v6" />
                                                        <path d="M6 7v6a6 6 0 0 0 12 0V7" />
                                                    </>
                                                )}
                                            </svg>
                                        </span>
                                    </div>
                                </div>

                                <div>
                                    <div className="flex items-center justify-between mb-1">
                                        <label className="text-sm font-medium text-text-secondary">Parol</label>
                                        <button
                                            type="button"
                                            onClick={() => setShowPassword(!showPassword)}
                                            className="text-sm text-accent-primary hover:underline"
                                        >
                                            {showPassword ? 'Yashirish' : 'Ko\'rsatish'}
                                        </button>
                                    </div>
                                    <div className="relative">
                                        <input
                                            type={showPassword ? 'text' : 'password'}
                                            value={password}
                                            onChange={(e) => setPassword(e.target.value)}
                                            placeholder="Parolingizni kiriting"
                                            className="input-field input-field-with-icon pr-12"
                                            disabled={isLoading}
                                            autoComplete="current-password"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowPassword(!showPassword)}
                                            className="absolute right-4 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary transition-colors"
                                        >
                                            {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                                        </button>
                                    </div>
                                </div>
                            </div>

                            <button
                                type="submit"
                                disabled={isLoading}
                                className="w-full btn-primary py-3.5 justify-center gap-2 mt-2"
                            >
                                {isLoading ? (
                                    <>
                                        <Loader2 className="w-5 h-5 animate-spin" />
                                        <span>Kirish...</span>
                                    </>
                                ) : (
                                    <>
                                        <span>Kirish</span>
                                        <ArrowLeft className="w-5 h-5 rotate-180" />
                                    </>
                                )}
                            </button>
                        </form>
                    )}

                    <div className="mt-8 pt-6 border-t border-border-primary text-center">
                        <p className="text-xs text-text-muted">
                            BIS English School &copy; {new Date().getFullYear()}
                        </p>
                    </div>
                </div>
            </div>
        </div>
    );
}