import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { Eye, EyeOff, AlertCircle, Loader2 } from 'lucide-react';
import forestImg from '../../assets/images/calm_forest_daylight_1794749864389.jpg';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!identifier.trim() || !password) {
      setError('ID raqami va parolni kiriting');
      return;
    }

    setIsLoading(true);
    try {
      await new Promise((r) => setTimeout(r, 200));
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

  const isFormReady = identifier.trim().length > 0 && password.length > 0;

  return (
    <div className="v3-login-shell">
      <div className="v3-wrapper">
        <aside className="v3-sidebar">
          <div className="v3-tall-image-frame">
            <img
              src={forestImg}
              alt="Tinch o'rmon manzarasi"
              className="v3-tall-image"
            />
          </div>
        </aside>

        <main className="v3-main-view">
          <div className="v3-decoration-grid" aria-hidden="true" />

          <div className="v3-top-brand-fixed">
            <img src="/bis-owl-navy.png" alt="BIS Logo" className="v3-top-brand-logo" />
            <span>Bis Education</span>
          </div>

          <section className="v3-info-panel">
            <h1 className="v3-hero-title">
              Bitta tizimda <br />
              hamma <br />
              imkoniyat.
            </h1>
          </section>

          <section className="v3-login-form-area">
            {error && (
              <div role="alert" className="v3-error-banner">
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} noValidate>
              <div className="v3-input-field">
                <label htmlFor="teacherIdInput">Foydalanuvchi ID</label>
                <input
                  id="teacherIdInput"
                  type="text"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value.trim())}
                  placeholder="ID raqamingiz"
                  disabled={isLoading}
                  autoFocus
                  autoComplete="username"
                />
              </div>

              <div className="v3-input-field">
                <label htmlFor="teacherPasswordInput">Parol</label>
                <div className="v3-password-wrap">
                  <input
                    id="teacherPasswordInput"
                    type={showPassword ? 'text' : 'password'}
                    className="v3-password-input"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    disabled={isLoading}
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    className="v3-eye-btn"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Parolni yashirish' : "Parolni ko'rsatish"}
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className={`v3-btn ${isFormReady ? 'is-ready' : 'is-idle'}`}
                disabled={!isFormReady || isLoading}
              >
                {isLoading ? (
                  <span className="v3-btn-loading">
                    <Loader2 size={18} className="animate-spin" />
                    <span>Tekshirilmoqda...</span>
                  </span>
                ) : (
                  'Kirish'
                )}
              </button>
            </form>
          </section>
        </main>
      </div>
    </div>
  );
}