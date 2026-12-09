import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useTheme } from '../../shared/hooks/useTheme';
import { usePlatform } from '../../features/platform/PlatformContext';
import PlatformOverlays from '../../features/platform/PlatformOverlays';
import { socketService } from '../../services/socket';
import AIAssistantPanel from '../../features/ai/AIAssistantPanel';
import LiveLessonBanner from '../../components/LiveLessonBanner';
import {
  LayoutDashboard,
  ClipboardCheck,
  ClipboardList,
  Wallet,
  BookMarked,
  BookOpen,
  Calendar,
  MessageSquare,
  Trophy,
  Bell,
  BellRing,
  Eye,
  EyeOff,
  Coins,
  Moon,
  Sun,
  Users,
  LogOut,
  Home,
  MessageCircle,
  User,
  X,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Layers,
  Search,
  Menu,
  Plus,
  Sparkles,
} from 'lucide-react';

const GROUP_DOT_COLORS = ['#4F46E5', '#059669', '#D97706', '#E11D48', '#0284C7', '#7C3AED'];
const AVATAR_BG_COLORS = ['#4F46E5', '#059669', '#D97706', '#0284C7', '#7C3AED', '#DC2626'];

const SCREEN_TITLES_MAP = {
  '/app/home': 'Bosh sahifa',
  '/app/journal': 'Jurnal',
  '/app/students': "O'quvchilar",
  '/app/students/groups': 'Guruhlar',
  '/app/students/list': "O'quvchilar",
  '/app/students/top': "A'lochilar",
  '/app/finance': 'Moliya',
  '/app/finance/paid': "Moliya • To'laganlar",
  '/app/finance/debtors': 'Moliya • Qarzdorlar',
  '/app/finance/salary': 'Moliya • Oylik daromad',
  '/app/finance/groups': 'Guruhlar',
  '/app/finance/top': "A'lochilar",
  '/app/my-lessons': 'Darslarim',
  '/app/lessons': 'Kutubxona',
  '/app/homework': 'Uyga vazifalar',
  '/app/timetable': 'Dars jadvali',
  '/app/messages': 'Xabarlar',
  '/app/ranking': 'Reyting',
  '/app/cabinet': 'Kabinet',
};

const QUICK_SEARCH_ROUTES = [
  { id: 'home', label: 'Bosh sahifa', path: '/app/home', icon: LayoutDashboard },
  { id: 'my-lessons', label: 'Darslarim', path: '/app/my-lessons', icon: BookMarked },
  { id: 'journal', label: 'Jurnal', path: '/app/journal', icon: ClipboardCheck },
  { id: 'timetable', label: 'Dars jadvali', path: '/app/timetable', icon: Calendar },
  { id: 'messages', label: 'Xabarlar', path: '/app/messages', icon: MessageSquare },
  { id: 'students', label: "O'quvchilar", path: '/app/students/list', icon: Users },
  { id: 'homework', label: 'Uyga vazifalar', path: '/app/homework', icon: ClipboardList },
  { id: 'finance', label: 'Moliya', path: '/app/finance/paid', icon: Wallet },
  { id: 'ranking', label: 'Reyting', path: '/app/ranking', icon: Trophy },
  { id: 'lessons', label: 'Kutubxona', path: '/app/lessons', icon: BookOpen },
  { id: 'cabinet', label: 'Shaxsiy kabinet', path: '/app/cabinet', icon: User },
];

function formatRelativeShort(ts) {
  if (!ts) return '';
  const diffMin = Math.max(0, Math.floor((Date.now() - Number(ts)) / 60000));
  if (diffMin < 1) return 'hozir';
  if (diffMin < 60) return `${diffMin}d`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}s`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}k`;
}

