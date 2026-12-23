import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  MessageSquare,
  X,
} from 'lucide-react';
import { useAuth, getDefaultHomeRoute } from './AuthContext';
import { useI18n } from '../../shared/i18n/I18nContext';
import BlueLogo from '../../shared/components/ui/BlueLogo';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import {
  formatUzPhoneInput,
  isValidStrictUzPhone,
  normalizeStrictUzPhone,
} from '../../shared/utils/validation';

export default function LoginPage({ portal = 'staff' }) {
  const lockedBuildPortal = String(import.meta.env.VITE_APP_PORTAL || '').trim().toLowerCase();
  const isDirectorLogin = portal === 'director' || lockedBuildPortal === 'director';
  const isParentLogin = portal === 'parent' || lockedBuildPortal === 'parent';
  const effectiveDefaultPortal = isDirectorLogin
    ? 'director'
    : isParentLogin
      ? 'parent'
      : lockedBuildPortal === 'student'
        ? 'student'
        : lockedBuildPortal === 'teacher'
          ? 'staff'
          : portal === 'student'
            ? 'student'
            : 'staff';
  const [activePortal, setActivePortal] = useState(effectiveDefaultPortal);
  const { login, isAuthenticated, user } = useAuth();
  const { lang, setLang, languages, t } = useI18n();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({ identifier: '', password: '' });
  const [loading, setLoading] = useState(false);

  // Real Reception message drawer/modal state (POST /api/public/inquiries)
  const [msgOpen, setMsgOpen] = useState(false);
  const [msgForm, setMsgForm] = useState({
    fullName: '',
    phone: '+998 ',
    note: '',
    website: '', // honeypot
  });
  const [msgSending, setMsgSending] = useState(false);
  const [msgError, setMsgError] = useState('');
  const [msgSent, setMsgSent] = useState(false);

  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langMenuRef = useRef(null);

  useEffect(() => {
    if (isDirectorLogin) setActivePortal('director');
    else if (isParentLogin) setActivePortal('parent');
    else if (lockedBuildPortal === 'student') setActivePortal('student');
    else if (lockedBuildPortal === 'teacher') setActivePortal('staff');
    else setActivePortal(portal === 'student' ? 'student' : 'staff');
  }, [portal, isDirectorLogin, isParentLogin, lockedBuildPortal]);

  useEffect(() => {
    if (isAuthenticated && user) {
      navigate(getDefaultHomeRoute(user), { replace: true });
    }
  }, [isAuthenticated, user, navigate]);

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (langMenuRef.current && !langMenuRef.current.contains(event.target)) {
        setLangMenuOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setMsgOpen(false);
        setLangMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    const cleanId = identifier.trim();
    const cleanPassword = password.trim();
    const nextFieldErrors = { identifier: '', password: '' };

    const cleanDigits = cleanId.replace(/\D/g, '');
    if (!cleanId) {
      nextFieldErrors.identifier = t('ID yoki telefon raqamni kiriting');
    } else if (cleanDigits.length < 7 && (cleanId.length < 3 || /\s/.test(cleanId))) {
      nextFieldErrors.identifier = t("ID yoki telefon raqam noto'g'ri formatda");
    }

    if (!cleanPassword) {
      nextFieldErrors.password = t('Parolni kiriting');
    } else if (cleanPassword.length < 4) {
      nextFieldErrors.password = t("Parol kamida 4 belgidan iborat bo'lsin");
    }

    if (nextFieldErrors.identifier || nextFieldErrors.password) {
      setFieldErrors(nextFieldErrors);
      setError('');
      return;
    }

    setFieldErrors({ identifier: '', password: '' });
    setError('');
    setLoading(true);
    try {
      const result = await login({
        identifier: cleanDigits.length >= 9 && /^[\d+\s\-()]+$/.test(cleanId) ? cleanDigits : cleanId,
        password,
        portal: activePortal === 'director' ? 'staff' : activePortal,
      });
      if (result?.ok) {
        const dest = result.redirectPath || getDefaultHomeRoute(result.user);
        navigate(dest, { replace: true });
      } else {
        const errMsg = t(result?.error || "ID raqami yoki parol noto'g'ri.");
        setError(errMsg);
        setFieldErrors({ identifier: ' ', password: ' ' });
      }
    } catch (err) {
      const errMsg = t(err?.message || "ID raqami yoki parol noto'g'ri.");
      setError(errMsg);
      setFieldErrors({ identifier: ' ', password: ' ' });
    } finally {
      setLoading(false);
    }
  };

  const openReceptionModal = () => {
    setMsgError('');
    setMsgSent(false);
    setMsgOpen(true);
  };

  const handleReceptionSubmit = async (e) => {
    e.preventDefault();
    const fullName = msgForm.fullName.trim();
    const phone = msgForm.phone.trim();
    const note = msgForm.note.trim();

    if (fullName.length < 2) {
      setMsgError('Ismingizni kiriting.');
      return;
    }
    if (!isValidStrictUzPhone(phone)) {
      setMsgError("Telefon raqami +998 bilan boshlanib, 9 ta raqamdan iborat bo'lsin.");
      return;
    }
    if (note.length < 3) {
      setMsgError('Qisqacha xabar matnini yozing.');
      return;
    }

    setMsgError('');
    setMsgSending(true);
    try {
      const resp = await fetch(resolveApiUrl('/api/public/inquiries'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          phone: normalizeStrictUzPhone(phone),
          centerName: 'Kirish sahifasi',
          note,
          website: msgForm.website,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || data?.ok === false) {
        setMsgError(data?.error || "Xabarni yuborib bo'lmadi. Qayta urinib ko'ring.");
        return;
      }
      setMsgSent(true);
      setMsgForm({ fullName: '', phone: '+998 ', note: '', website: '' });
    } catch {
      setMsgError("Server bilan aloqa o'rnatilmadi.");
    } finally {
      setMsgSending(false);
    }
  };

  const currentLangOption =
    languages.find((item) => item.id === lang) || languages[0];

  return (
    <div
      className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-12 bg-[#F4F6FA] text-[#0F172A]"
      data-testid="login-page"
      data-portal={activePortal}
      style={{ fontFamily: "'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif" }}
    >
      {/* Left Brand Column — Deep Architectural Matte Slate (#090D16) */}
      <aside
        className="hidden lg:flex lg:col-span-5 xl:col-span-5 flex-col justify-between bg-[#090D16] text-white px-12 xl:px-16 py-12 relative overflow-hidden border-r border-white/[0.08]"
        aria-label="Blue"
      >
        {/* Subtle hairline architectural grid (zero glow, zero blur) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.035) 1px, transparent 1px)',
            backgroundSize: '64px 64px',
          }}
        />

        <div className="relative z-10">
          <BlueLogo size={32} textSize={21} tone="light" />
        </div>

        <div className="relative z-10 max-w-sm">
          <h2
            className="text-[36px] xl:text-[42px] font-semibold tracking-[-0.035em] leading-[1.1] text-[#F8FAFC]"
          >
            Blue
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-[#94A3B8]">
            Ta&apos;lim jarayoni, moliya va aloqa uchun yagona ichki tizim.
          </p>
        </div>

        <div className="relative z-10 flex items-center justify-between text-[12px] text-[#94A3B8] border-t border-white/[0.08] pt-6">
          <span>© 2026 Blue</span>
          <span>Toshkent</span>
        </div>
      </aside>

      {/* Right Authentication Canvas (#F4F6FA) */}
      <main className="lg:col-span-7 xl:col-span-7 flex flex-col justify-between min-h-screen px-5 sm:px-8 py-8 sm:py-10">
        {/* Top bar (Mobile logo + subtle language menu) */}
        <div className="w-full max-w-[440px] lg:max-w-none mx-auto flex items-center justify-between">
          <div className="lg:hidden">
            <BlueLogo size={28} textSize={19} tone="dark" />
          </div>
          <div className="hidden lg:block" />

          <div className="relative" ref={langMenuRef}>
            <button
              type="button"
              id="btnLoginLanguage"
              onClick={() => setLangMenuOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={langMenuOpen}
              aria-label="Til"
              className="h-8 px-2.5 rounded-md border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[12px] font-semibold text-[#334155] transition-colors cursor-pointer"
            >
              <span data-no-translate="true">{currentLangOption.shortLabel}</span>
            </button>

            {langMenuOpen && (
              <div
                className="absolute right-0 mt-1.5 w-36 rounded-lg border border-[#E2E8F0] bg-white py-1 z-30"
                style={{ boxShadow: '0 8px 24px -8px rgba(15,23,42,0.14)' }}
                role="menu"
                aria-label="Ilova tili"
                data-no-translate="true"
              >
                {languages.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={lang === option.id}
                    onClick={() => {
                      setLang(option.id);
                      setLangMenuOpen(false);
                    }}
                    className={`w-full px-3 py-1.5 text-left text-[13px] flex items-center justify-between cursor-pointer transition-colors ${
                      lang === option.id
                        ? 'bg-[#F1F5F9] text-[#0F172A] font-semibold'
                        : 'text-[#475569] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <span>{option.nativeLabel}</span>
                    <span className="text-[11px] text-[#64748B]">{option.shortLabel}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Crisp Matte White Auth Card */}
        <div className="w-full max-w-[408px] mx-auto my-8">
          <section
            className="bg-white border border-[#E2E8F0] rounded-2xl p-7 sm:p-8"
            style={{
              boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 12px 32px -16px rgba(15,23,42,0.09)',
            }}
            aria-label="Tizimga kirish"
          >
            <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-[#0F172A]">
              {isDirectorLogin
                ? 'Rahbariyat kirishi'
                : lockedBuildPortal === 'student'
                  ? "O'quvchi kirishi"
                  : lockedBuildPortal === 'teacher'
                    ? "O'qituvchilar kirishi"
                    : 'Kirish'}
            </h1>

            {/* Connected Segmented Portal Switcher (hidden on locked dedicated apps & director portal) */}
            {!isDirectorLogin && !lockedBuildPortal && (
            <div
              role="tablist"
              aria-label="Hisob turi"
              className="mt-5 grid grid-cols-2 p-1 rounded-lg bg-[#F1F5F9] border border-[#E2E8F0]"
            >
              <button
                type="button"
                role="tab"
                id="btnSelectStaffPortal"
                aria-selected={activePortal === 'staff'}
                onClick={() => {
                  setActivePortal('staff');
                  setError('');
                  setFieldErrors({ identifier: '', password: '' });
                }}
                className={`h-8 rounded-md text-[13px] font-medium transition-colors cursor-pointer ${
                  activePortal === 'staff'
                    ? 'bg-white text-[#0F172A] border border-[#E2E8F0]'
                    : 'text-[#475569] hover:text-[#0F172A] border border-transparent'
                }`}
              >
                O&apos;qituvchilar
              </button>
              <button
                type="button"
                role="tab"
                id="btnSelectStudentPortal"
                aria-selected={activePortal === 'student'}
                onClick={() => {
                  setActivePortal('student');
                  setError('');
                  setFieldErrors({ identifier: '', password: '' });
                }}
                className={`h-8 rounded-md text-[13px] font-medium transition-colors cursor-pointer ${
                  activePortal === 'student'
                    ? 'bg-white text-[#0F172A] border border-[#E2E8F0]'
                    : 'text-[#475569] hover:text-[#0F172A] border border-transparent'
                }`}
              >
                O&apos;quvchi
              </button>
            </div>
            )}

            <form onSubmit={handleLoginSubmit} noValidate className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="teacherIdInput"
                  className="block text-[13px] font-medium text-[#334155] mb-1.5"
                >
                  ID yoki telefon raqam
                </label>
                <input
                  id="teacherIdInput"
                  name="identifier"
                  type="text"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => {
                    setIdentifier(e.target.value);
                    if (fieldErrors.identifier || error) {
                      setFieldErrors((prev) => ({ ...prev, identifier: '' }));
                      setError('');
                    }
                  }}
                  placeholder={activePortal === 'student' ? 'S-101 yoki +998 90 123 45 67' : 'T-01 yoki +998 90 123 45 67'}
                  aria-invalid={Boolean(fieldErrors.identifier)}
                  disabled={loading}
                  className={`w-full h-11 px-3.5 rounded-lg bg-white text-[14px] text-[#0F172A] placeholder:text-[#94A3B8] outline-none transition-colors tabular-nums border ${
                    fieldErrors.identifier
                      ? 'border-[#DC2626] focus:border-[#DC2626]'
                      : 'border-[#CBD5E1] hover:border-[#94A3B8] focus:border-[#0F172A]'
                  }`}
                />
                {fieldErrors.identifier.trim() && (
                  <p className="mt-1.5 text-[12px] font-medium text-[#B91C1C]">
                    {fieldErrors.identifier}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="teacherPasswordInput"
                  className="block text-[13px] font-medium text-[#334155] mb-1.5"
                >
                  Parol
                </label>
                <div className="relative">
                  <input
                    id="teacherPasswordInput"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (fieldErrors.password || error) {
                        setFieldErrors((prev) => ({ ...prev, password: '' }));
                        setError('');
                      }
                    }}
                    placeholder="••••••••"
                    aria-invalid={Boolean(fieldErrors.password)}
                    disabled={loading}
                    className={`w-full h-11 pl-3.5 pr-11 rounded-lg bg-white text-[14px] text-[#0F172A] placeholder:text-[#94A3B8] outline-none transition-colors border ${
                      fieldErrors.password
                        ? 'border-[#DC2626] focus:border-[#DC2626]'
                        : 'border-[#CBD5E1] hover:border-[#94A3B8] focus:border-[#0F172A]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Parolni yashirish' : "Parolni ko'rsatish"}
                    tabIndex={-1}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md flex items-center justify-center text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff size={16} strokeWidth={1.75} />
                    ) : (
                      <Eye size={16} strokeWidth={1.75} />
                    )}
                  </button>
                </div>
                {fieldErrors.password.trim() && (
                  <p className="mt-1.5 text-[12px] font-medium text-[#B91C1C]">
                    {fieldErrors.password}
                  </p>
                )}
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-[13px] font-medium text-[#991B1B]"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                id="btnSubmitLogin"
                disabled={loading}
                className="w-full h-11 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-60 text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 size={16} strokeWidth={2} className="animate-spin" />
                    <span>Tekshirilmoqda...</span>
                  </>
                ) : (
                  <>
                    <span>Kirish</span>
                    <ArrowRight size={15} strokeWidth={2} />
                  </>
                )}
              </button>
            </form>

            <div className="mt-6 pt-5 border-t border-[#E2E8F0]">
              <button
                type="button"
                id="btnLoginHelp"
                onClick={openReceptionModal}
                className="w-full h-10 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] hover:border-[#94A3B8] text-[#0F172A] text-[13px] font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <MessageSquare size={15} strokeWidth={1.75} className="text-[#475569]" />
                <span>Receptionga xabar yuborish</span>
              </button>
            </div>
          </section>
        </div>

        {/* Minimal Footer */}
        <footer className="w-full max-w-[408px] lg:max-w-none mx-auto text-center lg:text-right text-[12px] text-[#64748B]">
          © 2026 Blue
        </footer>
      </main>

      {/* Reception Message Modal — Wired to real POST /api/public/inquiries */}
      {msgOpen && (
        <div
          className="fixed inset-0 z-[500] bg-[#090D16]/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Receptionga xabar yuborish"
          onClick={(e) => {
            if (e.target === e.currentTarget && !msgSending) setMsgOpen(false);
          }}
        >
          <div
            className="w-full max-w-[420px] rounded-2xl bg-white border border-[#E2E8F0] overflow-hidden text-[#0F172A]"
            style={{ boxShadow: '0 24px 64px -16px rgba(9,13,22,0.32)' }}
          >
            <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
              <h2 className="text-[16px] font-semibold tracking-[-0.015em]">
                Receptionga xabar yuborish
              </h2>
              <button
                type="button"
                onClick={() => setMsgOpen(false)}
                aria-label="Yopish"
                className="w-8 h-8 rounded-md flex items-center justify-center text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
              >
                <X size={16} strokeWidth={2} />
              </button>
            </div>

            {msgSent ? (
              <div className="p-6 space-y-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 size={20} className="text-[#15803D] shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[14px] font-semibold text-[#0F172A]">
                      Xabaringiz yuborildi
                    </div>
                    <p className="mt-1 text-[13px] text-[#475569] leading-relaxed">
                      Reception tez orada telefon raqamingiz orqali bog&apos;lanadi.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMsgOpen(false)}
                  className="w-full h-10 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white text-[13px] font-semibold cursor-pointer transition-colors"
                >
                  Yopish
                </button>
              </div>
            ) : (
              <form onSubmit={handleReceptionSubmit} className="p-6 space-y-4" noValidate>
                <input
                  type="text"
                  name="website"
                  value={msgForm.website}
                  onChange={(e) => setMsgForm((p) => ({ ...p, website: e.target.value }))}
                  tabIndex={-1}
                  autoComplete="off"
                  className="hidden"
                  aria-hidden="true"
                />

                <div>
                  <label htmlFor="recMsgName" className="block text-[13px] font-medium text-[#334155] mb-1.5">
                    Ismingiz
                  </label>
                  <input
                    id="recMsgName"
                    type="text"
                    required
                    value={msgForm.fullName}
                    onChange={(e) => setMsgForm((p) => ({ ...p, fullName: e.target.value }))}
                    placeholder="Ism familiya"
                    className="w-full h-10 px-3.5 rounded-lg border border-[#CBD5E1] focus:border-[#0F172A] text-[14px] outline-none transition-colors"
                  />
                </div>

                <div>
                  <label htmlFor="recMsgPhone" className="block text-[13px] font-medium text-[#334155] mb-1.5">
                    Telefon raqami
                  </label>
                  <input
                    id="recMsgPhone"
                    type="tel"
                    required
                    value={msgForm.phone}
                    onChange={(e) =>
                      setMsgForm((p) => ({ ...p, phone: formatUzPhoneInput(e.target.value) }))
                    }
                    placeholder="+998 90 123 45 67"
                    className="w-full h-10 px-3.5 rounded-lg border border-[#CBD5E1] focus:border-[#0F172A] text-[14px] tabular-nums outline-none transition-colors"
                  />
                </div>

                <div>
                  <label htmlFor="recMsgNote" className="block text-[13px] font-medium text-[#334155] mb-1.5">
                    Xabar
                  </label>
                  <textarea
                    id="recMsgNote"
                    rows={3}
                    required
                    value={msgForm.note}
                    onChange={(e) => setMsgForm((p) => ({ ...p, note: e.target.value }))}
                    placeholder="ID, parolni tiklash yoki savolingizni yozing"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#CBD5E1] focus:border-[#0F172A] text-[14px] outline-none resize-none transition-colors"
                  />
                </div>

                {msgError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12.5px] font-medium text-[#991B1B]"
                  >
                    {msgError}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={msgSending}
                    onClick={() => setMsgOpen(false)}
                    className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[13px] font-medium text-[#334155] cursor-pointer"
                  >
                    Bekor qilish
                  </button>
                  <button
                    type="submit"
                    disabled={msgSending}
                    className="h-10 px-4 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                  >
                    {msgSending && <Loader2 size={14} className="animate-spin" />}
                    <span>Yuborish</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
