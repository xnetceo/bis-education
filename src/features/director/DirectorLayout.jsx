import React, { useMemo, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Building2,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  LogOut,
  Moon,
  PieChart,
  Receipt,
  ShieldCheck,
  Smartphone,
  Sun,
  UserCircle2,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth, formatSafeDisplayId } from '../auth/AuthContext';
import { useTheme } from '../../shared/hooks/useTheme';
import BlueLogo from '../../shared/components/ui/BlueLogo';
import UserAvatar from '../../shared/components/ui/UserAvatar';
import { stripRoleParentheses } from '../../shared/utils/validation';

const DIRECTOR_NAV_GROUPS = [
  {
    section: 'RAHBARIYAT',
    items: [
      { to: '/director/dashboard', label: "Umumiy ko'rinish", icon: LayoutDashboard },
      { to: '/director/reports', label: 'Oylik hisobotlar', icon: BarChart3 },
      { to: '/director/adoption', label: 'Ilova statistikasi', icon: Smartphone },
      { to: '/director/activity', label: 'Xodimlar faolligi', icon: Activity },
    ],
  },
  {
    section: 'MOLIYA VA KPI',
    items: [
      { to: '/director/finance', label: 'Moliya va kassa', icon: Wallet },
      { to: '/director/expenses', label: 'Xarajatlar', icon: Receipt },
      { to: '/director/payroll', label: 'Xodimlar maoshi', icon: Users },
      { to: '/director/pnl', label: 'Foyda & ROI', icon: PieChart },
      { to: '/director/debts', label: 'Qarzlar tahlili', icon: BarChart3 },
    ],
  },
  {
    section: 'PLATFORMA',
    items: [
      { to: '/director/ops', label: 'Boshqaruv & AI', icon: ShieldCheck },
      { to: '/director/center', label: 'Markaz & Testlar', icon: Building2 },
      { to: '/director/cabinet', label: 'Kabinet', icon: UserCircle2 },
    ],
  },
];

const ALL_NAV_ITEMS = DIRECTOR_NAV_GROUPS.flatMap((g) => g.items);

const MOBILE_NAV_ITEMS = [
  { to: '/director/dashboard', label: 'Asosiy', icon: LayoutDashboard },
  { to: '/director/finance', label: 'Moliya', icon: Wallet },
  { to: '/director/reports', label: 'Hisobot', icon: BarChart3 },
  { to: '/director/activity', label: 'Faollik', icon: Activity },
  { to: '/director/cabinet', label: 'Kabinet', icon: UserCircle2 },
];

