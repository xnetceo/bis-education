import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { Eye, EyeOff, AlertCircle, Loader2, ArrowRight } from 'lucide-react';
import atriumImg from '../../assets/images/bis_academy_atrium_1795802277391.jpg';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!identifier.trim() || !password) {
      setError('ID raqami va parolni kiriting');
      return;
    }

    setIsLoading(true);
    try {
      await login({
        identifier: identifier.trim(),
        password,
        role: 'staff',
      });
      navigate('/app/home');
    } catch (err) {
      setError(err?.message || "ID raqami yoki parol noto'g'ri. Qayta urinib ko'ring.");
    } finally {
      setIsLoading(false);
    }
  };

  const isLoginReady = identifier.trim().length > 0 && password.length > 0;

  return (
    <div className="v3-login-shell">
      {/* Full-bleed architectural study hall backdrop bleeding to y = 0 */}
      <div className="v3-backdrop-layer" aria-hidden="true">
        <img
          src={atriumImg}
          alt=""
          referrerPolicy="no-referrer"
          className="v3-backdrop-img"
        />
        <div className="v3-backdrop-scrim" />
      </div>

      {/* Borderless single-line top brand bar */}
      <header className="v3-top-bar">
        <div className="v3-brand-lockup">
          <img
            src="/bis-owl-white.png"
            alt="BIS Ustoz"
            className="v3-brand-mark"
            width="36"
            height="36"
          />
          <span className="v3-brand-wordmark">BIS Ustoz</span>
        </div>
        <span className="v3-top-meta">O&apos;qituvchilar ish maydoni</span>
      </header>

      {/* Editorial full-viewport composition */}
      <main className="v3-stage">
        <section className="v3-hero-copy">
          <h1 className="v3-hero-title">
            Bitta tizimda hamma imkoniyat.
          </h1>
          <p className="v3-hero-subtitle">
            Darslar, jurnal, uyga vazifalar va o&apos;quvchilar natijalarini bir oynada boshqaring.
          </p>
        </section>

        <section className="v3-login-sheet" aria-label="Tizimga kirish">
          <h2 className="v3-sheet-heading">Hisobga kirish</h2>

          {error && (
            <div role="alert" className="v3-error-banner">
              <AlertCircle size={16} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleLoginSubmit} noValidate autoComplete="off">
            <div className="v3-input-field">
              <label htmlFor="teacherIdInput">ID raqami</label>
              <input
                id="teacherIdInput"
                name="bis_staff_login_code"
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value.trim())}
                placeholder="Masalan: 202601"
                disabled={isLoading}
                autoFocus
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                data-lpignore="true"
              />
            </div>

            <div className="v3-input-field">
              <label htmlFor="teacherPasswordInput">Parol</label>
              <div className="v3-password-wrap">
                <input
                  id="teacherPasswordInput"
                  name="bis_staff_login_secret"
                  type={showPassword ? 'text' : 'password'}
                  className="v3-password-input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Parolingizni kiriting"
                  disabled={isLoading}
                  autoComplete="new-password"
                  data-lpignore="true"
                />
                <button
                  type="button"
                  className="v3-eye-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Parolni yashirish' : "Parolni ko'rsatish"}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              id="btnSubmitLogin"
              className={`v3-btn ${isLoginReady ? 'is-ready' : 'is-idle'}`}
              disabled={!isLoginReady || isLoading}
            >
              {isLoading ? (
                <span className="v3-btn-loading">
                  <Loader2 size={18} className="animate-spin" />
                  <span>Tekshirilmoqda...</span>
                </span>
              ) : (
                <span className="v3-btn-loading">
                  <span>Kirish</span>
                  <ArrowRight size={17} strokeWidth={2.2} />
                </span>
              )}
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}
