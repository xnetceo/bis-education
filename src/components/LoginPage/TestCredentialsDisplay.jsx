import React from 'react'

export default function TestCredentialsDisplay() {
  return (
    <details className="mt-8 group">
      <summary className="flex items-center justify-center gap-2 text-sm text-text-muted cursor-pointer">
        <span>Test hisob-kitoblarini ko'rsatish</span>
        <svg className="w-4 h-4 transition-transform group-open:rotate-180" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path d="M6 9l6 6 6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <div className="mt-4 p-4 bg-bg-tertiary rounded-xl text-xs text-text-muted space-y-2 max-h-48 overflow-auto">
        <div className="font-semibold text-text-secondary">Staff (Ustoz/Admin):</div>
        <div className="font-mono text-[11px]">1001 / bis2024 — Javohir Abdurasulov (Asosiy Ustoz)</div>
        <div className="font-mono text-[11px]">1002 / bis2024 — Aziza Karimova (Asosiy Ustoz)</div>
        <div className="font-mono text-[11px]">1003 / admin123 — Admin CEO</div>
        <div className="font-mono text-[11px]">1004 / bis2024 — Resepshn</div>
        <div className="font-semibold text-text-secondary mt-2">O'quvchilar:</div>
        <div className="font-mono text-[11px]">2001 / student123 — Sardor Aliyev (ENG-512)</div>
        <div className="font-mono text-[11px]">2002 / student123 — Malika Toshmatova (IELTS-104)</div>
      </div>
    </details>
  )
}