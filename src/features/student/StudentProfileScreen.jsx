import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { User, Sun, Moon, LogOut, KeyRound, Loader2 } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';
import { resolveApiUrl } from '../../shared/utils/apiBase';

export default function StudentProfileScreen() {
  const { user, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      toast.error("Yangi parol kamida 6 ta belgidan iborat bo'lishi kerak.");
      return;
    }
    setSavingPwd(true);
    try {
      const token = localStorage.getItem('bis_access_token');
      const res = await fetch(resolveApiUrl('/api/auth/change-password'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data?.error || "Parolni o'zgartirib bo'lmadi.");
      }
      toast.success("Parol muvaffaqiyatli o'zgartirildi", { force: true });
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      toast.error(err?.message || "Parolni o'zgartirishda xatolik.");
    } finally {
      setSavingPwd(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const cardClass = isDark
    ? 'bg-[#0E1525] border-white/[0.08] text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';
  const inputCls = isDark
    ? 'bg-[#060A14] border-white/[0.1] text-white'
    : 'bg-slate-50 border-slate-200 text-slate-900';

  return (
    <div className="space-y-5 max-w-2xl" data-testid="student-profile-screen">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">Profil va Sozlamalar</h1>
        <p className={`text-sm mt-0.5 ${muted}`}>Shaxsiy hisobingiz va xavfsizlik sozlamalari</p>
      </div>

      {/* Identity Card */}
      <section className={`rounded-2xl border p-5 flex items-center justify-between gap-4 ${cardClass}`}>
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-blue-500/15 text-blue-500 flex items-center justify-center shrink-0">
            <User size={22} />
          </div>
          <div className="min-w-0">
            <div className="text-base font-bold truncate">{user?.name || "O'quvchi"}</div>
            <div className={`text-xs tabular-nums ${muted}`}>
              ID: {user?.id || '—'} · {user?.phone || 'Telefon kiritilmagan'}
            </div>
            <div className={`text-xs ${muted}`}>{user?.branch || 'Asosiy filial'}</div>
          </div>
        </div>
      </section>

      {/* Theme Toggle */}
      <section className={`rounded-2xl border p-5 flex items-center justify-between gap-4 ${cardClass}`}>
        <div>
          <div className="text-sm font-semibold">Ko&apos;rinish rejimi</div>
          <div className={`text-xs mt-0.5 ${muted}`}>
            {isDark ? "Tungi (Dark) rejim faol" : "Kunduzgi (Light) rejim faol"}
          </div>
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          className={`h-9 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${
            isDark ? 'border-white/[0.1] text-slate-200' : 'border-slate-200 text-slate-700'
          }`}
        >
          {isDark ? <Sun size={14} /> : <Moon size={14} />}
          <span>{isDark ? 'Kunduzgi' : 'Tungi'}</span>
        </button>
      </section>

      {/* Change Password */}
      <section className={`rounded-2xl border p-5 ${cardClass}`}>
        <div className="flex items-center gap-2 mb-4">
          <KeyRound size={16} className="text-blue-500" />
          <h2 className="text-sm font-semibold">Parolni o&apos;zgartirish</h2>
        </div>
        <form onSubmit={handlePasswordChange} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Joriy parol</label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Yangi parol</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className={`w-full h-10 px-3 rounded-xl border text-sm ${inputCls}`}
            />
          </div>
          <button
            type="submit"
            disabled={savingPwd}
            className="h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            {savingPwd && <Loader2 size={14} className="animate-spin" />}
            <span>Saqlash</span>
          </button>
        </form>
      </section>

      {/* Logout */}
      <button
        type="button"
        onClick={handleLogout}
        className="h-10 px-5 rounded-xl border border-rose-500/30 text-rose-500 hover:bg-rose-500/10 text-xs font-semibold inline-flex items-center gap-2 transition-colors"
      >
        <LogOut size={15} />
        <span>Hisobdan chiqish</span>
      </button>
    </div>
  );
}
