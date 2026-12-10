import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  MessageSquare,
  PhoneCall,
  CalendarCheck,
  Users,
  Layers,
  GraduationCap,
  BookOpen,
  Wallet,
  Headphones,
  MessageSquareText,
  Sparkles,
  Search,
  Plus,
  Sun,
  Moon,
  LogOut,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  MoreHorizontal,
  X,
} from 'lucide-react';
import BlueLogo from '../../shared/components/ui/BlueLogo';
import { useTheme } from '../../shared/hooks/useTheme';
import {
  useAuth,
  formatRoleLabelUz,
  formatSafeDisplayId,
} from '../auth/AuthContext';
import { usePlatform } from '../platform/PlatformContext';
import receptionApi from '../../services/receptionApi';
import ReceptionAiPanel from './ReceptionAiPanel';

const NAV_GROUPS = [
  {
    section: 'ASOSIY',
    items: [
      { to: '/reception/dashboard', label: 'Boshqaruv', icon: LayoutDashboard },
      { to: '/reception/messages', label: 'Xabarlar', icon: MessageSquare, badgeKey: 'messages' },
      { to: '/reception/calls', label: "Qo'ng'iroqlar", icon: PhoneCall, badgeKey: 'calls' },
      { to: '/reception/trials', label: 'Sinov darslari', icon: CalendarCheck, badgeKey: 'trials' },
    ],
  },
  {
    section: "O'QUV JARAYONI",
    items: [
      { to: '/reception/students', label: "O'quvchilar", icon: Users },
      { to: '/reception/groups', label: 'Guruhlar', icon: Layers },
      { to: '/reception/teachers', label: 'Ustozlar', icon: GraduationCap },
      { to: '/reception/library', label: 'Kutubxona', icon: BookOpen },
    ],
  },
  {
    section: 'MOLIYA VA NAZORAT',
    items: [
      { to: '/reception/finance', label: 'Moliya va Oylik', icon: Wallet },
      { to: '/reception/tickets', label: 'Shikoyat & Support', icon: Headphones },
      { to: '/reception/sms', label: 'SMS & Kirish', icon: MessageSquareText },
    ],
  },
];

const SCREEN_TITLES = {
  '/reception/dashboard': 'Boshqaruv markazi',
  '/reception/messages': 'Xabarlar',
  '/reception/calls': "Qo'ng'iroq navbati",
  '/reception/trials': 'Sinov darslari',
  '/reception/students': "O'quvchilar",
  '/reception/groups': 'Guruhlar',
  '/reception/teachers': 'Ustozlar',
  '/reception/library': 'Markaz kutubxonasi',
  '/reception/finance': 'Moliya va Oylik',
  '/reception/tickets': 'Shikoyat va Support',
  '/reception/sms': 'SMS va Kirish',
};

