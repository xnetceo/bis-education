import React, { useEffect, useState, useCallback } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  PhoneCall,
  Users,
  GraduationCap,
  Layers,
  Headphones,
  MessageSquareText,
  Sparkles,
  Sun,
  Moon,
  LogOut,
  Search,
  Plus,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  ArrowUpRight,
} from 'lucide-react';
import BlueLogo from '../../shared/components/ui/BlueLogo';
import { useAuth } from '../auth/AuthContext';
import { useTheme } from '../../shared/hooks/useTheme';
import receptionApi from '../../services/receptionApi';
import ReceptionAiPanel from './ReceptionAiPanel';

export default function ReceptionLayout() {
  const { user, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

  const [collapsed, setCollapsed] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [badges, setBadges] = useState({ unexcused: 0, tickets: 0 });
  const [refreshTick, setRefreshTick] = useState(0);

  const loadBadges = useCallback(async () => {
    try {
      const data = await receptionApi.getOverview();
      if (data?.kpis) {
        setBadges({
          unexcused: Number(data.kpis.unexcusedCount || 0),
          tickets: Number(data.kpis.openTicketsCount || 0),
        });
      }
    } catch {
      // keep existing badge values
    }
  }, []);

  useEffect(() => {
    loadBadges();
  }, [loadBadges, refreshTick, location.pathname]);

  const dbRole = String(user?.dbRole || user?.role || '').toLowerCase();
  const canSwitchToTeacherPanel = ['admin', 'director', 'super_admin', 'owner'].includes(dbRole);

  const navSections = [
    {
      heading: 'ASOSIY',
      items: [
        { to: '/reception/dashboard', label: 'Boshqaruv', icon: LayoutDashboard },
        {
          to: '/reception/calls',
          label: "Qo'ng'iroq navbati",
          icon: PhoneCall,
          badge: badges.unexcused,
          badgeTone: 'danger',
        },
      ],
    },
    {
      heading: 'BOSHQARUV',
      items: [
        { to: '/reception/students', label: "O'quvchilar", icon: Users },
        { to: '/reception/teachers', label: 'Ustozlar', icon: GraduationCap },
        { to: '/reception/groups', label: 'Guruhlar', icon: Layers },
        {
          to: '/reception/tickets',
          label: 'Shikoyat & Support',
          icon: Headphones,
          badge: badges.tickets,
          badgeTone: 'amber',
        },
      ],
    },
    {
      heading: 'TIZIM',
      items: [{ to: '/reception/sms', label: 'SMS jurnali', icon: MessageSquareText }],
    },
  ];

  const handleGlobalSearchSubmit = (e) => {
    e.preventDefault();
    const q = globalSearch.trim();
    if (!q) return;
    navigate(`/reception/students?q=${encodeURIComponent(q)}`);
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const canvasBg = isDark ? 'bg-[#060A14] text-slate-100' : 'bg-[#F8FAFC] text-slate-900';
  const surfaceBg = isDark
    ? 'bg-[#0E1525] border-white/[0.08]'
    : 'bg-white border-slate-200';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <div className={`min-h-screen flex ${canvasBg}`} data-testid="reception-layout">
      {/* Desktop collapsible sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r transition-[width] duration-200 sticky top-0 h-screen ${surfaceBg} ${
          collapsed ? 'w-[64px]' : 'w-[248px]'
        }`}
      >
        {/* Brand Header */}
        <div
          className={`h-16 px-3.5 border-b flex items-center justify-between gap-2 ${
            isDark ? 'border-white/[0.08]' : 'border-slate-200'
          }`}
        >
          <Link to="/reception/dashboard" className="inline-flex items-center gap-2 min-w-0">
            <BlueLogo size={28} textSize={19} showText={!collapsed} tone={isDark ? 'light' : 'dark'} />
            {!collapsed && (
              <span
                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                  isDark
                    ? 'bg-blue-500/12 border-blue-500/25 text-blue-300'
                    : 'bg-blue-50 border-blue-200 text-blue-700'
                }`}
              >
                Reception
              </span>
            )}
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Yon panelni kengaytirish' : "Yon panelni yig'ish"}
            className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
              isDark ? 'text-slate-400 hover:bg-white/[0.06] hover:text-white' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            {collapsed ? <PanelLeftOpen size={15} strokeWidth={1.7} /> : <PanelLeftClose size={15} strokeWidth={1.7} />}
          </button>
        </div>

        {/* Navigation Sections */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5" aria-label="Reception navigatsiya">
          {navSections.map((section) => (
            <div key={section.heading}>
              {!collapsed && (
                <div className={`px-2.5 mb-1.5 text-[10.5px] font-semibold tracking-wider ${mutedText}`}>
                  {section.heading}
                </div>
              )}
              <div className="space-y-0.5">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      title={collapsed ? item.label : undefined}
                      className={({ isActive }) =>
                        `flex items-center justify-between gap-2.5 px-2.5 h-10 rounded-xl text-[13.5px] font-medium transition-colors ${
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
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon size={18} strokeWidth={1.65} className="shrink-0" />
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </span>
                      {!collapsed && item.badge > 0 && (
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[11px] font-semibold tabular-nums shrink-0 ${
                            item.badgeTone === 'danger'
                              ? isDark
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-rose-100 text-rose-700'
                              : isDark
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-amber-100 text-amber-700'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Bottom Switch + Profile */}
        <div
          className={`p-3 border-t space-y-2 ${
            isDark ? 'border-white/[0.08]' : 'border-slate-200'
          }`}
        >
          {canSwitchToTeacherPanel && !collapsed && (
            <Link
              to="/app/home"
              className={`w-full h-9 px-3 rounded-xl border text-xs font-medium flex items-center justify-between transition-colors ${
                isDark
                  ? 'border-white/[0.09] text-slate-200 hover:bg-white/[0.05]'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span>Ustoz paneli</span>
              <ArrowUpRight size={14} strokeWidth={1.8} />
            </Link>
          )}
          <div className="flex items-center justify-between gap-2 px-1">
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">{user?.name || 'Reception'}</div>
                <div className={`text-[11px] truncate ${mutedText}`}>{user?.id || 'Staff'}</div>
              </div>
            )}
            <button
              type="button"
              onClick={handleLogout}
              title="Chiqish"
              aria-label="Chiqish"
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                isDark ? 'text-slate-400 hover:bg-rose-500/15 hover:text-rose-300' : 'text-slate-500 hover:bg-rose-50 hover:text-rose-600'
              }`}
            >
              <LogOut size={16} strokeWidth={1.7} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar */}
        <header
          className={`sticky top-0 z-30 h-16 border-b px-4 lg:px-6 flex items-center justify-between gap-3 ${surfaceBg}`}
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <Link to="/reception/dashboard" className="lg:hidden inline-flex items-center gap-2 shrink-0">
              <BlueLogo size={26} textSize={18} tone={isDark ? 'light' : 'dark'} />
            </Link>

            <form
              onSubmit={handleGlobalSearchSubmit}
              className="hidden sm:flex items-center relative max-w-md w-full"
            >
              <Search
                size={15}
                strokeWidth={1.75}
                className={`absolute left-3 pointer-events-none ${mutedText}`}
              />
              <input
                type="text"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="O'quvchi, telefon yoki ID qidirish..."
                className={`w-full h-9 pl-9 pr-3 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${
                  isDark
                    ? 'bg-[#060A14] border-white/[0.09] text-white placeholder:text-slate-400'
                    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-500'
                }`}
              />
            </form>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              id="btnReceptionNewStudent"
              onClick={() => navigate('/reception/students?new=1')}
              className="h-9 px-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs sm:text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Plus size={15} strokeWidth={2.2} />
              <span className="hidden sm:inline">Yangi o&apos;quvchi</span>
              <span className="sm:hidden">Yangi</span>
            </button>

            <button
              type="button"
              id="btnReceptionOpenAi"
              onClick={() => setAiOpen(true)}
              className={`h-9 px-3 rounded-xl border text-xs sm:text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                isDark
                  ? 'bg-blue-500/12 border-blue-500/30 text-blue-300 hover:bg-blue-500/20'
                  : 'bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100'
              }`}
            >
              <Sparkles size={15} strokeWidth={1.75} />
              <span>Blue AI</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Kun va Tun rejimi"
              className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors ${
                isDark
                  ? 'border-white/[0.09] text-slate-200 hover:bg-white/[0.06]'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {isDark ? <Sun size={16} strokeWidth={1.7} /> : <Moon size={16} strokeWidth={1.7} />}
            </button>

            <button
              type="button"
              onClick={handleLogout}
              aria-label="Chiqish"
              className={`lg:hidden w-9 h-9 rounded-xl border flex items-center justify-center transition-colors ${
                isDark
                  ? 'border-white/[0.09] text-slate-300 hover:bg-white/[0.06]'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <LogOut size={16} strokeWidth={1.7} />
            </button>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 w-full max-w-[1400px] mx-auto px-4 lg:px-6 py-5 pb-24 lg:pb-8 overflow-x-hidden">
          <Outlet
            context={{
              openAi: () => setAiOpen(true),
              refreshTick,
              triggerRefresh: () => setRefreshTick((t) => t + 1),
            }}
          />
        </main>
      </div>

      {/* Mobile Bottom Navigation (5 clean, non-truncated buttons) */}
      <nav
        aria-label="Mobil navigatsiya"
        className={`lg:hidden fixed bottom-0 inset-x-0 z-40 h-16 border-t grid grid-cols-5 px-1 ${surfaceBg}`}
      >
        {[
          { to: '/reception/dashboard', label: 'Asosiy', icon: LayoutDashboard },
          { to: '/reception/calls', label: "Qo'ng'iroq", icon: PhoneCall, badge: badges.unexcused },
          { to: '/reception/students', label: "O'quvchi", icon: Users },
          { to: '/reception/teachers', label: 'Ustoz', icon: GraduationCap },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={({ isActive }) =>
                `relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                  isActive
                    ? 'text-blue-500'
                    : isDark
                      ? 'text-slate-400'
                      : 'text-slate-600'
                }`
              }
            >
              <span className="relative">
                <Icon size={19} strokeWidth={1.75} />
                {tab.badge > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {tab.badge > 99 ? '99+' : tab.badge}
                  </span>
                )}
              </span>
              <span className="leading-none whitespace-nowrap">{tab.label}</span>
            </NavLink>
          );
        })}

        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            isDark ? 'text-slate-400' : 'text-slate-600'
          }`}
        >
          <Menu size={19} strokeWidth={1.75} />
          <span className="leading-none whitespace-nowrap">Menyu</span>
        </button>
      </nav>

      {/* Mobile "Menyu" Drawer */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/50 flex items-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className={`w-full rounded-t-2xl border-t p-5 space-y-2 ${surfaceBg}`}>
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-semibold">Qo&apos;shimcha bo&apos;limlar</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center"
                aria-label="Yopish"
              >
                <X size={18} />
              </button>
            </div>
            {[
              { to: '/reception/groups', label: 'Guruhlar', icon: Layers },
              { to: '/reception/tickets', label: 'Shikoyat & Support', icon: Headphones },
              { to: '/reception/sms', label: 'SMS jurnali', icon: MessageSquareText },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center gap-3 px-3.5 h-11 rounded-xl text-sm font-medium ${
                    isDark ? 'hover:bg-white/[0.06]' : 'hover:bg-slate-100'
                  }`}
                >
                  <Icon size={18} strokeWidth={1.7} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
            {canSwitchToTeacherPanel && (
              <Link
                to="/app/home"
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center justify-between px-3.5 h-11 rounded-xl text-sm font-medium border ${
                  isDark ? 'border-white/[0.08]' : 'border-slate-200'
                }`}
              >
                <span>Ustoz paneliga o&apos;tish</span>
                <ArrowUpRight size={16} />
              </Link>
            )}
          </div>
        </div>
      )}

      {/* Slide-over Blue Reception AI Panel */}
      <ReceptionAiPanel
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        onDataChanged={() => setRefreshTick((t) => t + 1)}
      />
    </div>
  );
}
