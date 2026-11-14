import React from 'react'

const ROLE_ICONS = {
  staff: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-8 h-8">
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
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-8 h-8">
      <path d="M2 3l10 4 10-4" />
      <path d="M22 7v6" />
      <path d="M6 7v6a6 6 0 0 0 12 0V7" />
    </svg>
  )
}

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

export default function RoleSelectionStep({ selectedRole, onSelect }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-center gap-3 mb-6">
        <div className={`w-10 h-2 rounded-full transition-all duration-300 ${selectedRole === 'staff' ? 'bg-accent-primary' : 'bg-border-primary'}`} />
        <div className={`w-10 h-2 rounded-full transition-all duration-300 ${selectedRole === 'student' ? 'bg-accent-primary' : 'bg-border-primary'}`} />
      </div>

      <div className="grid grid-cols-2 gap-4">
        {['staff', 'student'].map((role) => (
          <button
            key={role}
            type="button"
            onClick={() => onSelect(role)}
            className={`relative group p-6 rounded-2xl border-2 transition-all duration-300 flex flex-col items-center gap-4 ${
              selectedRole === role
                ? 'border-accent-primary bg-accent-primary/5 shadow-lg shadow-accent-primary/10'
                : 'border-border-primary bg-bg-card hover:border-accent-primary/30 hover:bg-bg-hover'
            }`}
          >
            <div className={`w-14 h-14 rounded-xl flex items-center justify-center transition-all duration-300 ${
              selectedRole === role
                ? 'bg-gradient-to-br from-accent-primary to-accent-secondary text-white'
                : 'bg-bg-tertiary text-text-secondary group-hover:bg-accent-primary/10 group-hover:text-accent-primary'
            }`}>
              {ROLE_ICONS[role]}
            </div>

            <div className="text-center">
              <div className="font-extrabold text-lg text-text-primary">{ROLE_INFO[role].title}</div>
              <div className="text-sm text-text-muted mt-1">{ROLE_INFO[role].desc}</div>
            </div>

            <span className={`absolute top-3 right-3 px-2 py-0.5 rounded-full text-xs font-bold ${
              selectedRole === role
                ? 'bg-accent-primary text-white'
                : 'bg-bg-tertiary text-text-muted'
            }`}>
              {ROLE_INFO[role].badge}
            </span>

            {selectedRole === role && (
              <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-3 h-3 rounded bg-accent-primary rotate-45" />
            )}
          </button>
        ))}
      </div>

      <p className="text-center text-sm text-text-muted">
        Faqat admin tomonidan kiritilgan ID va parol bilan kirish mumkin
      </p>
    </div>
  )
}