function getInitials(name, fallback = 'B') {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return fallback;
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

function compactName(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'Qabulxona';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[1][0]?.toUpperCase() || ''}.`;
}

export default function ReceptionLayout() {
  const { isDark, toggleTheme } = useTheme();
  const { user, logout } = useAuth();
  const platform = usePlatform();
  const navigate = useNavigate();
  const location = useLocation();
  const railRef = useRef(null);

  const [railExpanded, setRailExpanded] = useState(() => {
    try {
      const saved = localStorage.getItem('blue_reception_rail_expanded');
      if (saved === '0') return false;
      return true;
    } catch {
      return true;
    }
  });
  const [aiOpen, setAiOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [unexcusedCount, setUnexcusedCount] = useState(0);
  const [uncontactedTrialsCount, setUncontactedTrialsCount] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);

  const isChatRoute = location.pathname === '/reception/messages';
  const dbRole = String(user?.dbRole || '').toLowerCase();
  const canOpenTeacherPanel = ['director', 'admin', 'super_admin', 'owner'].includes(dbRole);
  const roleLabel = formatRoleLabelUz(user?.dbRole, user?.role);
  const safeDisplayId = formatSafeDisplayId(user?.id, user?.dbRole, user?.phone);
  const initials = getInitials(user?.name, 'B');

  const unreadMessagesCount = useMemo(() => {
    const meta = platform?.chatMeta || {};
    return Object.values(meta).reduce((sum, m) => sum + (Number(m?.unreadCount) || 0), 0);
  }, [platform?.chatMeta]);

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  const toggleRail = useCallback(() => {
    setRailExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('blue_reception_rail_expanded', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  // Match AppLayout.jsx full-bleed chat mode behavior
  useEffect(() => {
    document.body.classList.toggle('in-chat-mode', isChatRoute);
    return () => {
      document.body.classList.remove('in-chat-mode');
    };
  }, [isChatRoute]);

  // Keep badges fresh
  const loadBadges = useCallback(async () => {
    try {
      const res = await receptionApi.getOverview();
      setUnexcusedCount(Number(res?.kpis?.unexcusedCount || 0));
      setUncontactedTrialsCount(Number(res?.kpis?.uncontactedTrialsCount || 0));
    } catch {
      // ignore background poll errors
    }
  }, []);

  useEffect(() => {
    loadBadges();
    const timer = setInterval(loadBadges, 60000);
    return () => clearInterval(timer);
  }, [loadBadges, refreshTick]);

  // ⌘K / Ctrl+K shortcut & Escape close
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setCmdOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Click empty space inside sidebar toggles rail just like AppLayout.jsx
  const handleSidebarEmptySpaceClick = useCallback(
    (e) => {
      if (e.target.closest('button, a, input, [role="button"]')) return;
      toggleRail();
    },
    [toggleRail]
  );

  // Clicking outside expanded rail on narrower desktops collapses it cleanly if <= 1180px
  useEffect(() => {
    const onDocClick = (e) => {
      if (!railExpanded || window.innerWidth > 1180) return;
      if (railRef.current && !railRef.current.contains(e.target)) {
        setRailExpanded(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [railExpanded]);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const pageTitle = SCREEN_TITLES[location.pathname] || 'Boshqaruv markazi';

  const allNavItems = useMemo(
    () => NAV_GROUPS.flatMap((g) => g.items.map((item) => ({ ...item, section: g.section }))),
    []
  );

  const filteredCmdItems = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase();
    const quickActions = [
      { to: '/reception/students?new=1', label: "+ Yangi o'quvchi qo'shish", section: 'TEZKOR', icon: Plus },
      { to: '/reception/trials?new=1', label: '+ Yangi sinov darsi belgilash', section: 'TEZKOR', icon: CalendarCheck },
      { to: '/reception/finance?pay=1', label: "+ To'lov qabul qilish", section: 'TEZKOR', icon: Wallet },
    ];
    const pool = [...allNavItems, ...quickActions];
    if (!q) return pool;
    return pool.filter((item) => item.label.toLowerCase().includes(q) || item.section.toLowerCase().includes(q));
  }, [allNavItems, cmdQuery]);

  const getBadgeCount = (badgeKey) => {
    if (badgeKey === 'messages') return unreadMessagesCount;
    if (badgeKey === 'calls') return unexcusedCount;
    if (badgeKey === 'trials') return uncontactedTrialsCount;
    return 0;
  };

  return (
    <div className="app-shell" data-testid="reception-layout">
      {/* Desktop Rail Sidebar — 1:1 with AppLayout.jsx */}
      <aside
        ref={railRef}
        className={`bis-rail-sidebar ${railExpanded ? 'is-expanded' : ''}`}
        id="desktopSidebar"
        onClick={handleSidebarEmptySpaceClick}
        aria-label="Qabulxona navigatsiyasi"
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

        {/* Brand Header — 1:1 with AppLayout.jsx */}
        <div className="bis-rail-header">
          <button
            type="button"
            className="bis-rail-brand"
            onClick={() => navigate('/reception/dashboard')}
            title="Blue Qabulxona"
          >
            <span className="bis-rail-brand-mark">
              <BlueLogo size={26} showText={false} />
            </span>
            {railExpanded && (
              <span className="bis-rail-brand-copy">
                <span className="bis-rail-brand-title">Blue</span>
                <span className="bis-rail-brand-sub">{roleLabel}</span>
              </span>
            )}
          </button>
        </div>

        {/* Scrollable Rail Nav */}
        <div className="bis-rail-viewport">
          <div className="bis-rail-track">
            <div className="bis-rail-pane">
              <div className="bis-rail-scroll">
                {/* Blue AI Button */}
                <div className="bis-rail-agent-slot">
                  <button
                    type="button"
                    className={`bis-rail-agent-btn ${aiOpen ? 'is-active' : ''}`}
                    onClick={() => setAiOpen(true)}
                    title="Blue AI Yordamchi"
                    data-testid="reception-ai-trigger"
                  >
                    <span className="bis-rail-agent-icon">
                      <Sparkles size={16} strokeWidth={1.65} />
                    </span>
                    <span className="bis-rail-agent-label">Blue AI</span>
                  </button>
                </div>

                {NAV_GROUPS.map((group, gIdx) => (
                  <React.Fragment key={group.section}>
                    {gIdx > 0 && <div className="bis-rail-divider" />}
                    <div className="bis-rail-section-label">{group.section}</div>
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = location.pathname === item.to;
                      const badge = getBadgeCount(item.badgeKey);
                      return (
                        <div className="bis-rail-item-wrap" key={item.to}>
                          <button
                            type="button"
                            onClick={() => navigate(item.to)}
                            className={`bis-rail-item ${active ? 'is-active' : ''}`}
                            title={item.label}
                            data-testid={`reception-nav-${item.to.split('/').pop()}`}
                          >
                            <span className="bis-rail-item-icon">
                              <Icon size={17} strokeWidth={1.65} />
                              {!railExpanded && badge > 0 && (
                                <span
                                  className="absolute -top-1 -right-1 w-2 h-2 rounded-full"
                                  style={{
                                    background:
                                      item.badgeKey === 'calls' ? 'var(--danger)' : 'var(--accent-primary)',
                                  }}
                                />
                              )}
                            </span>
                            <span className="bis-rail-item-label">{item.label}</span>
                            {railExpanded && badge > 0 && (
                              <span
                                className="ml-auto px-1.5 py-0.5 rounded-md text-[11px] font-semibold tabular-nums"
                                style={{
                                  background:
                                    item.badgeKey === 'calls'
                                      ? 'var(--danger-soft)'
                                      : 'var(--accent-soft)',
                                  color:
                                    item.badgeKey === 'calls'
                                      ? 'var(--danger)'
                                      : 'var(--accent-primary)',
                                }}
                              >
                                {badge}
                              </span>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </React.Fragment>
                ))}

                {canOpenTeacherPanel && (
                  <>
                    <div className="bis-rail-divider" />
                    <div className="bis-rail-item-wrap">
                      <button
                        type="button"
                        onClick={() => navigate('/app/home')}
                        className="bis-rail-item"
                        title="Ustoz paneliga o'tish"
                      >
                        <span className="bis-rail-item-icon">
                          <ArrowUpRight size={17} strokeWidth={1.65} />
                        </span>
                        <span className="bis-rail-item-label">Ustoz paneli</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer — Profile + Theme + Logout (1:1 with AppLayout.jsx) */}
        <div className="bis-rail-footer">
          <div className="bis-rail-footer-inner">
            {railExpanded ? (
              <>
                <button
                  type="button"
                  className="bis-rail-profile-trigger"
                  onClick={() => navigate('/reception/dashboard')}
                  title={`${user?.name || roleLabel} (${safeDisplayId})`}
                >
                  <span className="bis-rail-avatar-wrap">
                    {user?.avatar ? (
                      <img
                        src={user.avatar}
                        alt={user.name || roleLabel}
                        className="bis-rail-avatar-img"
                      />
                    ) : (
                      <span className="bis-rail-avatar-initials">{initials}</span>
                    )}
                    <span className="bis-rail-online-dot" aria-hidden="true" />
                  </span>
                  <span className="bis-rail-profile-meta">
                    <span className="bis-rail-profile-name">{compactName(user?.name)}</span>
                    <span className="bis-rail-profile-id tabular-nums">
                      {roleLabel} • {safeDisplayId}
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
                    {isDark ? <Sun size={15} strokeWidth={1.65} /> : <Moon size={15} strokeWidth={1.65} />}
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
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleRail();
                  }}
                  title={`${user?.name || roleLabel} • ${roleLabel}`}
                  aria-label="Profil"
                >
                  <span className="bis-rail-avatar-wrap">
                    {user?.avatar ? (
                      <img
                        src={user.avatar}
                        alt={user.name || roleLabel}
                        className="bis-rail-avatar-img"
                      />
                    ) : (
                      <span className="bis-rail-avatar-initials">{initials}</span>
                    )}
                    <span className="bis-rail-online-dot" aria-hidden="true" />
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="workspace-wrap">
        {/* Top Header — 1:1 with AppLayout.jsx */}
        <header className="top-header">
          <div className="header-left-context min-w-0">
            <button
              type="button"
              className="header-mobile-brand"
              onClick={() => navigate('/reception/dashboard')}
              aria-label="Blue — Boshqaruv"
            >
              <BlueLogo size={24} showText={false} />
            </button>
            <span className="header-section-breadcrumb truncate text-[15px] sm:text-[16px]">
              {pageTitle}
            </span>
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="hidden sm:inline-flex items-center gap-2 h-8 px-3 rounded-lg text-xs transition-colors ml-2 shrink-0"
              style={{
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-primary)',
                color: 'var(--text-secondary)',
              }}
              title="Tezkor qidiruv (Ctrl+K)"
            >
              <Search size={13} strokeWidth={1.7} />
              <span>Qidirish...</span>
              <kbd
                className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-mono"
                style={{
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-primary)',
                  color: 'var(--text-tertiary)',
                }}
              >
                ⌘K
              </kbd>
            </button>
          </div>

          <div className="header-actions shrink-0">
            <button
              type="button"
              onClick={() => navigate('/reception/trials?new=1')}
              className="hidden lg:inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium transition-colors"
              style={{
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-primary)',
                color: 'var(--text-primary)',
              }}
            >
              <Plus size={14} strokeWidth={1.85} />
              <span>Sinov darsi</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/reception/students?new=1')}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold text-white transition-colors"
              style={{ background: 'var(--accent-primary)' }}
            >
              <Plus size={14} strokeWidth={2} />
              <span className="hidden sm:inline">Yangi o&apos;quvchi</span>
              <span className="sm:hidden">Qo&apos;shish</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="theme-switch-pill hidden sm:inline-flex"
              id="btnReceptionThemeToggle"
              title={isDark ? 'Kunduzgi rejim' : 'Tungi rejim'}
              aria-label={isDark ? 'Kunduzgi rejim' : 'Tungi rejim'}
            >
              {isDark ? <Sun size={15} strokeWidth={1.75} /> : <Moon size={15} strokeWidth={1.75} />}
              <span>{isDark ? 'Kun' : 'Tun'}</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/reception/messages')}
              className="header-icon-btn relative"
              title="Xabarlar"
              aria-label="Xabarlar"
            >
              <MessageSquare size={16} strokeWidth={1.65} />
              {unreadMessagesCount > 0 && (
                <span
                  className="absolute top-1 right-1 w-2 h-2 rounded-full"
                  style={{ background: 'var(--accent-primary)' }}
                />
              )}
            </button>

            {/* Profile chip — 1:1 with AppLayout.jsx, zero UUID, accurate Uzbek role */}
            <button
              type="button"
              className="header-teacher-chip hidden md:inline-flex"
              onClick={() => navigate('/reception/dashboard')}
              title={`${user?.name || roleLabel} • ${safeDisplayId}`}
            >
              {user?.avatar ? (
                <img
                  src={user.avatar}
                  alt={user.name || roleLabel}
                  width="30"
                  height="30"
                />
              ) : (
                <span className="header-teacher-initials">{initials}</span>
              )}
              <div className="header-teacher-meta">
                <span className="header-teacher-name">{user?.name || roleLabel}</span>
                <span className="header-teacher-role tabular-nums">
                  {roleLabel} • {safeDisplayId}
                </span>
              </div>
            </button>
          </div>
        </header>

        {/* Main Content Area */}
        <main className={`main-stage ${isChatRoute ? 'p-0' : ''}`}>
          <div className={isChatRoute ? 'h-full w-full' : 'max-w-[1440px] mx-auto w-full'}>
            <Outlet
              context={{
                refreshTick,
                triggerRefresh,
                openAi: () => setAiOpen(true),
              }}
            />
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation (390px — 1:1 with AppLayout.jsx mob-nav-btn, zero truncation) */}
      <nav className="mobile-bottom-nav" aria-label="Mobil navigatsiya">
        {[
          { to: '/reception/dashboard', label: 'Boshqaruv', icon: LayoutDashboard },
          { to: '/reception/messages', label: 'Chat', icon: MessageSquare, badge: unreadMessagesCount },
          { to: '/reception/trials', label: 'Sinovlar', icon: CalendarCheck, badge: uncontactedTrialsCount },
          { to: '/reception/students', label: 'Talabalar', icon: Users },
        ].map((item) => {
          const Icon = item.icon;
          const active = location.pathname === item.to;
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
                {item.badge > 0 && (
                  <span
                    className="absolute -top-1 -right-2 min-w-[15px] h-[15px] px-1 rounded-full text-[9.5px] font-bold text-white inline-flex items-center justify-center tabular-nums"
                    style={{ background: 'var(--accent-primary)' }}
                  >
                    {item.badge > 9 ? '9+' : item.badge}
                  </span>
                )}
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className={`mob-nav-btn ${mobileMenuOpen ? 'active' : ''}`}
        >
          <span className="relative inline-flex items-center justify-center">
            <MoreHorizontal size={20} strokeWidth={1.75} />
          </span>
          <span>Menyu</span>
        </button>
      </nav>

      {/* Mobile Full Menu Sheet */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-end md:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div
            className="w-full rounded-t-2xl p-5 max-h-[82vh] overflow-y-auto space-y-4"
            style={{
              background: 'var(--bg-card)',
              borderTop: '1px solid var(--border-primary)',
              color: 'var(--text-primary)',
            }}
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold">{user?.name || roleLabel}</div>
                <div className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  {roleLabel} • {safeDisplayId}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center"
                aria-label="Yopish"
              >
                <X size={17} />
              </button>
            </div>

            {NAV_GROUPS.map((group) => (
              <div key={group.section} className="space-y-1.5">
                <div
                  className="text-[11px] font-semibold uppercase tracking-wider px-1"
                  style={{ color: 'var(--text-tertiary)' }}
                >
                  {group.section}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = location.pathname === item.to;
                    return (
                      <button
                        key={item.to}
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          navigate(item.to);
                        }}
                        className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-left"
                        style={{
                          background: active ? 'var(--accent-soft)' : 'var(--bg-secondary)',
                          color: active ? 'var(--accent-primary)' : 'var(--text-primary)',
                          border: '1px solid var(--border-primary)',
                        }}
                      >
                        <Icon size={15} strokeWidth={1.7} />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            <div className="flex items-center gap-2 pt-2">
              {canOpenTeacherPanel && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    navigate('/app/home');
                  }}
                  className="flex-1 h-10 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-primary)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <ArrowUpRight size={14} />
                  <span>Ustoz paneli</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleLogout}
                className="flex-1 h-10 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                style={{
                  background: 'var(--danger-soft)',
                  color: 'var(--danger)',
                }}
              >
                <LogOut size={14} />
                <span>Chiqish</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Command Palette (⌘K) */}
      {cmdOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-start justify-center pt-20 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCmdOpen(false);
          }}
        >
          <div
            className="w-full max-w-lg rounded-2xl overflow-hidden"
            style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-primary)',
            }}
          >
            <div
              className="flex items-center gap-2.5 px-4 py-3"
              style={{ borderBottom: '1px solid var(--border-primary)' }}
            >
              <Search size={15} style={{ color: 'var(--text-tertiary)' }} />
              <input
                type="text"
                autoFocus
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder="Bo'lim yoki tezkor amalni qidiring..."
                className="flex-1 bg-transparent text-sm outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
              <button
                type="button"
                onClick={() => setCmdOpen(false)}
                className="p-1 rounded-md"
                style={{ color: 'var(--text-tertiary)' }}
                aria-label="Yopish"
              >
                <X size={15} />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto p-2 space-y-1">
              {filteredCmdItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={`${item.section}-${item.to}`}
                    type="button"
                    onClick={() => {
                      setCmdOpen(false);
                      setCmdQuery('');
                      navigate(item.to);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left text-xs font-medium transition-colors"
                    style={{ color: 'var(--text-primary)' }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = 'var(--bg-hover)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent';
                    }}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon size={15} strokeWidth={1.65} style={{ color: 'var(--text-secondary)' }} />
                      <span>{item.label}</span>
                    </span>
                    <span className="text-[10px] uppercase" style={{ color: 'var(--text-tertiary)' }}>
                      {item.section}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Blue Reception AI Drawer */}
      <ReceptionAiPanel
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        onActionCompleted={triggerRefresh}
      />
    </div>
  );
}
