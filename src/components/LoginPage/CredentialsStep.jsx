import React from 'react'
import { Eye, EyeOff, Loader2, ArrowRight, X } from 'lucide-react'

const ROLE_INFO = {
  staff: {
    title: 'Staff / Ustoz',
    desc: 'O\'qituvchi kabineti, guruhlar, jurnal, to\'lovlar',
    badge: 'BIS Staff'
  },
  student: {
    title: 'O\'quvchi',
    desc: 'Dars jadvali, vazifalar, reyting, to\'lovlar',
    badge: 'BIS Student'
  }
}

export default function CredentialsStep({
  formRef,
  passwordInputRef,
  selectedRole,
  id,
  setId,
  password,
  setPassword,
  showPassword,
  setShowPassword,
  isLoading,
  error,
  onSubmit,
  onBack,
  togglePassword
}) {
  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-5 animate-slideUp">
      <div className="flex items-center justify-center gap-2 mb-4">
        <div className="w-10 h-2 rounded-full bg-accent-primary" />
        <div className="w-10 h-2 rounded-full bg-border-primary" />
      </div>

      <div className="flex items-center gap-2 px-4 py-2 bg-bg-tertiary rounded-xl">
        <span className="text-sm font-semibold text-accent-primary">{ROLE_INFO[selectedRole].badge}</span>
        <span className="text-sm text-text-muted">{ROLE_INFO[selectedRole].title}</span>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-accent-error/10 border border-accent-error/20 text-accent-error text-sm animate-slideDown">
          <X className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div>
        <label htmlFor="id" className="block text-sm font-semibold text-text-secondary mb-2">
          ID raqami
        </label>
        <div className="relative">
          <input
            id="id"
            type="text"
            value={id}
            onChange={(e) => setId(e.target.value.replace(/\D/g, ''))}
            placeholder="Masalan: 1001"
            className="input pl-12 pr-4"
            autoComplete="off"
            inputMode="numeric"
            disabled={isLoading}
            aria-label="ID raqami"
          />
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M7 8h.01" />
              <path d="M7 12h.01" />
              <path d="M7 16h.01" />
              <path d="M11 8h6" />
              <path d="M11 12h6" />
              <path d="M11 16h6" />
            </svg>
          </span>
        </div>
      </div>

      <div>
        <label htmlFor="password" className="block text-sm font-semibold text-text-secondary mb-2">
          Parol
        </label>
        <div className="relative">
          <input
            ref={passwordInputRef}
            id="password"
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Parolni kiriting"
            className="input pl-12 pr-12"
            autoComplete="current-password"
            disabled={isLoading}
            aria-label="Parol"
          />
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
          </span>
          <button
            type="button"
            onClick={togglePassword}
            className="absolute right-4 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary transition-colors"
            aria-label={showPassword ? 'Parolni yashirish' : 'Parolni ko\'rsatish'}
          >
            {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
          </button>
        </div>
      </div>

      <button
        type="submit"
        disabled={isLoading}
        className="w-full btn-primary py-3.5 justify-center gap-2"
      >
        {isLoading ? (
          <>
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>Kirish...</span>
          </>
        ) : (
          <>
            <span>Kirish</span>
            <ArrowRight className="w-5 h-5" />
          </>
        )}
      </button>

      <button
        type="button"
        onClick={onBack}
        className="w-full btn-ghost justify-center"
      >
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <line x1="19" y1="12" x2="5" y2="12" />
          <polyline points="12 19 5 12 12 5" />
        </svg>
        <span>Orqaga qaytish</span>
      </button>
    </form>
  )
}