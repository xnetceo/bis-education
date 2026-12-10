import React from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Home,
  BookCheck,
  CalendarDays,
  BarChart3,
  BookOpen,
  Headphones,
  MessageCircle,
  User,
  Sun,
  Moon,
  LogOut,
} from 'lucide-react';
import BlueLogo from '../../shared/components/ui/BlueLogo';
import { useAuth } from '../auth/AuthContext';
import { useTheme } from '../../shared/hooks/useTheme';

const DESKTOP_NAV = [
  { to: '/student/home', label: 'Bosh sahifa', icon: Home },
  { to: '/student/homework', label: 'Vazifalar', icon: BookCheck },
  { to: '/student/schedule', label: 'Dars jadvali', icon: CalendarDays },
  { to: '/student/progress', label: 'Natijalar', icon: BarChart3 },
  { to: '/student/books', label: 'Darsliklar', icon: BookOpen },
  { to: '/student/support', label: 'Support', icon: Headphones },
  { to: '/student/chat', label: 'Chat', icon: MessageCircle },
  { to: '/student/profile', label: 'Profil', icon: User },
];

const MOBILE_TABS = [
  { to: '/student/home', label: 'Asosiy', icon: Home },
  { to: '/student/homework', label: 'Vazifalar', icon: BookCheck },
  { to: '/student/books', label: 'Darslik', icon: BookOpen },
  { to: '/student/support', label: 'Support', icon: Headphones },
  { to: '/student/chat', label: 'Chat', icon: MessageCircle },
];

export default function StudentLayout() {
  const { user, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const canvasBg = isDark ? 'bg-[#060A14] text-slate-100' : 'bg-[#F8FAFC] text-slate-900';
  const surfaceBg = isDark ? 'bg-[#0E1525] border-white/[0.08]' : 'bg-white border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  return (
    <div className={`min-h-screen flex ${canvasBg}`} data-testid="student-layout">
      {/* Desktop Blue Sidebar */}
      <aside
        className={`hidden lg:flex flex-col w-[236px] shrink-0 border-r sticky top-0 h-screen ${surfaceBg}`}
      >
        <div
          className={`h-16 px-4 border-b flex items-center gap-2.5 ${
            isDark ? 'border-white/[0.08]' : 'border-slate-200'
          }`}
        >
          <Link to="/student/home" className="inline-flex items-center gap-2">
            <BlueLogo size={28} textSize={19} tone={isDark ? 'light' : 'dark'} />
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                isDark
                  ? 'bg-blue-500/12 border-blue-500/25 text-blue-300'
                  : 'bg-blue-50 border-blue-200 text-blue-700'
              }`}
            >
              O&apos;quvchi
            </span>
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="O'quvchi navigatsiya">
          {DESKTOP_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 px-3 h-10 rounded-xl text-[13.5px] font-medium transition-colors ${
                    isActive
                      ? isDark
                        ? 'bg-blue-600/18 text-blue-300'
                        : 'bg-blue-50 text-blue-700'
                      : isDark
                        ? 'text-slate-300 hover:bg-white/[0.05] hover:text-white'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`
                }
              >
                <Icon size={18} strokeWidth={1.65} className="shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div
          className={`p-3 border-t flex items-center justify-between gap-2 ${
            isDark ? 'border-white/[0.08]' : 'border-slate-200'
          }`}
        >
          <div className="min-w-0">
            <div className="text-xs font-semibold truncate">{user?.name || "O'quvchi"}</div>
            <div className={`text-[11px] tabular-nums truncate ${muted}`}>{user?.id || ''}</div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Kun va Tun"
              className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                isDark ? 'text-slate-300 hover:bg-white/[0.06]' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {isDark ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Chiqish"
              className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                isDark ? 'text-slate-400 hover:text-rose-400' : 'text-slate-500 hover:text-rose-600'
              }`}
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top mobile/compact header */}
        <header
          className={`sticky top-0 z-30 h-14 lg:h-16 border-b px-4 lg:px-6 flex items-center justify-between gap-3 ${surfaceBg}`}
        >
          <div className="flex items-center gap-2 lg:hidden">
            <Link to="/student/home">
              <BlueLogo size={26} textSize={18} tone={isDark ? 'light' : 'dark'} />
            </Link>
          </div>

          <div className="hidden lg:flex items-center gap-2 text-xs font-medium">
            <span className={muted}>Blue O&apos;quvchi kabineti</span>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/student/schedule"
              className={`lg:hidden h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 ${
                isDark ? 'border-white/[0.09] text-slate-200' : 'border-slate-200 text-slate-700'
              }`}
            >
              <CalendarDays size={13} />
              <span>Jadval</span>
            </Link>
            <Link
              to="/student/progress"
              className={`lg:hidden h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 ${
                isDark ? 'border-white/[0.09] text-slate-200' : 'border-slate-200 text-slate-700'
              }`}
            >
              <BarChart3 size={13} />
              <span>Natija</span>
            </Link>
            <Link
              to="/student/profile"
              aria-label="Profil"
              className={`w-8 h-8 rounded-lg border flex items-center justify-center ${
                isDark ? 'border-white/[0.09] text-slate-200' : 'border-slate-200 text-slate-700'
              }`}
            >
              <User size={15} />
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Kun va Tun"
              className={`w-8 h-8 rounded-lg border flex items-center justify-center ${
                isDark ? 'border-white/[0.09] text-slate-200' : 'border-slate-200 text-slate-700'
              }`}
            >
              {isDark ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Chiqish"
              className={`lg:hidden w-8 h-8 rounded-lg border flex items-center justify-center ${
                isDark ? 'border-white/[0.09] text-slate-300' : 'border-slate-200 text-slate-700'
              }`}
            >
              <LogOut size={15} />
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-5xl mx-auto px-4 lg:px-6 py-5 pb-24 lg:pb-8 overflow-x-hidden">
          <Outlet />
        </main>
      </div>

      {/* Mobile 5-button bottom navigation (Capacitor/Telegram-grade touch comfort) */}
      <nav
        aria-label="Mobil navigatsiya"
        className={`lg:hidden fixed bottom-0 inset-x-0 z-40 h-16 border-t grid grid-cols-5 px-1 ${surfaceBg}`}
      >
        {MOBILE_TABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                  isActive ? 'text-blue-500' : isDark ? 'text-slate-400' : 'text-slate-600'
                }`
              }
            >
              <Icon size={19} strokeWidth={1.75} />
              <span className="leading-none whitespace-nowrap">{tab.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
