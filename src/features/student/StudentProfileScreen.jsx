import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import InstallAppCard from '../../shared/components/InstallAppCard';
import ActiveSessionsCard from '../../shared/components/ActiveSessionsCard';
import TelegramSecurityCard from '../../shared/components/TelegramSecurityCard';
import AccountDeletionCard from '../../shared/components/AccountDeletionCard';
import {
  User,
  Sun,
  Moon,
  LogOut,
  KeyRound,
  Loader2,
  SlidersHorizontal,
  BookOpen,
  CalendarDays,
  ShoppingBag,
  Headphones,
  Users,
  ChevronRight,
  Award,
  Swords,
  FileText,
  PenTool,
  Trophy,
  BookCheck,
  BarChart3,
  MessageCircle,
  Building2,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useTheme } from '../../shared/hooks/useTheme';
import { useToast } from '../../shared/hooks/useToast';
import { useI18n } from '../../shared/i18n/I18nContext';
import { resolveApiUrl } from '../../shared/utils/apiBase';

const QUICK_LINKS = [
  { to: '/student/whiteboard', label: 'Doska AI', desc: 'Katakli oq doska va AI ustoz', icon: PenTool },
  { to: '/student/homework', label: 'Vazifalar', desc: 'Uy ishlari va topshiriqlar', icon: BookCheck },
  { to: '/student/progress', label: 'Natijalar', desc: "O'sish dinamikasi va statistika", icon: BarChart3 },
  { to: '/student/ranking', label: 'Reyting', desc: 'Peshqadamlar jadvali', icon: Trophy },
  { to: '/student/chat', label: 'Chat', desc: 'Ustoz va guruh bilan yozishma', icon: MessageCircle },
  { to: '/student/certificates', label: 'Sertifikatlar', desc: 'Rasmiy Blue akademik diplomlar', icon: Award },
  { to: '/student/battle', label: 'Jang Arenasi', desc: 'P2P 1v1, Guruh va AI bellashuv', icon: Swords },
  { to: '/student/reading/lost-for-words', label: 'Reading mashqi', desc: 'Matn tushunish va yozma test', icon: FileText },
  { to: '/student/library', label: 'Kutubxona', desc: 'Kino, kitoblar va materiallar', icon: BookOpen },
  { to: '/student/schedule', label: 'Dars jadvali', desc: "Haftalik mashg'ulotlar", icon: CalendarDays },
  { to: '/student/shop', label: "Do'kon", desc: "Tangalarga sovg'alar", icon: ShoppingBag },
  { to: '/student/support', label: 'Support dars', desc: "Qo'shimcha yordam band qilish", icon: Headphones },
  { to: '/student/referrals', label: 'Referal', desc: "Do'stlarni taklif qilish", icon: Users },
];

