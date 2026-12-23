import React, { useMemo } from 'react';
import { Outlet, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Building2, LayoutDashboard, Wallet, BarChart3, Smartphone, Activity, UserCircle2, ArrowUpRight, LogOut } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useTheme } from '../../shared/hooks/useTheme';

const SIDEBAR_ITEMS = [
  { to: '/director/dashboard', label: "Umumiy ko'rinish", icon: LayoutDashboard },
  { to: '/director/finance', label: 'Moliya va kassa', icon: Wallet },
  { to: '/director/expenses', label: 'Xarajatlar & Kassa', icon: Wallet },
  { to: '/director/payroll', label: 'Xodimlar maoshi (KPI)', icon: BarChart3 },
  { to: '/director/pnl', label: 'Foyda & Marketing ROI', icon: BarChart3 },
  { to: '/director/debts', label: 'Qarzlar tahlili', icon: BarChart3 },
  { to: '/director/reports', label: 'Oylik hisobotlar', icon: BarChart3 },
  { to: '/director/adoption', label: 'Ilova qamrovi', icon: Smartphone },
  { to: '/director/center', label: 'Markaz & Testlar', icon: Building2 },
  { to: '/director/activity', label: 'Xodimlar faolligi', icon: Activity },
  { to: '/director/cabinet', label: 'Kabinet', icon: UserCircle2 },
];

const MOBILE_NAV_ITEMS = [
  { to: '/director/dashboard', label: 'Asosiy', icon: LayoutDashboard },
  { to: '/director/finance', label: 'Moliya', icon: Wallet },
  { to: '/director/adoption', label: 'Qamrov', icon: Smartphone },
  { to: '/director/activity', label: 'Faollik', icon: Activity },
  { to: '/director/cabinet', label: 'Kabinet', icon: UserCircle2 },
];

export default function DirectorLayout() {
  const { user, logout } = useAuth();
  const { isDark } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();

  const currentTitle = useMemo(() => {
    const match = SIDEBAR_ITEMS.find((it) => location.pathname.startsWith(it.to));
    return match ? match.label : 'Direktor paneli';
  }, [location.pathname]);

  const shellBg = isDark ? 'bg-[#090D16] text-[#F7F8F8]' : 'bg-[#F4F6FA] text-slate-900';
  const railBg = isDark ? 'bg-[#0F1011] border-[#23252A]' : 'bg-white border-slate-200';
  const muted = isDark ? 'text-[#8A8F98]' : 'text-slate-600';

  const handleLogout = async () => {
    await logout();
    navigate('/login/director', { replace: true });
  };

  return (
    <div className={`min-h-screen flex ${shellBg}`}>
      {/* Desktop Executive Sidebar */}
      <aside className={`hidden lg:flex lg:flex-col w-64 shrink-0 border-r ${railBg} sticky top-0 h-screen`}>
        <div className="px-5 py-4 border-b border-inherit flex items-center gap-3">
          <img
            src="/icon-512.png"
            alt="Blue"
            className="w-9 h-9 rounded-xl object-cover border border-slate-500/20"
          />
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-[-0.02em] truncate">Blue Director</div>
            <div className={`text-[11px] truncate ${muted}`}>Rahbariyat boshqaruv markazi</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {SIDEBAR_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13px] font-medium transition-colors ${
                    isActive
                      ? 'bg-[#2563EB] text-white'
                      : isDark
                        ? 'text-[#D0D6E0] hover:bg-white/[0.06]'
                        : 'text-slate-700 hover:bg-slate-100'
                  }`
                }
              >
                <Icon size={16} strokeWidth={1.85} />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}

          <div className={`pt-4 mt-4 border-t ${isDark ? 'border-[#23252A]' : 'border-slate-200'}`}>
            <button
              type="button"
              onClick={() => navigate('/reception/dashboard')}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                isDark ? 'text-[#8A8F98] hover:bg-white/[0.05] hover:text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span>Reception & CRM</span>
              <ArrowUpRight size={14} />
            </button>
          </div>
        </nav>

        <div className={`p-3.5 border-t ${isDark ? 'border-[#23252A]' : 'border-slate-200'} space-y-2.5`}>
          <div className="flex items-center gap-2.5 px-1">
            <div className="w-8 h-8 rounded-lg bg-[#2563EB]/15 text-[#2563EB] flex items-center justify-center text-xs font-bold shrink-0">
              {String(user?.name || 'D').slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold truncate">{user?.name || 'Direktor'}</div>
              <div className={`text-[10.5px] truncate ${muted}`}>{user?.id || 'D-01'} · Direktor</div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full h-8 rounded-lg text-xs font-medium border border-rose-500/25 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut size={13} />
            <span>Chiqish</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col pb-20 lg:pb-0">
        <header className={`lg:hidden sticky top-0 z-30 h-14 px-4 border-b flex items-center justify-between ${railBg}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="/icon-512.png" alt="Blue" className="w-7 h-7 rounded-lg object-cover shrink-0" />
            <span className="text-sm font-semibold truncate">{currentTitle}</span>
          </div>
          <span className={`text-[11px] font-medium px-2 py-0.5 rounded border shrink-0 ${isDark ? 'border-[#23252A] text-[#8A8F98]' : 'border-slate-200 text-slate-600'}`}>
            Direktor
          </span>
        </header>

        <main className="flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-6 py-5 sm:py-6">
          <Outlet />
        </main>
      </div>

      {/* Mobile 5-Tab Bottom Navigation (zero truncation!) */}
      <nav
        className={`lg:hidden fixed bottom-0 inset-x-0 z-40 h-16 border-t grid grid-cols-5 ${railBg}`}
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {MOBILE_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-1 text-[10.5px] font-medium ${
                  isActive ? 'text-[#2563EB]' : muted
                }`
              }
            >
              <Icon size={18} strokeWidth={1.8} />
              <span className="leading-none whitespace-nowrap">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}

