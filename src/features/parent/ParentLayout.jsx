import React from 'react';
import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { Home, CalendarCheck, Wallet, Trophy, Bell, UserCircle2, LogOut, MessageSquare } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useTheme } from '../../shared/hooks/useTheme';

const SIDEBAR_ITEMS = [
  { to: '/parent/home', label: 'Asosiy', icon: Home },
  { to: '/parent/attendance', label: 'Davomat', icon: CalendarCheck },
  { to: '/parent/chat', label: 'Chat', icon: MessageSquare },
  { to: '/parent/payments', label: "To'lovlar", icon: Wallet },
  { to: '/parent/progress', label: 'Natijalar', icon: Trophy },
  { to: '/parent/notifications', label: 'Xabarlar', icon: Bell },
  { to: '/parent/profile', label: 'Profil', icon: UserCircle2 },
];

const MOBILE_ITEMS = [
  { to: '/parent/home', label: 'Asosiy', icon: Home },
  { to: '/parent/attendance', label: 'Davomat', icon: CalendarCheck },
  { to: '/parent/chat', label: 'Chat', icon: MessageSquare },
  { to: '/parent/payments', label: "To'lov", icon: Wallet },
  { to: '/parent/profile', label: 'Profil', icon: UserCircle2 },
];

export default function ParentLayout() {
  const { user, logout } = useAuth();
  const { isDark } = useTheme();
  const navigate = useNavigate();

  const shellBg = isDark ? 'bg-[#090D16] text-[#F7F8F8]' : 'bg-[#F4F6FA] text-slate-900';
  const railBg = isDark ? 'bg-[#0F1011] border-[#23252A]' : 'bg-white border-slate-200';
  const muted = isDark ? 'text-[#8A8F98]' : 'text-slate-600';

  const handleLogout = async () => {
    await logout();
    navigate('/login/parent', { replace: true });
  };

  return (
    <div className={`min-h-screen flex ${shellBg}`}>
      <aside className={`hidden lg:flex lg:flex-col w-60 shrink-0 border-r ${railBg} sticky top-0 h-screen`}>
        <div className="px-5 py-4 border-b border-inherit flex items-center gap-3">
          <img src="/icon-512.png" alt="Blue Parent" className="w-9 h-9 rounded-xl object-cover border border-slate-500/20" />
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-[-0.02em] truncate">Blue Parent</div>
            <div className={`text-[11px] truncate ${muted}`}>Ota-onalar ilovasi</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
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
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className={`p-3.5 border-t ${isDark ? 'border-[#23252A]' : 'border-slate-200'} space-y-2.5`}>
          <div className="px-1">
            <div className="text-xs font-semibold truncate">{user?.name || 'Ota-ona'}</div>
            <div className={`text-[11px] truncate ${muted}`}>{user?.id || 'P-101'}</div>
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

      <div className="flex-1 min-w-0 flex flex-col pb-20 lg:pb-0">
        <header className={`lg:hidden sticky top-0 z-30 h-14 px-4 border-b flex items-center justify-between ${railBg}`}>
          <div className="flex items-center gap-2.5">
            <img src="/icon-512.png" alt="Blue Parent" className="w-7 h-7 rounded-lg object-cover" />
            <span className="text-sm font-bold tracking-[-0.02em]">Blue Parent</span>
          </div>
          <NavLink
            to="/parent/notifications"
            className={`w-9 h-9 rounded-lg border flex items-center justify-center ${isDark ? 'border-[#23252A]' : 'border-slate-200'}`}
            aria-label="Xabarlar"
          >
            <Bell size={16} />
          </NavLink>
        </header>

        <main className="flex-1 w-full max-w-[1160px] mx-auto px-4 sm:px-6 py-5">
          <Outlet />
        </main>
      </div>

      <nav
        className={`lg:hidden fixed bottom-0 inset-x-0 z-40 h-16 border-t grid grid-cols-5 ${railBg}`}
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {MOBILE_ITEMS.map((item) => {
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