export default function StudentProfileScreen() {
  const { user, logout } = useAuth();
  const { isDark, setTheme } = useTheme();
  const { toast } = useToast();
  const { lang: appLang, setLang: setAppLang } = useI18n();
  const navigate = useNavigate();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  const [inviteCode, setInviteCode] = useState('');
  const [joiningWorkspace, setJoiningWorkspace] = useState(false);
  const [joinError, setJoinError] = useState('');
  const [joinSuccess, setJoinSuccess] = useState('');
  const lang = String(appLang || 'uz').toUpperCase();

  const handleJoinWorkspace = async (e) => {
    e.preventDefault();
    const cleaned = inviteCode.trim().toUpperCase();
    if (!cleaned) {
      setJoinError("Markaz taklif kodini kiriting (masalan: BIS-ABC123).");
      return;
    }
    setJoiningWorkspace(true);
    setJoinError('');
    setJoinSuccess('');
    try {
      const token = localStorage.getItem('bis_access_token') || '';
      const res = await fetch(resolveApiUrl('/api/student/workspaces/join-by-code'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ inviteCode: cleaned }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.ok === false) {
        throw new Error(data?.error || "Markazga qo'shilib bo'lmadi.");
      }
      const msg = data.message || "Markazga muvaffaqiyatli qo'shildingiz.";
      setJoinSuccess(msg);
      setInviteCode('');
      toast.success(msg, { force: true });
      try {
        window.dispatchEvent(new CustomEvent('bis:data-changed', { detail: { domain: 'workspace' } }));
      } catch {
        // Ignore
      }
    } catch (err) {
      const msg = err?.message || "Markazga qo'shilishda xatolik yuz berdi.";
      setJoinError(msg);
      toast.error(msg);
    } finally {
      setJoiningWorkspace(false);
    }
  };

  const handleLanguageChange = (nextLang) => {
    const code = String(nextLang || 'uz').toLowerCase();
    setAppLang(code);
    try {
      localStorage.setItem('bis_student_lang', String(nextLang || 'UZ').toUpperCase());
    } catch {
      // Ignore storage quota errors
    }
    toast.success(`Til ${String(nextLang || 'UZ').toUpperCase()} sifatida saqlandi`, { force: true });
  };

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
    : 'bg-white border-slate-200/90 text-slate-900';
  const softClass = isDark
    ? 'bg-[#060A14] border-white/[0.08]'
    : 'bg-[#F8FAFC] border-slate-200/80';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';
  const inputCls = isDark
    ? 'bg-[#060A14] border-white/[0.1] text-white placeholder:text-slate-500 focus:border-[#2563EB]'
    : 'bg-[#F8FAFC] border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB]';

  const initials = String(user?.name || "O'quvchi")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase() || 'O';

  return (
    <div className="space-y-6 max-w-2xl" data-testid="student-profile-screen">
      <header className="space-y-1">
        <h1
          className="text-2xl sm:text-[26px] font-bold tracking-[-0.025em]"
          style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
        >
          Profil va sozlamalar
        </h1>
        <p className={`text-sm ${muted}`}>
          Shaxsiy hisobingiz, ko&apos;rinish rejimi va xavfsizlik boshqaruvi
        </p>
      </header>

      {/* Identity Card */}
      <section className={`rounded-2xl border p-5 sm:p-6 flex items-center gap-4 ${cardClass}`}>
        <div
          className={`w-14 h-14 rounded-2xl flex items-center justify-center text-base font-bold shrink-0 ${
            isDark
              ? 'bg-[#2563EB]/20 text-blue-300 border border-[#2563EB]/30'
              : 'bg-[#2563EB]/10 text-[#1D4ED8] border border-[#2563EB]/20'
          }`}
        >
          {initials || <User size={22} strokeWidth={1.65} />}
        </div>
        <div className="min-w-0 space-y-0.5">
          <div className="text-base sm:text-lg font-semibold truncate">
            {user?.name || "O'quvchi"}
          </div>
          <div className={`text-xs sm:text-sm tabular-nums ${muted}`}>
            ID: {user?.id || '—'} · {user?.phone || 'Telefon kiritilmagan'}
          </div>
          <div className={`text-xs ${muted}`}>{user?.branch || 'Asosiy filial'}</div>
        </div>
      </section>

      {/* Sozlamalar (Settings) — ONLY place for Light / Dark Mode Switch + Language */}
      <section className={`rounded-2xl border p-5 sm:p-6 space-y-5 ${cardClass}`} data-testid="profile-settings-section">
        <div className="flex items-center gap-2.5">
          <SlidersHorizontal size={17} strokeWidth={1.65} className="text-[#2563EB]" />
          <h2
            className="text-base font-semibold tracking-[-0.015em]"
            style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
          >
            Sozlamalar
          </h2>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="text-sm font-semibold">Ko&apos;rinish rejimi</div>
            <div className={`text-xs leading-relaxed ${muted}`}>
              Ilova mavzusini tanlang. Doska AI sirti har ikki rejimda oq qoladi.
            </div>
          </div>

          <div
            role="radiogroup"
            aria-label="Ko'rinish rejimi"
            data-testid="theme-segmented-control"
            className={`inline-grid grid-cols-2 p-1 rounded-xl border shrink-0 ${softClass}`}
          >
            <button
              type="button"
              role="radio"
              aria-checked={!isDark}
              data-testid="theme-option-light"
              onClick={() => setTheme('light')}
              className={`h-9 px-4 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                !isDark
                  ? 'bg-[#2563EB] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sun size={15} strokeWidth={1.65} />
              <span>Kunduzgi</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={isDark}
              data-testid="theme-option-dark"
              onClick={() => setTheme('dark')}
              className={`h-9 px-4 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                isDark
                  ? 'bg-[#2563EB] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Moon size={15} strokeWidth={1.65} />
              <span>Tungi</span>
            </button>
          </div>
        </div>

        <div className={`pt-4 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${isDark ? 'border-white/[0.08]' : 'border-slate-200/80'}`}>
          <div className="space-y-0.5">
            <div className="text-sm font-semibold">Til (Interface tili)</div>
            <div className={`text-xs leading-relaxed ${muted}`}>
              Dars tushuntirishlari va menyu tilini tanlang
            </div>
          </div>

          <div
            role="radiogroup"
            aria-label="Interface tili"
            data-testid="lang-segmented-control"
            className={`inline-grid grid-cols-3 p-1 rounded-xl border shrink-0 ${softClass}`}
          >
            {['UZ', 'RU', 'EN'].map((code) => (
              <button
                key={code}
                type="button"
                role="radio"
                aria-checked={lang === code}
                data-testid={`lang-option-${code}`}
                onClick={() => handleLanguageChange(code)}
                className={`h-9 px-3.5 rounded-lg text-xs font-bold transition-colors ${
                  lang === code
                    ? 'bg-[#2563EB] text-white'
                    : isDark
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {code}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Mobile & Quick Section Links */}
      <section className={`rounded-2xl border overflow-hidden ${cardClass}`}>
        <div className={`px-5 py-3.5 border-b text-xs font-semibold uppercase tracking-[0.06em] ${isDark ? 'border-white/[0.08] text-slate-400' : 'border-slate-200/80 text-slate-500'}`}>
          Bo&apos;limlar
        </div>
        <div className={`divide-y ${isDark ? 'divide-white/[0.07]' : 'divide-slate-100'}`}>
          {QUICK_LINKS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.to}
                type="button"
                onClick={() => navigate(item.to)}
                className={`w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left transition-colors ${
                  isDark ? 'hover:bg-white/[0.03]' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${softClass}`}
                  >
                    <Icon size={17} strokeWidth={1.65} className="text-[#2563EB]" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{item.label}</div>
                    <div className={`text-xs truncate ${muted}`}>{item.desc}</div>
                  </div>
                </div>
                <ChevronRight size={16} strokeWidth={1.65} className={muted} />
              </button>
            );
          })}
        </div>
      </section>

      {/* Change Password */}
      <section className={`rounded-2xl border p-5 sm:p-6 ${cardClass}`}>
        <div className="flex items-center gap-2.5 mb-5">
          <KeyRound size={17} strokeWidth={1.65} className="text-[#2563EB]" />
          <h2
            className="text-base font-semibold tracking-[-0.015em]"
            style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
          >
            Parolni o&apos;zgartirish
          </h2>
        </div>

        <form onSubmit={handlePasswordChange} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1.5">Joriy parol</label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Amaldagi parolingiz"
              className={`w-full h-11 px-3.5 rounded-xl border text-sm outline-none transition-colors ${inputCls}`}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5">Yangi parol</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Kamida 6 ta belgi"
              className={`w-full h-11 px-3.5 rounded-xl border text-sm outline-none transition-colors ${inputCls}`}
            />
          </div>
          <button
            type="submit"
            disabled={savingPwd}
            className="h-11 px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            {savingPwd && <Loader2 size={15} strokeWidth={1.65} className="animate-spin" />}
            <span>Saqlash</span>
          </button>
        </form>
      </section>

      {/* Join Another Center by Invite Code (Isolated Workspace) */}
      <section className={`rounded-2xl border p-5 sm:p-6 space-y-4 ${cardClass}`} data-testid="join-workspace-card">
        <div className="flex items-start gap-2.5">
          <Building2 size={17} strokeWidth={1.65} className="text-[#2563EB] shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <h2
              className="text-base font-semibold tracking-[-0.015em]"
              style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
            >
              Boshqa markazga kod bilan qo&apos;shilish
            </h2>
            <p className={`text-xs leading-relaxed ${muted}`}>
              Taklif kodingiz bo&apos;lsa kiriting. Har bir markaz ma&apos;lumotlari alohida
              himoyalangan ish maydonida saqlanadi.
            </p>
          </div>
        </div>

        <form onSubmit={handleJoinWorkspace} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
            placeholder="Masalan: BIS-ABC123"
            autoComplete="off"
            data-testid="join-workspace-code-input"
            className={`flex-1 h-11 px-3.5 rounded-xl border text-sm font-mono uppercase outline-none transition-colors ${inputCls}`}
          />
          <button
            type="submit"
            disabled={joiningWorkspace || !inviteCode.trim()}
            data-testid="join-workspace-submit-btn"
            className="h-11 px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-55 shrink-0 cursor-pointer"
          >
            {joiningWorkspace && <Loader2 size={15} className="animate-spin" />}
            <span>Qo&apos;shilish</span>
          </button>
        </form>

        {joinError && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500 flex items-start gap-2">
            <AlertCircle size={14} className="shrink-0 mt-0.5" />
            <span>{joinError}</span>
          </div>
        )}
        {joinSuccess && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-600 flex items-start gap-2">
            <CheckCircle2 size={14} className="shrink-0 mt-0.5" />
            <span>{joinSuccess}</span>
          </div>
        )}
      </section>

      {/* Telegram Security & Password Alerts */}
      <TelegramSecurityCard compact />

      {/* Active Device Sessions */}
      <ActiveSessionsCard compact />

      {/* Real Data Export & Permanent Account Deletion (O'RQ-547 & Apple 5.1.1(v)) */}
      <AccountDeletionCard compact />

      {/* Install App (iOS / Android / Windows / macOS) */}
      <InstallAppCard compact />

      {/* Logout */}
      <button
        type="button"
        onClick={handleLogout}
        className={`h-11 px-5 rounded-xl border text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
          isDark
            ? 'border-rose-500/30 text-rose-400 hover:bg-rose-500/10'
            : 'border-rose-200 text-rose-600 hover:bg-rose-50'
        }`}
      >
        <LogOut size={16} strokeWidth={1.65} />
        <span>Hisobdan chiqish</span>
      </button>
    </div>
  );
}
