import React, { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Coins,
  ShieldBan,
  Users,
  Server,
  KeyRound,
  Settings2,
  LogOut,
  Menu,
  X,
  Sun,
  Moon,
  ExternalLink,
  EyeOff,
  UserCircle2,
  ChevronRight,
} from 'lucide-react';
import BlueLogo from '../../shared/components/ui/BlueLogo';
import { useAuth } from '../auth/AuthContext';
import { useTheme } from '../../shared/hooks/useTheme';

const NAV_ITEMS = [
  { to: '/admin', end: true, label: 'Boshqaruv', icon: LayoutDashboard },
  { to: '/admin/ai-usage', label: 'AI Token va Moliya', icon: Coins },
  { to: '/admin/ai-limits', label: 'AI Limitlar', icon: ShieldBan },
  { to: '/admin/api-keys', label: 'API Kalitlar', icon: KeyRound },
  { to: '/admin/users', label: 'Foydalanuvchilar', icon: Users },
  { to: '/admin/settings', label: 'Markaz sozlamalari', icon: Settings2 },
  { to: '/admin/system', label: 'Tizim holati', icon: Server },
];

const TITLES = {
  '/admin': 'Boshqaruv paneli',
  '/admin/ai-usage': 'AI Token Sarfi va Oylik Hisob-Kitob',
  '/admin/ai-limits': 'AI Cheklovlar va Limitlar',
  '/admin/api-keys': 'AI API Kalitlar (Tokenlar)',
  '/admin/users': 'Foydalanuvchilar va Faollik',
  '/admin/settings': 'Markaz va Ilova Sozlamalari',
  '/admin/system': 'Tizim va Infratuzilma',
};

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [kabinetOpen, setKabinetOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate('/login/staff', { replace: true });
  };

  const title = TITLES[location.pathname] || 'Boshqaruv paneli';

  const SidebarContent = (
    <div className="flex flex-col h-full">
      <div
        className="h-14 px-4 flex items-center justify-between gap-2 shrink-0"
        style={{ borderBottom: '1px solid var(--border-primary)' }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <BlueLogo size={24} />
          <div className="min-w-0">
            <div className="text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
              Blue Control
            </div>
            <div className="text-[11px] flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
              <EyeOff size={10} />
              <span>Maxfiy admin</span>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
          style={{ color: 'var(--text-secondary)' }}
          aria-label="Menyuni yopish"
        >
          <X size={18} />
        </button>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className="flex items-center gap-2.5 h-9 px-3 rounded-lg text-[13px] font-medium transition-colors"
              style={({ isActive }) => ({
                background: isActive ? 'var(--bg-secondary)' : 'transparent',
                color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                border: isActive ? '1px solid var(--border-primary)' : '1px solid transparent',
              })}
            >
              <Icon size={16} strokeWidth={1.9} />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}

        <div className="pt-4 mt-4 space-y-1" style={{ borderTop: '1px solid var(--border-primary)' }}>
          <div
            className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text-secondary)' }}
          >
            Portallarni tekshirish
          </div>
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              navigate('/reception/dashboard');
            }}
            className="w-full flex items-center justify-between gap-2 h-9 px-3 rounded-lg text-[13px] font-medium cursor-pointer transition-colors"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span>Reception oynasi</span>
            <ExternalLink size={13} />
          </button>
        </div>
      </nav>

      <div className="p-3 space-y-2 shrink-0" style={{ borderTop: '1px solid var(--border-primary)' }}>
        <div className="px-2 py-1.5">
          <div className="text-xs font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
            {user?.name || 'Tizim Egasi'}
          </div>
          <div className="text-[11px] truncate tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            {user?.id || 'ADM-ROOT'}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleTheme}
            className="flex-1 h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
            style={{
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-primary)',
            }}
          >
            {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
            <span>{theme === 'dark' ? 'Yorug‘' : 'Tungi'}</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
            style={{
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-primary)',
              color: 'var(--danger, #DC2626)',
            }}
            title="Chiqish"
          >
            <LogOut size={13} />
            <span>Chiqish</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div
      className="min-h-screen flex"
      style={{ background: 'var(--bg-primary)', color: 'var(--text-primary)' }}
    >
      {/* Desktop Sidebar */}
      <aside
        className="hidden lg:block w-60 shrink-0 sticky top-0 h-screen"
        style={{
          background: 'var(--bg-card)',
          borderRight: '1px solid var(--border-primary)',
        }}
      >
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-black/50 flex"
          onClick={() => setMobileOpen(false)}
        >
          <aside
            className="w-64 h-full"
            style={{ background: 'var(--bg-card)', borderRight: '1px solid var(--border-primary)' }}
            onClick={(e) => e.stopPropagation()}
          >
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header
          className="h-14 px-4 lg:px-6 flex items-center justify-between gap-3 sticky top-0 z-30 shrink-0"
          style={{
            background: 'var(--bg-card)',
            borderBottom: '1px solid var(--border-primary)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer"
              style={{
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-primary)',
                color: 'var(--text-primary)',
              }}
              aria-label="Menyu"
            >
              <Menu size={17} />
            </button>
            <h1 className="text-[15px] font-semibold truncate">{title}</h1>
          </div>
          <div
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium"
            style={{
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-secondary)',
            }}
          >
            <EyeOff size={12} />
            <span>Boshqa rollarga ko&apos;rinmaydi</span>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 pb-20 lg:pb-6 max-w-[1440px] w-full mx-auto">
          <Outlet />
        </main>
      </div>

      {/* Unified Mobile 5-Tab Bottom Navigation matching Teacher/Reception/Student */}
      <nav className="mobile-bottom-nav lg:!hidden" aria-label="Admin mobil navigatsiya">
        {[
          { to: '/admin', label: 'Boshqaruv', icon: LayoutDashboard, end: true },
          { to: '/admin/ai-usage', label: 'Tokenlar', icon: Coins },
          { to: '/admin/ai-limits', label: 'Limitlar', icon: ShieldBan },
          { to: '/admin/api-keys', label: 'Kalitlar', icon: KeyRound },
        ].map((item) => {
          const Icon = item.icon;
          const active = item.end ? location.pathname === item.to : location.pathname.startsWith(item.to);
          return (
            <button
              key={item.to}
              type="button"
              onClick={() => {
                setKabinetOpen(false);
                navigate(item.to);
              }}
              className={`mob-nav-btn ${active && !kabinetOpen ? 'active' : ''}`}
            >
              <Icon size={20} strokeWidth={1.75} />
              <span className="mob-nav-label">{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setKabinetOpen((v) => !v)}
          className={`mob-nav-btn ${
            kabinetOpen || ['/admin/users', '/admin/settings', '/admin/system'].some((p) => location.pathname.startsWith(p))
              ? 'active'
              : ''
          }`}
        >
          <UserCircle2 size={20} strokeWidth={1.75} />
          <span className="mob-nav-label">Kabinet</span>
        </button>
      </nav>

      {/* Mobile Kabinet Hub matching Teacher's clean grouped list */}
      {kabinetOpen && (
        <div
          className="fixed inset-0 z-[410] lg:hidden overflow-y-auto pb-20 p-4"
          style={{ background: 'var(--bg-primary)', color: 'var(--text-primary)' }}
        >
          <div className="mob-prof-hero-card">
            <div className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0" style={{ background: 'var(--accent-primary)', color: '#FFFFFF' }}>
              <UserCircle2 size={24} />
            </div>
            <div className="mob-prof-hero-meta flex-1 min-w-0">
              <div className="mob-prof-hero-name">{user?.name || 'Tizim Egasi'}</div>
              <div className="mob-prof-hero-phone tabular-nums">{user?.id || 'ADM-ROOT'} · Maxfiy admin</div>
            </div>
            <button
              type="button"
              onClick={() => setKabinetOpen(false)}
              className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
              style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-primary)' }}
              aria-label="Yopish"
            >
              <X size={16} />
            </button>
          </div>

          <div className="mob-prof-section-title">BOSHQARUV</div>
          <div className="mob-prof-group-card">
            {[
              { to: '/admin/users', label: 'Foydalanuvchilar', icon: Users, color: '#2563EB' },
              { to: '/admin/settings', label: 'Markaz sozlamalari', icon: Settings2, color: '#4F46E5' },
              { to: '/admin/system', label: 'Tizim holati', icon: Server, color: '#0D9488' },
              { to: '/reception/dashboard', label: 'Reception oynasi', icon: ExternalLink, color: '#D97706' },
            ].map((row, idx) => {
              const Icon = row.icon;
              return (
                <React.Fragment key={row.to}>
                  {idx > 0 && <div className="mob-prof-divider" />}
                  <button
                    type="button"
                    className="mob-prof-row"
                    onClick={() => {
                      setKabinetOpen(false);
                      navigate(row.to);
                    }}
                  >
                    <span className="mob-prof-squircle" style={{ background: row.color }}>
                      <Icon size={18} strokeWidth={2.1} color="#FFFFFF" />
                    </span>
                    <span className="mob-prof-row-label">{row.label}</span>
                    <ChevronRight size={19} className="mob-prof-chevron" />
                  </button>
                </React.Fragment>
              );
            })}
          </div>

          <div className="mob-prof-section-title">SOZLAMALAR</div>
          <div className="mob-prof-group-card">
            <button type="button" className="mob-prof-row" onClick={toggleTheme}>
              <span className="mob-prof-squircle" style={{ background: '#111827' }}>
                {theme === 'dark' ? <Sun size={18} color="#FBBF24" /> : <Moon size={18} color="#FFFFFF" />}
              </span>
              <span className="mob-prof-row-label">Ko&apos;rinish</span>
              <span className="mob-prof-row-value">{theme === 'dark' ? 'Tungi' : 'Kunduzgi'}</span>
              <ChevronRight size={19} className="mob-prof-chevron" />
            </button>
            <div className="mob-prof-divider" />
            <button type="button" className="mob-prof-row" onClick={handleLogout}>
              <span className="mob-prof-squircle" style={{ background: '#DC2626' }}>
                <LogOut size={18} color="#FFFFFF" />
              </span>
              <span className="mob-prof-row-label" style={{ color: '#DC2626' }}>Chiqish</span>
              <ChevronRight size={19} className="mob-prof-chevron" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

