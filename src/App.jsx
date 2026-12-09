import React from 'react';
import AppRouter from './app/routes';
import { I18nProvider, LANG_STORAGE_KEY } from './shared/i18n/I18nContext';
import { normalizeLang, translateUiText } from './shared/i18n/translateEngine';

function getFallbackLang() {
  try {
    return normalizeLang(typeof window !== 'undefined' ? localStorage.getItem(LANG_STORAGE_KEY) : 'uz');
  } catch {
    return 'uz';
  }
}

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'Kutilmagan xatolik yuz berdi',
    };
  }

  componentDidCatch(error, info) {
    console.error('[BIS ErrorBoundary]', error, info?.componentStack);
  }

  handleReload = () => {
    this.setState({ hasError: false, errorMessage: '' });
    window.location.reload();
  };

  handleGoHome = () => {
    this.setState({ hasError: false, errorMessage: '' });
    window.location.href = '/app/home';
  };

  render() {
    if (this.state.hasError) {
      const lang = getFallbackLang();
      const tr = (text) => translateUiText(text, lang);
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            background: 'var(--bg-body, #0A0E1A)',
            color: 'var(--text-main, #F8FAFC)',
            fontFamily: 'Inter, system-ui, sans-serif',
          }}
        >
          <div
            style={{
              maxWidth: 420,
              width: '100%',
              borderRadius: 18,
              border: '1px solid rgba(148, 163, 184, 0.22)',
              background: 'var(--bg-card, #111722)',
              padding: 24,
              textAlign: 'center',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.3)',
            }}
          >
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: 14,
                margin: '0 auto 14px',
                background: 'rgba(239, 68, 68, 0.14)',
                color: '#EF4444',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 22,
                fontWeight: 800,
              }}
            >
              !
            </div>
            <h2 style={{ fontSize: 18, fontWeight: 800, margin: '0 0 8px' }}>
              {tr('Sahifani ochishda xatolik yuz berdi')}
            </h2>
            <p style={{ fontSize: 13.5, opacity: 0.78, margin: '0 0 18px', lineHeight: 1.5 }}>
              {tr('Iltimos, sahifani qayta yuklang yoki bosh sahifaga qayting.')}
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
              <button
                type="button"
                onClick={this.handleGoHome}
                style={{
                  padding: '9px 16px',
                  borderRadius: 10,
                  border: '1px solid rgba(148, 163, 184, 0.3)',
                  background: 'transparent',
                  color: 'inherit',
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                {tr('Bosh sahifa')}
              </button>
              <button
                type="button"
                onClick={this.handleReload}
                style={{
                  padding: '9px 16px',
                  borderRadius: 10,
                  border: 'none',
                  background: '#4F46E5',
                  color: '#FFFFFF',
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                {tr('Qayta yuklash')}
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <I18nProvider>
      <AppErrorBoundary>
        <AppRouter />
      </AppErrorBoundary>
    </I18nProvider>
  );
}
