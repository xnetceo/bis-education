import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useAuth } from './AuthContext';
import { useI18n } from '../../shared/i18n/I18nContext';
import LanguageSwitcher from '../../shared/components/ui/LanguageSwitcher';

export default function LoginPage() {
  const { login, isAuthenticated } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();

  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isAuthenticated) {
      navigate('/app', { replace: true });
    }
  }, [isAuthenticated, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanId = loginId.trim();
    if (!cleanId || !password.trim()) {
      setError(t("ID raqami va parolni to'liq kiriting."));
      return;
    }

    setError('');
    setLoading(true);
    try {
      const result = await login(cleanId, password);
      if (result?.ok) {
        navigate('/app', { replace: true });
      } else {
        setError(t(result?.error || "ID raqami yoki parol noto'g'ri."));
      }
    } catch (err) {
      setError(t(err?.message || 'Tizimga kirishda xatolik yuz berdi.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="v3-login-split" data-testid="login-page">
      {/* Left Brand Hero — Solid matte #090D16 */}
      <section className="v3-login-left" aria-label="BIS Ustoz">
        <div className="v3-login-brand">
          <img
            src="/bis-owl-white.png"
            alt="BIS"
            className="v3-login-brand-logo"
          />
          <span className="v3-login-brand-name">BIS Ustoz</span>
        </div>

        <div className="v3-login-hero-copy">
          <h1 className="v3-login-headline">
            Bitta tizimda hamma imkoniyat.
          </h1>
          <p className="v3-login-subtitle">
            Darslar, jurnal, uyga vazifalar va o&apos;quvchilar natijalarini bir oynada boshqaring.
          </p>
        </div>

        <div className="v3-login-left-foot">
          <span>BIS Education</span>
        </div>
      </section>

      {/* Right Auth Column — Crisp #F4F6FA canvas + solid white card */}
      <main className="v3-login-right">
        <div className="v3-login-right-top">
          <span className="v3-login-workspace-label">
            O&apos;qituvchilar ish maydoni
          </span>
          <LanguageSwitcher variant="segmented" />
        </div>

        <div className="v3-login-card">
          <h2 className="v3-login-card-title">Hisobga kirish</h2>
          <p className="v3-login-card-desc">
            Davom etish uchun o&apos;qituvchi ID raqami va parolingizni kiriting.
          </p>

          <form onSubmit={handleSubmit} noValidate>
            <div className="v3-login-field">
              <label htmlFor="loginTeacherId" className="v3-login-label">
                ID raqami
              </label>
              <div className="v3-login-input-wrap">
                <input
                  id="loginTeacherId"
                  name="teacherId"
                  type="text"
                  autoComplete="username"
                  autoFocus
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="Masalan: 202601"
                  className="v3-login-input"
                  disabled={loading}
                />
              </div>
            </div>

            <div className="v3-login-field">
              <label htmlFor="loginPassword" className="v3-login-label">
                Parol
              </label>
              <div className="v3-login-input-wrap">
                <input
                  id="loginPassword"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Parolingizni kiriting"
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
              id="btnLoginSubmit"
              disabled={loading}
              className="v3-login-submit"
            >
              {loading ? (
                <>
                  <Loader2 size={16} strokeWidth={1.75} className="animate-spin" />
                  <span>Tekshirilmoqda...</span>
                </>
              ) : (
                <>
                  <span>Kirish</span>
                  <ArrowRight size={16} strokeWidth={1.75} />
                </>
              )}
            </button>
          </form>
        </div>

        <div className="v3-login-right-spacer" aria-hidden="true" />
      </main>
    </div>
  );
}