function compactName(name) {
  const parts = String(stripRoleParentheses(name) || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'Direktor';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[1][0]}.`;
}

export default function DirectorLayout() {
  const { user, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();

  const [railExpanded, setRailExpanded] = useState(() => {
    try {
      return localStorage.getItem('bis_director_rail_expanded') !== '0';
    } catch {
      return true;
    }
  });

  const toggleRail = () => {
    setRailExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('bis_director_rail_expanded', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const pageTitle = useMemo(() => {
    const match = ALL_NAV_ITEMS.find((it) => location.pathname.startsWith(it.to));
    return match ? match.label : 'Direktor paneli';
  }, [location.pathname]);

  const cleanUserName = stripRoleParentheses(user?.name) || 'Direktor';
  const safeDisplayId = formatSafeDisplayId(user?.id, user?.dbRole, user?.phone);

  const handleLogout = async () => {
    await logout();
    navigate('/login/director', { replace: true });
  };

  return (
    <div className="app-shell" data-testid="director-layout">
      {/* Desktop Rail Sidebar — exact 1:1 bis-rail design system matching ReceptionLayout */}
      <aside
        className={`bis-rail-sidebar ${railExpanded ? 'is-expanded' : ''}`}
        id="directorSidebar"
        aria-label="Rahbariyat navigatsiyasi"
      >
        <button
          type="button"
          className="bis-rail-edge-toggle"
          onClick={(e) => {
            e.stopPropagation();
            toggleRail();
          }}
          aria-label={railExpanded ? "Panelni yig'ish" : 'Panelni yoyish'}
          title={railExpanded ? "Panelni yig'ish" : 'Panelni yoyish'}
        >
          {railExpanded ? (
            <ChevronLeft size={13} strokeWidth={2} />
          ) : (
            <ChevronRight size={13} strokeWidth={2} />
          )}
        </button>

        <div className="bis-rail-header">
          <button
            type="button"
            className="bis-rail-brand"
            onClick={() => navigate('/director/dashboard')}
            title="Blue — Direktor"
          >
            <span className="bis-rail-brand-mark">
              <BlueLogo size={26} showText={false} />
            </span>
            {railExpanded && (
              <span className="bis-rail-brand-copy">
                <span className="bis-rail-brand-title">Blue</span>
                <span className="bis-rail-brand-sub">Direktor</span>
              </span>
            )}
          </button>
        </div>

        <div className="bis-rail-viewport">
          <div className="bis-rail-track">
            <div className="bis-rail-pane">
              <div className="bis-rail-scroll">
                {DIRECTOR_NAV_GROUPS.map((group, gIdx) => (
                  <React.Fragment key={group.section}>
                    {railExpanded ? (
                      <>
                        {gIdx > 0 && <div className="bis-rail-divider" />}
                        <div className="bis-rail-section-label">{group.section}</div>
                      </>
                    ) : (
                      <div className="bis-rail-divider" />
                    )}
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = location.pathname.startsWith(item.to);
                      return (
                        <div className="bis-rail-item-wrap" key={item.to}>
                          <button
                            type="button"
                            onClick={() => navigate(item.to)}
                            className={`bis-rail-item ${active ? 'is-active' : ''}`}
                            aria-label={item.label}
                            title={railExpanded ? undefined : item.label}
                            data-testid={`director-nav-${item.to.split('/').pop()}`}
                          >
                            <span className="bis-rail-icon">
                              <Icon size={16} strokeWidth={1.65} />
                            </span>
                            {railExpanded && (
                              <span className="bis-rail-item-label">{item.label}</span>
                            )}
                          </button>
                          {!railExpanded && (
                            <span className="bis-rail-tooltip">
                              <span>{item.label}</span>
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </React.Fragment>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="bis-rail-footer">
          <div className="bis-rail-footer-inner">
            {railExpanded ? (
              <>
                <button
                  type="button"
                  className="bis-rail-profile-trigger"
                  onClick={() => navigate('/director/cabinet')}
                  title={`${cleanUserName} • Kabinet`}
                >
                  <span className="bis-rail-avatar-wrap">
                    <UserAvatar
                      src={user?.avatar}
                      name={cleanUserName}
                      size={32}
                      className="bis-rail-avatar-img"
                    />
                    <span className="bis-rail-online-dot" aria-hidden="true" />
                  </span>
                  <span className="bis-rail-profile-meta">
                    <span className="bis-rail-profile-name">{compactName(cleanUserName)}</span>
                    <span className="bis-rail-profile-id tabular-nums">
                      Direktor • {safeDisplayId}
                    </span>
                  </span>
                </button>

                <div className="bis-rail-footer-actions">
                  <button
                    type="button"
                    className="bis-rail-footer-icon-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleTheme();
                    }}
                    aria-label={isDark ? 'Kunduzgi rejim' : 'Tungi rejim'}
                    title={isDark ? 'Kunduzgi rejim' : 'Tungi rejim'}
                  >
                    {isDark ? (
                      <Sun size={15} strokeWidth={1.65} />
                    ) : (
                      <Moon size={15} strokeWidth={1.65} />
                    )}
                  </button>
                  <button
                    type="button"
                    className="bis-rail-footer-icon-btn is-danger"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleLogout();
                    }}
                    aria-label="Chiqish"
                    title="Chiqish"
                  >
                    <LogOut size={15} strokeWidth={1.65} />
                  </button>
                </div>
              </>
            ) : (
              <div className="bis-rail-item-wrap">
                <button
                  type="button"
                  className="bis-rail-avatar-btn"
                  onClick={() => navigate('/director/cabinet')}
                  title={`${cleanUserName} • Kabinet`}
                  aria-label="Shaxsiy kabinet"
                >
                  <span className="bis-rail-avatar-wrap">
                    <UserAvatar
                      src={user?.avatar}
                      name={cleanUserName}
                      size={32}
                      className="bis-rail-avatar-img"
                    />
                    <span className="bis-rail-online-dot" aria-hidden="true" />
                  </span>
                </button>
                <span className="bis-rail-tooltip">
                  <span>{compactName(cleanUserName)}</span>
                </span>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Workspace — exact same shell & tokens as ReceptionLayout */}
      <div className="workspace-wrap">
        <header className="top-header">
          <div className="header-left-context min-w-0">
            <button
              type="button"
              className="header-mobile-brand"
              onClick={() => navigate('/director/dashboard')}
              aria-label="Blue — Direktor"
            >
              <BlueLogo size={24} showText={false} />
            </button>
            <span className="header-section-breadcrumb truncate text-[15px] sm:text-[16px]">
              {pageTitle}
            </span>
          </div>

          <div className="header-actions shrink-0">
            <span
              className="hidden sm:inline-flex items-center px-2.5 h-7 rounded-md text-[11px] font-medium"
              style={{
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-primary)',
                color: 'var(--text-secondary)',
              }}
            >
              Reception hisobotlari sinxron
            </span>
          </div>
        </header>

        <main className="w-full max-w-[1360px] mx-auto px-4 sm:px-6 py-5 sm:py-6 pb-24 lg:pb-8">
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Nav — exact mob-bottom-nav CSS matching ReceptionLayout */}
      <nav className="mob-bottom-nav" aria-label="Rahbariyat menyusi">
        {MOBILE_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = location.pathname.startsWith(item.to);
          return (
            <button
              key={item.to}
              type="button"
              onClick={() => navigate(item.to)}
              className={`mob-nav-btn ${active ? 'active' : ''}`}
              aria-current={active ? 'page' : undefined}
            >
              <span className="relative inline-flex items-center justify-center">
                <Icon size={20} strokeWidth={1.75} />
              </span>
              <span className="mob-nav-label">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
