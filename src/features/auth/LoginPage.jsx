import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  X,
} from 'lucide-react';
import { useAuth, getDefaultHomeRoute } from './AuthContext';
import { useI18n } from '../../shared/i18n/I18nContext';
import BlueLogo from '../../shared/components/ui/BlueLogo';

export default function LoginPage({ portal = 'staff' }) {
  const normalizedPortal = portal === 'student' ? 'student' : 'staff';
  const { login, isAuthenticated, user } = useAuth();
  const { lang, setLang, languages, t } = useI18n();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);

  const langMenuRef = useRef(null);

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
        setHelpOpen(false);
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
    if (!cleanId || !password.trim()) {
      setError(t("ID raqami va parolni to'liq kiriting."));
      return;
    }

    setError('');
    setLoading(true);
    try {
      const result = await login({
        identifier: cleanId,
        password,
        portal: normalizedPortal,
      });
      if (result?.ok) {
        const dest = result.redirectPath || getDefaultHomeRoute(result.user);
        navigate(dest, { replace: true });
      } else {
        setError(t(result?.error || "ID raqami yoki parol noto'g'ri. Qayta urinib ko'ring."));
      }
    } catch (err) {
      setError(t(err?.message || "ID raqami yoki parol noto'g'ri. Qayta urinib ko'ring."));
    } finally {
      setLoading(false);
    }
  };

  const currentLangOption =
    languages.find((item) => item.id === lang) || languages[0];

  const portalChipLabel =
    normalizedPortal === 'student' ? "O'quvchi kirishi" : "O'qituvchi kirishi";

  return (
    <div className="v3-login-shell" data-testid="login-page" data-portal={normalizedPortal}>
      <div className="v3-login-glow" aria-hidden="true" />

      <main className="v3-login-main">
        <div className="v3-login-header">
          <BlueLogo size={42} textSize={32} tone="light" />
          <h1 className="v3-login-headline">
            Bitta tizimda hamma imkoniyat.
          </h1>
          <p className="v3-login-subtitle">
            Zamonaviy o&apos;quv markazlarining yagona ish maydoni.
          </p>
        </div>

        <section className="v3-login-card" aria-label="Hisobga kirish">
          <div className="flex items-center justify-between gap-3 mb-5">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors"
            >
              <ArrowLeft size={14} strokeWidth={1.8} />
              <span>Orqaga</span>
            </Link>
            <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-white/[0.06] border border-white/[0.1] text-[11px] font-semibold text-slate-200">
              {portalChipLabel}
            </span>
          </div>

          <h2 className="v3-login-card-title">Hisobga kirish</h2>
          <p className="v3-login-card-desc">
            ID raqami va parolingizni kiriting
          </p>

          <form onSubmit={handleLoginSubmit} noValidate>
            <div className="v3-login-field">
              <label htmlFor="teacherIdInput" className="v3-login-label">
                ID raqami
              </label>
              <div className="v3-login-input-wrap">
                <input
                  id="teacherIdInput"
                  name="identifier"
                  type="text"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="ID raqami"
                  className="v3-login-input"
                  disabled={loading}
                />
              </div>
            </div>

            <div className="v3-login-field">
              <label htmlFor="teacherPasswordInput" className="v3-login-label">
                Parol
              </label>
              <div className="v3-login-input-wrap">
                <input
                  id="teacherPasswordInput"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Parol"
                  className="v3-login-input has-eye"
                  disabled={loading}
                />
                <button
                  type="button"
                  className="v3-login-eye"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Parolni yashirish' : "Parolni ko'rsatish"}
                  tabIndex={-1}
                >
                  {showPassword ? (
                    <EyeOff size={17} strokeWidth={1.75} />
                  ) : (
                    <Eye size={17} strokeWidth={1.75} />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <div role="alert" className="v3-login-error">
                {error}
              </div>
            )}

            <button
              type="submit"
              id="btnSubmitLogin"
              disabled={loading}
              className="v3-login-submit"
            >
              {loading ? (
                <>
                  <Loader2 size={16} strokeWidth={2} className="animate-spin" />
                  <span>Tekshirilmoqda...</span>
                </>
              ) : (
                <>
                  <span>Kirish</span>
                  <ArrowRight size={16} strokeWidth={2.2} />
                </>
              )}
            </button>
          </form>

          <p className="v3-login-card-help">
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="bg-transparent border-0 p-0 text-inherit cursor-pointer hover:text-slate-200 transition-colors"
            >
              Kirishda muammo bormi? Reception bo&apos;limiga murojaat qiling
            </button>
          </p>
        </section>
      </main>

      <footer className="v3-login-footer">
        <div className="v3-login-footer-copy">
          © 2026 Blue · Barcha huquqlar himoyalangan.
        </div>

        <div className="v3-login-footer-actions">
          <button
            type="button"
            id="btnLoginHelp"
            className="v3-login-footer-btn"
            onClick={() => setHelpOpen(true)}
          >
            Yordam
          </button>
          <span className="v3-login-footer-dot" aria-hidden="true">·</span>
          <div className="v3-login-lang-wrap" ref={langMenuRef}>
            <button
              type="button"
              id="btnLoginLanguage"
              className="v3-login-footer-btn"
              onClick={() => setLangMenuOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={langMenuOpen}
              aria-label="Til"
            >
              <span data-no-translate="true">{currentLangOption.shortLabel}</span>
            </button>

            {langMenuOpen && (
              <div
                className="v3-login-lang-menu"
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
                    className={`v3-login-lang-option ${lang === option.id ? 'is-active' : ''}`}
                    onClick={() => {
                      setLang(option.id);
                      setLangMenuOpen(false);
                    }}
                  >
                    <span>{option.nativeLabel}</span>
                    <span>{option.shortLabel}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </footer>

      {helpOpen && (
        <div
          className="v3-login-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Kirish yordami"
          onClick={(e) => {
            if (e.target === e.currentTarget) setHelpOpen(false);
          }}
        >
          <div className="v3-login-modal">
            <div className="v3-login-modal-head">
              <h2 className="v3-login-modal-title">Kirish yordami</h2>
              <button
                type="button"
                className="v3-login-modal-close"
                onClick={() => setHelpOpen(false)}
                aria-label="Yopish"
              >
                <X size={16} strokeWidth={2} />
              </button>
            </div>

            <div className="v3-login-help-item">
              <h3>ID raqami va parolni qayerdan olaman?</h3>
              <p>
                Barcha o&apos;quvchi va xodim hisoblari faqat markaz Reception bo&apos;limi tomonidan yaratiladi va SMS orqali yuboriladi.
              </p>
            </div>

            <div className="v3-login-help-item">
              <h3>Parolni unutdingizmi?</h3>
              <p>
                Reception xodimiga murojaat qiling — ular bir necha soniyada yangi parol yaratib, telefon raqamingizga SMS yuborishadi.
              </p>
            </div>

            <button
              type="button"
              className="v3-login-submit"
              style={{ marginTop: 14 }}
              onClick={() => setHelpOpen(false)}
            >
              <span>Tushunarli</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
