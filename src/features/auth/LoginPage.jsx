import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext';
import { useI18n } from '../../shared/i18n/I18nContext';
import BlueLogo from '../../shared/components/ui/BlueLogo';

export default function LoginPage() {
  const { login, register, isAuthenticated } = useAuth();
  const { lang, setLang, languages, t } = useI18n();
  const navigate = useNavigate();

  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Registration form fields
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState('main_teacher');
  const [branch, setBranch] = useState('Asosiy filial');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [registeredInfo, setRegisteredInfo] = useState(null);
  const [copiedId, setCopiedId] = useState(false);

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);

  const langMenuRef = useRef(null);

  useEffect(() => {
    if (isAuthenticated && !registeredInfo) {
      navigate('/app/home', { replace: true });
    }
  }, [isAuthenticated, registeredInfo, navigate]);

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

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError('');
    setRegisteredInfo(null);
  };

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
        role: 'staff',
      });
      if (result?.ok) {
        navigate('/app/home', { replace: true });
      } else {
        setError(t(result?.error || "ID raqami yoki parol noto'g'ri."));
      }
    } catch (err) {
      setError(t(err?.message || 'Tizimga kirishda xatolik yuz berdi.'));
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const result = await register({
        fullName: fullName.trim(),
        phone: phone.trim(),
        password: regPassword,
        role,
        branch: branch.trim() || 'Asosiy filial',
      });
      if (result?.ok) {
        const assignedId = result.assignedId || result.user?.id || '';
        if (assignedId) {
          setRegisteredInfo({
            assignedId,
            fullName: result.user?.name || fullName.trim(),
          });
        } else {
          navigate('/app/home', { replace: true });
        }
      }
    } catch (err) {
      setError(t(err?.message || "Ro'yxatdan o'tib bo'lmadi. Qayta urinib ko'ring."));
    } finally {
      setLoading(false);
    }
  };

  const handleCopyAssignedId = async () => {
    if (!registeredInfo?.assignedId) return;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(registeredInfo.assignedId);
      }
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const currentLangOption =
    languages.find((item) => item.id === lang) || languages[0];

  return (
    <div className="v3-login-shell" data-testid="login-page">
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

        <section
          className="v3-login-card"
          aria-label={mode === 'login' ? 'Hisobga kirish' : "Ro'yxatdan o'tish"}
        >
          {registeredInfo ? (
            <div>
              <h2 className="v3-login-card-title">Hisob muvaffaqiyatli yaratildi</h2>
              <p className="v3-login-card-desc">
                Sizga biriktirilgan ID raqami:
              </p>

              <div className="v3-login-id-box">
                <span className="v3-login-id-value" data-no-translate="true">
                  {registeredInfo.assignedId}
                </span>
                <button
                  type="button"
                  className="v3-login-copy-btn"
                  onClick={handleCopyAssignedId}
                >
                  {copiedId ? (
                    <>
                      <Check size={14} strokeWidth={2.2} />
                      <span>Nusxalandi</span>
                    </>
                  ) : (
                    <>
                      <Copy size={14} strokeWidth={2} />
                      <span>Nusxalash</span>
                    </>
                  )}
                </button>
              </div>

              <p className="v3-login-card-help" style={{ marginTop: 0, marginBottom: 20 }}>
                Ushbu ID raqamini saqlab qo&apos;ying — keyingi kirishlarda kerak bo&apos;ladi.
              </p>

              <button
                type="button"
                className="v3-login-submit"
                onClick={() => navigate('/app/home', { replace: true })}
              >
                <span>Kabinetga kirish</span>
                <ArrowRight size={16} strokeWidth={2.2} />
              </button>
            </div>
          ) : mode === 'login' ? (
            <>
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
                      name="teacherId"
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
                  Kirishda muammo bormi? Administratorga murojaat qiling
                </button>
              </p>

              <div className="v3-login-switch-row">
                <span>Hisobingiz yo&apos;qmi?</span>
                <button
                  type="button"
                  id="btnSwitchToRegister"
                  className="v3-login-switch-btn"
                  onClick={() => switchMode('register')}
                >
                  Ro&apos;yxatdan o&apos;tish
                </button>
              </div>
            </>
          ) : (
            <>
              <h2 className="v3-login-card-title">Ro&apos;yxatdan o&apos;tish</h2>
              <p className="v3-login-card-desc">
                Yangi o&apos;qituvchi hisobini yarating
              </p>

              <form onSubmit={handleRegisterSubmit} noValidate>
                <div className="v3-login-field">
                  <label htmlFor="registerFullNameInput" className="v3-login-label">
                    To&apos;liq ism-familiya
                  </label>
                  <div className="v3-login-input-wrap">
                    <input
                      id="registerFullNameInput"
                      name="fullName"
                      type="text"
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="To'liq ism-familiya"
                      className="v3-login-input"
                      disabled={loading}
                    />
                  </div>
                </div>

                <div className="v3-login-field">
                  <label htmlFor="registerPhoneInput" className="v3-login-label">
                    Telefon raqami
                  </label>
                  <div className="v3-login-input-wrap">
                    <input
                      id="registerPhoneInput"
                      name="phone"
                      type="tel"
                      autoComplete="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+998 90 123 45 67"
                      className="v3-login-input"
                      disabled={loading}
                    />
                  </div>
                </div>

                <div className="v3-login-field">
                  <span className="v3-login-label">Lavozim</span>
                  <div className="v3-login-role-grid" role="radiogroup" aria-label="Lavozim">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={role === 'main_teacher'}
                      className={`v3-login-role-btn ${role === 'main_teacher' ? 'is-active' : ''}`}
                      onClick={() => setRole('main_teacher')}
                      disabled={loading}
                    >
                      Asosiy o&apos;qituvchi
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={role === 'support_teacher'}
                      className={`v3-login-role-btn ${role === 'support_teacher' ? 'is-active' : ''}`}
                      onClick={() => setRole('support_teacher')}
                      disabled={loading}
                    >
                      Yordamchi o&apos;qituvchi
                    </button>
                  </div>
                </div>

                <div className="v3-login-field">
                  <label htmlFor="registerBranchInput" className="v3-login-label">
                    Filial
                  </label>
                  <div className="v3-login-input-wrap">
                    <input
                      id="registerBranchInput"
                      name="branch"
                      type="text"
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      placeholder="Asosiy filial"
                      className="v3-login-input"
                      disabled={loading}
                    />
                  </div>
                </div>

                <div className="v3-login-field">
                  <label htmlFor="registerPasswordInput" className="v3-login-label">
                    Parol
                  </label>
                  <div className="v3-login-input-wrap">
                    <input
                      id="registerPasswordInput"
                      name="registerPassword"
                      type={showRegPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="Parol"
                      className="v3-login-input has-eye"
                      disabled={loading}
                    />
                    <button
                      type="button"
                      className="v3-login-eye"
                      onClick={() => setShowRegPassword((prev) => !prev)}
                      aria-label={showRegPassword ? 'Parolni yashirish' : "Parolni ko'rsatish"}
                      tabIndex={-1}
                    >
                      {showRegPassword ? (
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
                  id="btnSubmitRegister"
                  disabled={loading}
                  className="v3-login-submit"
                >
                  {loading ? (
                    <>
                      <Loader2 size={16} strokeWidth={2} className="animate-spin" />
                      <span>Hisob yaratilmoqda...</span>
                    </>
                  ) : (
                    <>
                      <span>Ro&apos;yxatdan o&apos;tish</span>
                      <ArrowRight size={16} strokeWidth={2.2} />
                    </>
                  )}
                </button>
              </form>

              <div className="v3-login-switch-row">
                <span>Hisobingiz bormi?</span>
                <button
                  type="button"
                  id="btnSwitchToLogin"
                  className="v3-login-switch-btn"
                  onClick={() => switchMode('login')}
                >
                  Kirish
                </button>
              </div>
            </>
          )}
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
              <h3>ID raqamini qayerdan olaman?</h3>
              <p>
                ID raqamingiz o&apos;quv markazi administratori tomonidan beriladi yoki ro&apos;yxatdan o&apos;tganingizda avtomatik yaratiladi.
              </p>
            </div>

            <div className="v3-login-help-item">
              <h3>Parolni unutdingizmi?</h3>
              <p>
                Parolni tiklash uchun markaz administratori bilan bog&apos;laning — u bir necha soniyada yangi parol belgilab beradi.
              </p>
            </div>

            <div className="v3-login-help-item">
              <h3>Yangi xodimlar uchun</h3>
              <p>
                Agar hali hisobingiz bo&apos;lmasa, &quot;Ro&apos;yxatdan o&apos;tish&quot; tugmasi orqali 1 daqiqada yangi hisob ochishingiz mumkin.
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