function getInitials(name, fallback = 'U') {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return fallback;
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

export default function AppLayout() {
  const { isDark, toggleTheme } = useTheme();
  const {
    teacher,
    groups,
    staffUsers,
    activeGroupId,
    setActiveGroupId,
    notifications,
    chatMeta,
    openChatInMessenger,
    enableLessonNotifications,
    privacyMode,
    togglePrivacy,
    openCoinsHistoryModal,
    openNotificationsDrawer,
    openLogoutConfirmModal,
    jumpToJournalGroup,
    liveNotifBanner,
    dismissLiveNotifBanner,
    drawerState,
    updateUiThemeMode,
    activeLiveSession,
    setAiModalOpen,
  } = usePlatform();

  const navigate = useNavigate();
  const location = useLocation();

  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [sidebarMessagesOpen, setSidebarMessagesOpen] = useState(false);
  const [groupsTreeOpen, setGroupsTreeOpen] = useState(true);
  const [searchMode, setSearchMode] = useState(false);
  const [sidebarQuery, setSidebarQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const sidebarRef = useRef(null);
  const searchInputRef = useRef(null);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!sidebarExpanded) {
      setSidebarMessagesOpen(false);
      setSearchMode(false);
      setSidebarQuery('');
    }
  }, [sidebarExpanded]);

  // Global Cmd/Ctrl + K focuses sidebar quick search
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSidebarExpanded(true);
        setSidebarMessagesOpen(false);
        setSearchMode(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
      } else if (e.key === 'Escape') {
        if (mobileMenuOpen) setMobileMenuOpen(false);
        if (searchMode) {
          setSearchMode(false);
          setSidebarQuery('');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen, searchMode]);

  useEffect(() => {
    socketService.connect().catch(() => {});
    return () => socketService.disconnect();
  }, []);

  useEffect(() => {
    const isChat = location.pathname === '/app/messages';
    const isCabinet = location.pathname === '/app/cabinet';
    document.body.classList.toggle('in-chat-mode', isChat);
    document.body.classList.toggle('in-cabinet-mode', isCabinet);
    return () => {
      document.body.classList.remove('in-chat-mode');
      document.body.classList.remove('in-cabinet-mode');
    };
  }, [location.pathname]);

  // Enable smooth drag-to-scroll on horizontal strips
  useEffect(() => {
    const HORIZONTAL_SELECTOR =
      '#home8StatusCards, .in-day-pills-box, .in-group-tabs-bar, .day-filter-pills, .group-tabs-strip, .mob-filter-strip, .timetable-matrix-scroll';
    let activeEl = null;
    let isDown = false;
    let startX = 0;
    let scrollLeft = 0;
    let moved = false;

    const onPointerDown = (e) => {
      if (e.pointerType === 'touch') return;
      const strip = e.target.closest?.(HORIZONTAL_SELECTOR);
      if (!strip || strip.scrollWidth <= strip.clientWidth) return;
      activeEl = strip;
      isDown = true;
      moved = false;
      startX = e.clientX;
      scrollLeft = strip.scrollLeft;
    };

    const onPointerMove = (e) => {
      if (!isDown || !activeEl) return;
      const dx = e.clientX - startX;
      if (Math.abs(dx) > 5) {
        moved = true;
        activeEl.scrollLeft = scrollLeft - dx;
      }
    };

    const onPointerUp = () => {
      isDown = false;
      activeEl = null;
    };

    const onClickCapture = (e) => {
      if (moved) {
        e.stopPropagation();
        moved = false;
      }
    };

    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('click', onClickCapture, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('click', onClickCapture, true);
    };
  }, []);

  const unreadNotifsCount = Array.isArray(notifications)
    ? notifications.filter((n) => !n.read).length
    : 0;

  const unreadMessagesCount = Object.values(chatMeta || {}).reduce(
    (sum, meta) => sum + (Number(meta?.unreadCount ?? meta?.unread) || 0),
    0
  );

  const activeLiveGroup = (Array.isArray(groups) ? groups : []).find((g) => g.isLive) || null;
  const activeLiveGroupName =
    activeLiveGroup?.name ||
    (activeLiveSession?.status === 'live' ? activeLiveSession.groupName : '') ||
    '';

  // Build real recent conversations for the built-in Quick Xabarlar slide-panel
  const quickConversations = useMemo(() => {
    const items = [];
    const metaMap = chatMeta || {};

    (Array.isArray(groups) ? groups : []).forEach((g, idx) => {
      const m = metaMap[g.id] || {};
      items.push({
        id: g.id,
        tab: 'channels',
        name: g.name || 'Guruh kanali',
        preview: m.lastText || `${g.level || 'Guruh'} kanali`,
        timeMs: Number(m.lastMessageTime) || 0,
        unread: Number(m.unreadCount ?? m.unread) || 0,
        color: AVATAR_BG_COLORS[idx % AVATAR_BG_COLORS.length],
        initials: getInitials(g.name, 'G'),
      });
    });

    (Array.isArray(staffUsers) ? staffUsers : []).forEach((s, idx) => {
      const m = metaMap[s.id] || {};
      items.push({
        id: s.id,
        tab: 'staff',
        name: s.name || 'Xodim',
        preview: m.lastText || s.role || "O'qituvchi / Xodim",
        timeMs: Number(m.lastMessageTime) || 0,
        unread: Number(m.unreadCount ?? m.unread) || 0,
        color: AVATAR_BG_COLORS[(idx + 2) % AVATAR_BG_COLORS.length],
        initials: getInitials(s.name, 'X'),
      });
    });

    items.sort((a, b) => {
      if (b.unread !== a.unread) return b.unread - a.unread;
      return b.timeMs - a.timeMs;
    });

    return items.slice(0, 8);
  }, [groups, staffUsers, chatMeta]);

  const filteredSearchResults = useMemo(() => {
    const q = sidebarQuery.trim().toLowerCase();
    if (!q) return [];
    const routeHits = QUICK_SEARCH_ROUTES.filter((r) =>
      r.label.toLowerCase().includes(q)
    ).map((r) => ({ type: 'route', ...r }));
    const groupHits = (Array.isArray(groups) ? groups : [])
      .filter(
        (g) =>
          String(g.name || '').toLowerCase().includes(q) ||
          String(g.level || '').toLowerCase().includes(q)
      )
      .slice(0, 5)
      .map((g) => ({
        type: 'group',
        id: g.id,
        label: g.name,
        sub: g.level || g.time || '',
      }));
    return [...routeHits, ...groupHits];
  }, [sidebarQuery, groups]);

  const currentTitle = SCREEN_TITLES_MAP[location.pathname] || 'Bosh sahifa';

  const handleToggleTheme = () => {
    const nextDark = !isDark;
    toggleTheme();
    if (typeof updateUiThemeMode === 'function') {
      updateUiThemeMode(nextDark ? 'dark' : 'light');
    }
  };

  const handleTogglePrivacy = () => {
    togglePrivacy();
  };

  const handleOpenSearch = () => {
    setSidebarExpanded(true);
    setSidebarMessagesOpen(false);
    setSearchMode(true);
    requestAnimationFrame(() => searchInputRef.current?.focus());
  };

  const handleClickMessagesNav = () => {
    if (!sidebarExpanded) {
      setSidebarExpanded(true);
      setSidebarMessagesOpen(true);
      return;
    }
    setSidebarMessagesOpen(true);
  };

  const handleSelectGroupFromTree = (groupId) => {
    setActiveGroupId(groupId);
    if (location.pathname === '/app/journal') {
      navigate('/app/journal');
    } else {
      navigate('/app/my-lessons');
    }
  };

  const teacherHandle = teacher?.id
    ? `@${teacher.id}`
    : teacher?.telegram || "O'qituvchi";

  const teacherInitials = getInitials(teacher?.name, 'U');

  const isPathActive = (targetPath) => {
    if (targetPath === '/app/students/list') return location.pathname.startsWith('/app/students');
    if (targetPath === '/app/finance/paid') return location.pathname.startsWith('/app/finance');
    return location.pathname === targetPath || location.pathname.startsWith(`${targetPath}/`);
  };

  const mobileSecondaryRoutes = [
    { id: 'students', label: "O'quvchilar", path: '/app/students/list', icon: Users },
    { id: 'homework', label: 'Vazifalar', path: '/app/homework', icon: ClipboardList },
    { id: 'finance', label: 'Moliya', path: '/app/finance/paid', icon: Wallet },
    { id: 'ranking', label: 'Reyting', path: '/app/ranking', icon: Trophy },
    { id: 'timetable', label: 'Dars jadvali', path: '/app/timetable', icon: Calendar },
    { id: 'lessons', label: 'Kutubxona', path: '/app/lessons', icon: BookOpen },
    { id: 'cabinet', label: 'Kabinet', path: '/app/cabinet', icon: User },
  ];

  const isMenuSheetRouteActive = mobileSecondaryRoutes.some((r) => isPathActive(r.path));

  return (
    <div className="app-shell">
      {/* ==================== MODERN COLLAPSIBLE MATTE SIDEBAR ==================== */}
      <aside
        ref={sidebarRef}
        id="bisSidebar"
        className={`bis-rail-sidebar ${sidebarExpanded ? 'is-expanded' : ''}`}
        aria-label="Asosiy navigatsiya"
      >
        {/* Right-edge circular expand/collapse button */}
        <button
          type="button"
          id="btnToggleSidebarHamburger"
          className="bis-rail-edge-toggle"
          onClick={() => setSidebarExpanded((prev) => !prev)}
          aria-label={sidebarExpanded ? 'Menyuni yig‘ish' : 'Menyuni kengaytirish'}
          title={sidebarExpanded ? 'Yig‘ish' : 'Kengaytirish'}
        >
          {sidebarExpanded ? (
            <ChevronLeft size={14} strokeWidth={2} />
          ) : (
            <ChevronRight size={14} strokeWidth={2} />
          )}
        </button>

        {/* Brand Header */}
        <div className="bis-rail-header">
          <button
            type="button"
            id="brandHomeBtn"
            className="bis-rail-brand"
            onClick={() => {
              setSidebarMessagesOpen(false);
              navigate('/app/home');
            }}
            title="BIS Ustoz — Bosh sahifa"
          >
            <span className="bis-rail-brand-mark">
              <img src="/bis-owl-white.png" alt="BIS" />
            </span>
            {sidebarExpanded && (
              <span className="bis-rail-brand-copy">
                <span className="bis-rail-brand-title">BIS Ustoz</span>
                <span className="bis-rail-brand-sub">O&apos;qituvchi ish maydoni</span>
              </span>
            )}
          </button>
        </div>

        {/* Dual-Pane Sliding Viewport (Main Nav <-> Quick Xabarlar Preview) */}
        <div className="bis-rail-viewport">
          <div
            className={`bis-rail-track ${sidebarMessagesOpen ? 'is-messages-open' : ''}`}
          >
            {/* PANE 1: MAIN NAVIGATION */}
            <div className="bis-rail-pane">
              <div className="bis-rail-scroll">
                {/* Search row */}
                {sidebarExpanded ? (
                  searchMode ? (
                    <div className="bis-rail-search-inline">
                      <Search size={14} strokeWidth={1.75} className="bis-rail-icon" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={sidebarQuery}
                        onChange={(e) => setSidebarQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && filteredSearchResults[0]) {
                            const hit = filteredSearchResults[0];
                            if (hit.type === 'route') navigate(hit.path);
                            else handleSelectGroupFromTree(hit.id);
                            setSearchMode(false);
                            setSidebarQuery('');
                          }
                        }}
                        placeholder="Bo'lim yoki guruh..."
                        aria-label="Tezkor qidiruv"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setSearchMode(false);
                          setSidebarQuery('');
                        }}
                        aria-label="Qidiruvni yopish"
                        className="bis-rail-icon"
                      >
                        <X size={13} strokeWidth={1.75} />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      id="btnSidebarQuickSearch"
                      className="bis-rail-search-btn"
                      onClick={handleOpenSearch}
                    >
                      <Search size={14} strokeWidth={1.75} />
                      <span>Qidiruv...</span>
                      <span className="bis-rail-kbd">⌘K</span>
                    </button>
                  )
                ) : (
                  <div className="bis-rail-item-wrap">
                    <button
                      type="button"
                      className="bis-rail-item"
                      onClick={handleOpenSearch}
                      aria-label="Qidiruv"
                    >
                      <span className="bis-rail-icon">
                        <Search size={18} strokeWidth={1.75} />
                      </span>
                    </button>
                    <span className="bis-rail-tooltip">
                      <span>Qidiruv</span>
                      <span className="bis-rail-tooltip-count">⌘K</span>
                    </span>
                  </div>
                )}

                {/* Search Results Mode */}
                {sidebarExpanded && searchMode && sidebarQuery.trim().length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    {filteredSearchResults.length === 0 ? (
                      <div
                        style={{
                          padding: '14px 10px',
                          fontSize: 12.5,
                          color: 'var(--bis-rail-text-muted)',
                          textAlign: 'center',
                        }}
                      >
                        Natija topilmadi
                      </div>
                    ) : (
                      filteredSearchResults.map((hit) => {
                        const HitIcon = hit.icon || Layers;
                        return (
                          <button
                            key={`${hit.type}-${hit.id}`}
                            type="button"
                            className="bis-rail-item"
                            onClick={() => {
                              if (hit.type === 'route') navigate(hit.path);
                              else handleSelectGroupFromTree(hit.id);
                              setSearchMode(false);
                              setSidebarQuery('');
                            }}
                          >
                            <span className="bis-rail-icon">
                              <HitIcon size={16} strokeWidth={1.75} />
                            </span>
                            <span className="bis-rail-item-label">{hit.label}</span>
                            {hit.sub && (
                              <span className="bis-rail-count">{hit.sub}</span>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                ) : (
                  <>
                    {/* SECTION: ASOSIY */}
                    {sidebarExpanded ? (
                      <div className="bis-rail-section-label">Asosiy</div>
                    ) : (
                      <div className="bis-rail-divider" />
                    )}

                    {[
                      {
                        id: 'home',
                        label: 'Bosh sahifa',
                        icon: LayoutDashboard,
                        path: '/app/home',
                      },
                      {
                        id: 'notifications',
                        label: 'Bildirishnomalar',
                        icon: Bell,
                        action: openNotificationsDrawer,
                        count: unreadNotifsCount,
                        dot: unreadNotifsCount > 0,
                      },
                      {
                        id: 'my-lessons',
                        label: 'Darslarim',
                        icon: BookMarked,
                        path: '/app/my-lessons',
                        isLive: Boolean(activeLiveGroupName),
                      },
                      {
                        id: 'journal',
                        label: 'Jurnal',
                        icon: ClipboardCheck,
                        path: '/app/journal',
                      },
                      {
                        id: 'timetable',
                        label: 'Dars jadvali',
                        icon: Calendar,
                        path: '/app/timetable',
                      },
                    ].map((item) => {
                      const Icon = item.icon;
                      const active = item.path ? isPathActive(item.path) : drawerState?.type === 'notifications';
                      return (
                        <div key={item.id} className="bis-rail-item-wrap">
                          <button
                            type="button"
                            id={`nav-${item.id}`}
                            className={`bis-rail-item ${active ? 'is-active' : ''}`}
                            onClick={() => {
                              if (item.action) item.action();
                              else if (item.path) navigate(item.path);
                            }}
                            aria-label={item.label}
                          >
                            <span className="bis-rail-icon">
                              <Icon size={18} strokeWidth={1.75} />
                              {!sidebarExpanded && item.dot && <span className="bis-rail-dot" />}
                              {!sidebarExpanded && item.isLive && (
                                <span className="bis-rail-dot is-live" />
                              )}
                            </span>
                            {sidebarExpanded && (
                              <>
                                <span className="bis-rail-item-label">{item.label}</span>
                                {item.count > 0 && (
                                  <span className="bis-rail-count is-accent">
                                    {item.count > 99 ? '99+' : item.count}
                                  </span>
                                )}
                                {item.isLive && (
                                  <span className="bis-rail-count is-live">Jonli</span>
                                )}
                              </>
                            )}
                          </button>
                          {!sidebarExpanded && (
                            <span className="bis-rail-tooltip">
                              <span>{item.label}</span>
                              {item.count > 0 && (
                                <span className="bis-rail-tooltip-count">{item.count}</span>
                              )}
                            </span>
                          )}
                        </div>
                      );
                    })}

                    {/* SECTION: ISH MAYDONI */}
                    {sidebarExpanded ? (
                      <div className="bis-rail-section-label">Ish maydoni</div>
                    ) : (
                      <div className="bis-rail-divider" />
                    )}

                    {/* Xabarlar — opens built-in Quick Slide-Panel */}
                    <div className="bis-rail-item-wrap">
                      <button
                        type="button"
                        id="nav-messages"
                        className={`bis-rail-item ${
                          isPathActive('/app/messages') ? 'is-active' : ''
                        }`}
                        onClick={handleClickMessagesNav}
                        aria-label="Xabarlar"
                      >
                        <span className="bis-rail-icon">
                          <MessageSquare size={18} strokeWidth={1.75} />
                          {!sidebarExpanded && unreadMessagesCount > 0 && (
                            <span className="bis-rail-dot" />
                          )}
                        </span>
                        {sidebarExpanded && (
                          <>
                            <span className="bis-rail-item-label">Xabarlar</span>
                            {unreadMessagesCount > 0 && (
                              <span className="bis-rail-count is-accent">
                                {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
                              </span>
                            )}
                            <ChevronRight
                              size={14}
                              strokeWidth={1.75}
                              style={{ color: 'var(--bis-rail-text-muted)', flexShrink: 0 }}
                            />
                          </>
                        )}
                      </button>
                      {!sidebarExpanded && (
                        <span className="bis-rail-tooltip">
                          <span>Xabarlar</span>
                          {unreadMessagesCount > 0 && (
                            <span className="bis-rail-tooltip-count">{unreadMessagesCount}</span>
                          )}
                        </span>
                      )}
                    </div>

                    {/* Guruhlar — collapsible tree with colored dots */}
                    <div className="bis-rail-item-wrap">
                      <button
                        type="button"
                        id="nav-groups-tree"
                        className={`bis-rail-item ${
                          location.pathname === '/app/students/groups' ? 'is-active' : ''
                        }`}
                        onClick={() => {
                          if (!sidebarExpanded) {
                            setSidebarExpanded(true);
                            setGroupsTreeOpen(true);
                          } else {
                            setGroupsTreeOpen((prev) => !prev);
                          }
                        }}
                        aria-expanded={sidebarExpanded && groupsTreeOpen}
                        aria-label="Guruhlar"
                      >
                        <span className="bis-rail-icon">
                          <Layers size={18} strokeWidth={1.75} />
                        </span>
                        {sidebarExpanded && (
                          <>
                            <span className="bis-rail-item-label">Guruhlar</span>
                            <ChevronDown
                              size={14}
                              strokeWidth={1.75}
                              style={{
                                color: 'var(--bis-rail-text-muted)',
                                transform: groupsTreeOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                                transition: 'transform 150ms ease',
                              }}
                            />
                          </>
                        )}
                      </button>
                      {!sidebarExpanded && (
                        <span className="bis-rail-tooltip">
                          <span>Guruhlar</span>
                          {groups.length > 0 && (
                            <span className="bis-rail-tooltip-count">{groups.length}</span>
                          )}
                        </span>
                      )}
                    </div>

                    {sidebarExpanded && groupsTreeOpen && Array.isArray(groups) && groups.length > 0 && (
                      <div className="bis-rail-tree">
                        {groups.slice(0, 8).map((g, idx) => (
                          <button
                            key={g.id}
                            type="button"
                            className={`bis-rail-tree-item ${
                              activeGroupId === g.id ? 'is-active' : ''
                            }`}
                            onClick={() => handleSelectGroupFromTree(g.id)}
                          >
                            <span
                              className="bis-rail-tree-dot"
                              style={{
                                background: GROUP_DOT_COLORS[idx % GROUP_DOT_COLORS.length],
                              }}
                            />
                            <span className="bis-rail-item-label">{g.name}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Remaining Workspace Items */}
                    {[
                      {
                        id: 'students',
                        label: "O'quvchilar",
                        icon: Users,
                        path: '/app/students/list',
                      },
                      {
                        id: 'homework',
                        label: 'Uyga vazifalar',
                        icon: ClipboardList,
                        path: '/app/homework',
                      },
                      {
                        id: 'finance',
                        label: 'Moliya',
                        icon: Wallet,
                        path: '/app/finance/paid',
                      },
                      {
                        id: 'ranking',
                        label: 'Reyting',
                        icon: Trophy,
                        path: '/app/ranking',
                      },
                      {
                        id: 'lessons',
                        label: 'Kutubxona',
                        icon: BookOpen,
                        path: '/app/lessons',
                      },
                    ].map((item) => {
                      const Icon = item.icon;
                      const active = isPathActive(item.path);
                      return (
                        <div key={item.id} className="bis-rail-item-wrap">
                          <button
                            type="button"
                            id={`nav-${item.id}`}
                            className={`bis-rail-item ${active ? 'is-active' : ''}`}
                            onClick={() => navigate(item.path)}
                            aria-label={item.label}
                          >
                            <span className="bis-rail-icon">
                              <Icon size={18} strokeWidth={1.75} />
                            </span>
                            {sidebarExpanded && (
                              <span className="bis-rail-item-label">{item.label}</span>
                            )}
                          </button>
                          {!sidebarExpanded && (
                            <span className="bis-rail-tooltip">
                              <span>{item.label}</span>
                            </span>
                          )}
                        </div>
                      );
                    })}

                    {/* Built-in Tungi Rejim Toggle Row */}
                    {sidebarExpanded ? (
                      <button
                        type="button"
                        id="btnSidebarThemeToggle"
                        className="bis-rail-theme-row"
                        onClick={handleToggleTheme}
                        role="switch"
                        aria-checked={isDark}
                      >
                        <span className="bis-rail-icon">
                          {isDark ? (
                            <Moon size={17} strokeWidth={1.75} />
                          ) : (
                            <Sun size={17} strokeWidth={1.75} />
                          )}
                        </span>
                        <span className="bis-rail-item-label">Tungi rejim</span>
                        <span className={`bis-rail-switch ${isDark ? 'is-on' : ''}`}>
                          <span className="bis-rail-switch-thumb" />
                        </span>
                      </button>
                    ) : (
                      <div className="bis-rail-item-wrap">
                        <button
                          type="button"
                          className="bis-rail-item"
                          onClick={handleToggleTheme}
                          aria-label={isDark ? 'Kunduzgi rejim' : 'Tungi rejim'}
                        >
                          <span className="bis-rail-icon">
                            {isDark ? (
                              <Sun size={18} strokeWidth={1.75} />
                            ) : (
                              <Moon size={18} strokeWidth={1.75} />
                            )}
                          </span>
                        </button>
                        <span className="bis-rail-tooltip">
                          <span>{isDark ? 'Kunduzgi rejim' : 'Tungi rejim'}</span>
                        </span>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* PANE 2: BUILT-IN QUICK XABARLAR SLIDE-PANEL */}
            {sidebarExpanded && (
              <div className="bis-rail-pane" aria-label="Tezkor xabarlar">
                <div className="bis-quickmsg-header">
                  <button
                    type="button"
                    id="btnQuickMessagesBack"
                    className="bis-quickmsg-back"
                    onClick={() => setSidebarMessagesOpen(false)}
                    aria-label="Orqaga"
                  >
                    <ChevronLeft size={15} strokeWidth={1.75} />
                  </button>
                  <div style={{ minWidth: 0 }}>
                    <div className="bis-quickmsg-title">Xabarlar</div>
                    <div className="bis-quickmsg-sub">
                      {unreadMessagesCount > 0
                        ? `${unreadMessagesCount} ta o'qilmagan`
                        : "So'nggi suhbatlar"}
                    </div>
                  </div>
                </div>

                <div className="bis-quickmsg-list">
                  {quickConversations.length === 0 ? (
                    <div
                      style={{
                        padding: '24px 12px',
                        textAlign: 'center',
                        fontSize: 12.5,
                        color: 'var(--bis-rail-text-muted)',
                      }}
                    >
                      Hozircha faol suhbatlar yo&apos;q
                    </div>
                  ) : (
                    quickConversations.map((chat) => (
                      <button
                        key={`${chat.tab}-${chat.id}`}
                        type="button"
                        className="bis-quickmsg-item"
                        onClick={() => {
                          setSidebarMessagesOpen(false);
                          setSidebarExpanded(false);
                          if (typeof openChatInMessenger === 'function') {
                            openChatInMessenger(chat.id, chat.tab);
                          } else {
                            navigate('/app/messages');
                          }
                        }}
                      >
                        <span
                          className="bis-quickmsg-avatar"
                          style={{ background: chat.color }}
                        >
                          {chat.initials}
                        </span>
                        <span className="bis-quickmsg-body">
                          <span className="bis-quickmsg-row">
                            <span className="bis-quickmsg-name">{chat.name}</span>
                            {chat.timeMs > 0 && (
                              <span className="bis-quickmsg-time">
                                {formatRelativeShort(chat.timeMs)}
                              </span>
                            )}
                          </span>
                          <span className="bis-quickmsg-preview">{chat.preview}</span>
                        </span>
                        {chat.unread > 0 && <span className="bis-quickmsg-unread" />}
                      </button>
                    ))
                  )}
                </div>

                <div className="bis-quickmsg-footer">
                  <button
                    type="button"
                    id="btnSidebarNewMessage"
                    className="bis-quickmsg-cta"
                    onClick={() => {
                      setSidebarMessagesOpen(false);
                      setSidebarExpanded(false);
                      navigate('/app/messages');
                    }}
                  >
                    <Plus size={15} strokeWidth={2} />
                    <span>Yangi xabar</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Bottom Teacher Profile Row */}
        <div className="bis-rail-footer">
          <div className="bis-rail-item-wrap">
            <button
              type="button"
              id="sidebarProfileCard"
              className="bis-rail-profile"
              onClick={() => navigate('/app/cabinet')}
              title="Shaxsiy kabinet"
            >
              <span className="bis-rail-avatar-wrap">
                {teacher?.avatar ? (
                  <img
                    src={teacher.avatar}
                    alt={teacher.name}
                    className="bis-rail-avatar-img js-teacher-avatar"
                  />
                ) : (
                  <span className="bis-rail-avatar-fallback">{teacherInitials}</span>
                )}
                <span className="bis-rail-online-dot" aria-hidden="true" />
              </span>
              {sidebarExpanded && (
                <span className="bis-rail-profile-meta">
                  <span className="bis-rail-profile-name js-teacher-name">
                    {teacher?.name || "O'qituvchi"}
                  </span>
                  <span className="bis-rail-profile-handle">{teacherHandle}</span>
                </span>
              )}
            </button>
            {!sidebarExpanded && (
              <span className="bis-rail-tooltip">
                <span>{teacher?.name || 'Kabinet'}</span>
              </span>
            )}
          </div>
        </div>
      </aside>

      {/* ==================== WORKSPACE SHELL ==================== */}
      <div className="workspace-wrap">
        <header className="top-header">
          <div className="header-left-context">
            <span className="header-section-breadcrumb">{currentTitle}</span>
            {activeLiveGroupName && (
              <span className="header-live-status is-live">
                <span className="header-live-dot" />
                <span>Jonli · {activeLiveGroupName}</span>
              </span>
            )}
          </div>

          <div className="header-actions">
            {/* Compact AI Assistant Trigger (Primary on mobile, quick shortcut on desktop) */}
            <button
              type="button"
              id="btnHeaderAiAssistant"
              className="header-ai-btn"
              onClick={() => setAiModalOpen(true)}
              aria-label="Ustoz yordamchisi"
              title="Ustoz yordamchisi"
            >
              <Sparkles size={16} strokeWidth={1.75} />
              <span className="header-ai-label">Yordamchi</span>
            </button>

            <button
              type="button"
              className="theme-switch-pill"
              id="btnHeaderThemeToggle"
              aria-label={isDark ? 'Kunduzgi rejim' : 'Tungi rejim'}
              onClick={handleToggleTheme}
              title={isDark ? 'Kunduzgi rejim' : 'Tungi rejim'}
            >
              {isDark ? (
                <Sun size={16} strokeWidth={1.75} />
              ) : (
                <Moon size={16} strokeWidth={1.75} />
              )}
              <span id="headerThemeLabelText">{isDark ? 'Kun' : 'Tun'}</span>
            </button>

            <button
              type="button"
              className={`icon-action-btn ${privacyMode ? 'privacy-active' : ''}`}
              id="btnHeaderPrivacyToggle"
              aria-label="Summani yashirish"
              onClick={handleTogglePrivacy}
              title="Summani yashirish"
            >
              {privacyMode ? (
                <EyeOff size={17} strokeWidth={1.75} />
              ) : (
                <Eye size={17} strokeWidth={1.75} />
              )}
            </button>

            <button
              type="button"
              className="icon-action-btn coin-action-btn"
              id="btnHeaderCoinsPopover"
              aria-label="Bonus tangalar"
              onClick={openCoinsHistoryModal}
              title="Bonus tangalar"
            >
              <Coins size={17} strokeWidth={1.75} />
            </button>

            <button
              type="button"
              className="icon-action-btn"
              id="btnHeaderNotifications"
              aria-label="Bildirishnomalar"
              onClick={openNotificationsDrawer}
              title={
                unreadNotifsCount > 0
                  ? `${unreadNotifsCount} ta o'qilmagan bildirishnoma`
                  : 'Bildirishnomalar'
              }
              style={{ position: 'relative' }}
            >
              {unreadNotifsCount > 0 ? (
                <BellRing size={17} strokeWidth={1.75} />
              ) : (
                <Bell size={17} strokeWidth={1.75} />
              )}
              {unreadNotifsCount > 0 && (
                <span
                  id="headerNotificationsUnreadBadge"
                  style={{
                    position: 'absolute',
                    top: -5,
                    right: -5,
                    minWidth: 18,
                    height: 18,
                    padding: '0 4px',
                    borderRadius: 999,
                    background: '#DC2626',
                    color: '#FFFFFF',
                    fontSize: 10.5,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    border: '2px solid var(--bg-card)',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {unreadNotifsCount > 99 ? '99+' : unreadNotifsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              className="icon-action-btn"
              id="btnHeaderMessages"
              aria-label="Xabarlar"
              onClick={() => navigate('/app/messages')}
              title="Xabarlar"
              style={{ position: 'relative' }}
            >
              <MessageSquare size={17} strokeWidth={1.75} />
              {unreadMessagesCount > 0 && (
                <span className="header-mini-badge" id="headerMessagesUnreadBadge">
                  {unreadMessagesCount > 9 ? '9+' : unreadMessagesCount}
                </span>
              )}
            </button>

            {location.pathname !== '/app/cabinet' && (
              <button
                type="button"
                className="header-teacher-chip"
                id="headerTeacherCard"
                onClick={() => navigate('/app/cabinet')}
                title="Shaxsiy kabinet"
              >
                {teacher?.avatar ? (
                  <img
                    src={teacher.avatar}
                    alt={teacher.name}
                    className="js-teacher-avatar"
                    width="30"
                    height="30"
                  />
                ) : (
                  <span className="header-teacher-initials">{teacherInitials}</span>
                )}
                <div className="header-teacher-meta">
                  <span className="header-teacher-name js-teacher-name">{teacher?.name}</span>
                  <span className="header-teacher-role tabular-nums">
                    O&apos;qituvchi {teacher?.id ? `• ${teacher.id}` : ''}
                  </span>
                </div>
              </button>
            )}
          </div>
        </header>

        <LiveLessonBanner />

        {!teacher?.notificationsEnabled && location.pathname !== '/app/messages' && (
          <div
            id="lessonNotificationOptInBar"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '9px 18px',
              background: 'var(--bg-card)',
              borderBottom: '1px solid var(--border-primary)',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <span
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 8,
                  background: 'var(--bg-tertiary)',
                  border: '1px solid var(--border-primary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--text-primary)',
                  flexShrink: 0,
                }}
              >
                <Bell size={15} strokeWidth={1.75} />
              </span>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                Har bir dars boshlanishidan 10 daqiqa oldin bildirishnoma yuborilsinmi?
              </span>
            </div>
            <button
              type="button"
              id="btnEnableLessonNotifications"
              className="btn btn-indigo btn-sm"
              onClick={() => enableLessonNotifications(10)}
              style={{ flexShrink: 0 }}
            >
              Yoqish
            </button>
          </div>
        )}

        <main className="main-stage">
          <Outlet />
        </main>
      </div>

      {/* ==================== MOBILE 5-TAB BOTTOM BAR (ZERO TRUNCATION) ==================== */}
      <nav className="mobile-bottom-nav" aria-label="Mobil navigatsiya">
        {[
          {
            id: 'asosiy',
            label: 'Asosiy',
            path: '/app/home',
            icon: Home,
            isActive: (p) => p === '/app/home' && !mobileMenuOpen,
          },
          {
            id: 'darslar',
            label: 'Darslar',
            path: '/app/my-lessons',
            icon: BookMarked,
            isActive: (p) => p.startsWith('/app/my-lessons') && !mobileMenuOpen,
          },
          {
            id: 'jurnal',
            label: 'Jurnal',
            path: '/app/journal',
            icon: ClipboardCheck,
            isActive: (p) => p === '/app/journal' && !mobileMenuOpen,
          },
          {
            id: 'chat',
            label: 'Chat',
            path: '/app/messages',
            icon: MessageCircle,
            badge: unreadMessagesCount,
            isActive: (p) => p === '/app/messages' && !mobileMenuOpen,
          },
        ].map((item) => {
          const NavIcon = item.icon;
          const active = item.isActive(location.pathname);
          return (
            <button
              key={item.id}
              type="button"
              id={`mob-nav-${item.id}`}
              onClick={() => {
                setMobileMenuOpen(false);
                navigate(item.path);
              }}
              className={`mob-nav-btn ${active ? 'active' : ''}`}
              aria-current={active ? 'page' : undefined}
            >
              <span style={{ position: 'relative', display: 'inline-flex' }}>
                <NavIcon size={20} strokeWidth={1.75} />
                {item.badge > 0 && (
                  <span
                    style={{
                      position: 'absolute',
                      top: -3,
                      right: -6,
                      minWidth: 14,
                      height: 14,
                      padding: '0 3px',
                      borderRadius: 999,
                      background: '#DC2626',
                      color: '#FFFFFF',
                      fontSize: 9.5,
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {item.badge > 9 ? '9+' : item.badge}
                  </span>
                )}
              </span>
              <span className="mob-nav-label">{item.label}</span>
            </button>
          );
        })}

        {/* 5th Tab: Menyu Sheet Trigger */}
        <button
          type="button"
          id="mob-nav-menyu"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          className={`mob-nav-btn ${mobileMenuOpen || isMenuSheetRouteActive ? 'active' : ''}`}
          aria-expanded={mobileMenuOpen}
        >
          <Menu size={20} strokeWidth={1.75} />
          <span className="mob-nav-label">Menyu</span>
        </button>
      </nav>

      {/* ==================== MOBILE MENYU BOTTOM SHEET ==================== */}
      {mobileMenuOpen && (
        <div
          className="mobile-menu-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Barcha bo'limlar"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="mobile-menu-sheet">
            <div className="mobile-menu-handle" />
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 12,
              }}
            >
              <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                Bo&apos;limlar
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Yopish"
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 8,
                  border: '1px solid var(--border-primary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--text-secondary)',
                }}
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </div>

            <div className="mobile-menu-grid">
              {mobileSecondaryRoutes.map((item) => {
                const Icon = item.icon;
                const active = isPathActive(item.path);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`mobile-menu-tile ${active ? 'is-active' : ''}`}
                    onClick={() => {
                      setMobileMenuOpen(false);
                      navigate(item.path);
                    }}
                  >
                    <Icon size={17} strokeWidth={1.75} />
                    <span>{item.label}</span>
                  </button>
                );
              })}

              <button
                type="button"
                className="mobile-menu-tile"
                onClick={() => {
                  setMobileMenuOpen(false);
                  openNotificationsDrawer();
                }}
              >
                <Bell size={17} strokeWidth={1.75} />
                <span>Bildirishnomalar</span>
              </button>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                paddingTop: 12,
                borderTop: '1px solid var(--border-primary)',
              }}
            >
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={handleToggleTheme}
                style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
              >
                {isDark ? <Sun size={15} strokeWidth={1.75} /> : <Moon size={15} strokeWidth={1.75} />}
                <span>{isDark ? 'Kunduzgi rejim' : 'Tungi rejim'}</span>
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  setMobileMenuOpen(false);
                  openLogoutConfirmModal();
                }}
                style={{
                  color: 'var(--danger)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <LogOut size={15} strokeWidth={1.75} />
                <span>Chiqish</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Notification Toast */}
      {liveNotifBanner && drawerState?.type !== 'notifications' && (
        <div
          id="liveNotificationAlertBanner"
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-5 right-4 sm:right-5 z-[1420] w-[calc(100vw-32px)] max-w-[360px] rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-card)] shadow-lg p-3.5 flex items-start gap-3"
        >
          <div className="w-9 h-9 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-primary)] inline-flex items-center justify-center shrink-0">
            <BellRing size={17} strokeWidth={1.75} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-[13px] font-bold text-[var(--text-primary)] truncate">
                {liveNotifBanner.name || liveNotifBanner.title || 'Yangi bildirishnoma'}
              </strong>
              <button
                type="button"
                aria-label="Yopish"
                onClick={dismissLiveNotifBanner}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-0.5 inline-flex cursor-pointer"
              >
                <X size={15} strokeWidth={1.75} />
              </button>
            </div>
            <div className="text-[12.5px] leading-snug text-[var(--text-secondary)] mt-0.5">
              {liveNotifBanner.text}
            </div>
            <div className="flex items-center gap-2 mt-2.5">
              <button
                type="button"
                className="btn btn-indigo btn-sm"
                onClick={() => {
                  const grp = liveNotifBanner.groupCode;
                  dismissLiveNotifBanner();
                  if (grp) {
                    jumpToJournalGroup(grp);
                  } else {
                    openNotificationsDrawer();
                  }
                }}
              >
                Ko&apos;rish
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  dismissLiveNotifBanner();
                  openNotificationsDrawer();
                }}
              >
                Barcha xabarnomalar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modals, Drawers, Fullscreen Classroom Reader */}
      <PlatformOverlays />

      {/* Spacious BIS AI Workspace Modal */}
      <AIAssistantPanel hideFloatingTrigger={location.pathname === '/app/messages'} />
    </div>
  );
}
