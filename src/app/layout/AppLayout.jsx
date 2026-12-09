import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useTheme } from '../../shared/hooks/useTheme';
import { usePlatform } from '../../features/platform/PlatformContext';
import PlatformOverlays from '../../features/platform/PlatformOverlays';
import { socketService } from '../../services/socket';
import AIAssistantPanel from '../../features/ai/AIAssistantPanel';
import LiveLessonBanner from '../../components/LiveLessonBanner';
import LanguageSwitcher from '../../shared/components/ui/LanguageSwitcher';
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
  GraduationCap,
  Award,
  CheckCircle2,
  AlertTriangle,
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
  Plus,
  Sparkles,
  MoreHorizontal,
  Settings,
  Globe,
} from 'lucide-react';
import { getDebtorStudents } from '../../features/finance/financeUtils';

const AVATAR_BG_COLORS = ['#4F46E5', '#059669', '#D97706', '#0284C7', '#7C3AED', '#DC2626'];
const GROUP_DOT_COLORS = ['#5E6AD2', '#0EA5E9', '#D97706', '#8B5CF6', '#EC4899', '#14B8A6'];

const SCREEN_TITLES_MAP = {
  '/app/home': 'Bosh sahifa',
  '/app/journal': 'Jurnal',
  '/app/students': "O'quvchilar",
  '/app/students/groups': 'Guruhlar',
  '/app/students/list': "O'quvchilar",
  '/app/students/top': "O'quvchilar • A'lochilar",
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
  { id: 'journal', label: 'Jurnal', path: '/app/journal', icon: ClipboardCheck },
  { id: 'students-groups', label: 'Guruhlar', path: '/app/students/groups', icon: Layers },
  { id: 'students-list', label: "O'quvchilar", path: '/app/students/list', icon: Users },
  { id: 'students-top', label: "A'lochilar", path: '/app/students/top', icon: Award },
  { id: 'finance-salary', label: 'Moliya • Oylik daromad', path: '/app/finance/salary', icon: Coins },
  { id: 'finance-paid', label: "Moliya • To'laganlar", path: '/app/finance/paid', icon: CheckCircle2 },
  { id: 'finance-debtors', label: 'Moliya • Qarzdorlar', path: '/app/finance/debtors', icon: AlertTriangle },
  { id: 'my-lessons', label: 'Darslarim', path: '/app/my-lessons', icon: BookMarked },
  { id: 'lessons', label: 'Kutubxona', path: '/app/lessons', icon: BookOpen },
  { id: 'homework', label: 'Uyga vazifalar', path: '/app/homework', icon: ClipboardList },
  { id: 'timetable', label: 'Dars jadvali', path: '/app/timetable', icon: Calendar },
  { id: 'messages', label: 'Xabarlar', path: '/app/messages', icon: MessageSquare },
  { id: 'ranking', label: 'Reyting', path: '/app/ranking', icon: Trophy },
  { id: 'cabinet', label: 'Kabinet', path: '/app/cabinet', icon: User },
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

function formatCompactTeacherName(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'Ustoz';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[1][0]?.toUpperCase() || ''}.`;
}

export default function AppLayout() {
  const { isDark, toggleTheme } = useTheme();
  const {
    teacher,
    groups,
    students,
    staffUsers,
    selectedFinanceGroupId,
    setSelectedFinanceGroupId,
    notifications,
    chatMeta,
    openChatInMessenger,
    enableLessonNotifications,
    privacyMode,
    togglePrivacy,
    openCoinsHistoryModal,
    openNotificationsDrawer,
    openSettingsModal,
    openLogoutConfirmModal,
    jumpToJournalGroup,
    liveNotifBanner,
    dismissLiveNotifBanner,
    drawerState,
    updateAppLanguage,
    updateUiThemeMode,
    activeLiveSession,
    setAiModalOpen,
  } = usePlatform();

  const navigate = useNavigate();
  const location = useLocation();

  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [sidebarMessagesOpen, setSidebarMessagesOpen] = useState(false);
  const [groupsTreeOpen, setGroupsTreeOpen] = useState(true);
  const [collapsedGroupsPopoverOpen, setCollapsedGroupsPopoverOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [searchMode, setSearchMode] = useState(false);
  const [sidebarQuery, setSidebarQuery] = useState('');

  const sidebarRef = useRef(null);
  const searchInputRef = useRef(null);

  useEffect(() => {
    if (!sidebarExpanded) {
      setSidebarMessagesOpen(false);
      setSearchMode(false);
      setSidebarQuery('');
    } else {
      setCollapsedGroupsPopoverOpen(false);
    }
  }, [sidebarExpanded]);

  // Close popovers and collapse expanded sidebar when clicking outside
  useEffect(() => {
    if (!sidebarExpanded && !collapsedGroupsPopoverOpen && !profileMenuOpen) return;
    const onDocClickCapture = (e) => {
      if (sidebarRef.current && !sidebarRef.current.contains(e.target)) {
        window.setTimeout(() => {
          setCollapsedGroupsPopoverOpen(false);
          setProfileMenuOpen(false);
          if (sidebarExpanded) {
            setSidebarExpanded(false);
          }
        }, 0);
      }
    };
    document.addEventListener('click', onDocClickCapture, true);
    return () => document.removeEventListener('click', onDocClickCapture, true);
  }, [sidebarExpanded, collapsedGroupsPopoverOpen, profileMenuOpen]);

  // Global Cmd/Ctrl + K focuses sidebar quick search; Escape closes popovers / search / sidebar
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSidebarExpanded(true);
        setSidebarMessagesOpen(false);
        setProfileMenuOpen(false);
        setCollapsedGroupsPopoverOpen(false);
        setSearchMode(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
      } else if (e.key === 'Escape') {
        if (profileMenuOpen) {
          setProfileMenuOpen(false);
        } else if (collapsedGroupsPopoverOpen) {
          setCollapsedGroupsPopoverOpen(false);
        } else if (searchMode) {
          setSearchMode(false);
          setSidebarQuery('');
        } else if (sidebarExpanded) {
          setSidebarExpanded(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchMode, sidebarExpanded, profileMenuOpen, collapsedGroupsPopoverOpen]);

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

  const safeGroups = useMemo(() => (Array.isArray(groups) ? groups : []), [groups]);

  const unreadNotifsCount = Array.isArray(notifications)
    ? notifications.filter((n) => !n.read).length
    : 0;

  const unreadMessagesCount = Object.values(chatMeta || {}).reduce(
    (sum, meta) => sum + (Number(meta?.unreadCount ?? meta?.unread) || 0),
    0
  );

  const debtorsCount = useMemo(
    () => getDebtorStudents(Array.isArray(students) ? students : []).length,
    [students]
  );

  const isGroupLiveNow = (g) => {
    if (!g) return false;
    if (g.isLive) return true;
    if (
      activeLiveSession?.status === 'live' &&
      (String(activeLiveSession.groupId || '') === String(g.id || '') ||
        String(activeLiveSession.groupName || '') === String(g.name || ''))
    ) {
      return true;
    }
    return false;
  };

  const activeLiveGroup = safeGroups.find((g) => isGroupLiveNow(g)) || null;
  const activeLiveGroupName =
    activeLiveGroup?.name ||
    (activeLiveSession?.status === 'live' ? activeLiveSession.groupName : '') ||
    '';

  // Recent conversations for the built-in Quick Xabarlar slide-panel
  const quickConversations = useMemo(() => {
    const items = [];
    const metaMap = chatMeta || {};

    safeGroups.forEach((g, idx) => {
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
  }, [safeGroups, staffUsers, chatMeta]);

  const filteredSearchResults = useMemo(() => {
    const q = sidebarQuery.trim().toLowerCase();
    if (!q) return [];
    const routeHits = QUICK_SEARCH_ROUTES.filter((r) =>
      r.label.toLowerCase().includes(q)
    ).map((r) => ({ type: 'route', ...r }));
    const groupHits = safeGroups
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
    const studentHits = (Array.isArray(students) ? students : [])
      .filter(
        (s) =>
          String(s.name || '').toLowerCase().includes(q) ||
          String(s.id || '').toLowerCase().includes(q)
      )
      .slice(0, 4)
      .map((s) => ({
        type: 'student',
        id: s.id,
        label: s.name,
        sub: s.group || '',
        icon: GraduationCap,
      }));
    return [...routeHits, ...groupHits, ...studentHits];
  }, [sidebarQuery, safeGroups, students]);

  const currentTitle = SCREEN_TITLES_MAP[location.pathname] || 'Bosh sahifa';

  const handleToggleTheme = () => {
    const nextDark = !isDark;
    toggleTheme();
    if (typeof updateUiThemeMode === 'function') {
      updateUiThemeMode(nextDark ? 'dark' : 'light');
    }
  };

  const handleNavigateRoute = (path) => {
    setCollapsedGroupsPopoverOpen(false);
    setProfileMenuOpen(false);
    if (path === '/app/students/groups' && typeof setSelectedFinanceGroupId === 'function') {
      setSelectedFinanceGroupId(null);
    }
    navigate(path);
  };

  const handleSelectSidebarGroup = (groupId) => {
    setCollapsedGroupsPopoverOpen(false);
    setProfileMenuOpen(false);
    if (typeof setSelectedFinanceGroupId === 'function') {
      setSelectedFinanceGroupId(groupId);
    }
    navigate('/app/students/groups');
  };

  const handleCreateNewGroupShortcut = (e) => {
    if (e) e.stopPropagation();
    setCollapsedGroupsPopoverOpen(false);
    setProfileMenuOpen(false);
    navigate('/app/timetable?createGroup=1');
  };

  // Click empty space inside sidebar to toggle open/close smoothly
  const handleSidebarEmptyClick = (e) => {
    if (e.target.closest('button, a, input, [role="button"], [role="menu"], [role="group"]')) return;
    setCollapsedGroupsPopoverOpen(false);
    setProfileMenuOpen(false);
    if (sidebarExpanded) {
      setSidebarMessagesOpen(false);
      setSearchMode(false);
      setSidebarExpanded(false);
    } else {
      setSidebarExpanded(true);
    }
  };

  const handleOpenSearch = () => {
    setSidebarExpanded(true);
    setSidebarMessagesOpen(false);
    setCollapsedGroupsPopoverOpen(false);
    setProfileMenuOpen(false);
    setSearchMode(true);
    requestAnimationFrame(() => searchInputRef.current?.focus());
  };

  const handleClickMessagesNav = () => {
    setCollapsedGroupsPopoverOpen(false);
    setProfileMenuOpen(false);
    setSidebarExpanded(true);
    setSidebarMessagesOpen(true);
  };

  const teacherInitials = getInitials(teacher?.name, 'U');
  const compactTeacherName = formatCompactTeacherName(teacher?.name);

  const isExactPath = (targetPath) => location.pathname === targetPath;
  const isGroupsPageActive = location.pathname === '/app/students/groups';
  const isStudentsMgmtActive =
    location.pathname.startsWith('/app/students') && location.pathname !== '/app/students/groups';
  const isFinanceActive = location.pathname.startsWith('/app/finance');

  const isCabinetTabActive =
    location.pathname === '/app/cabinet' ||
    location.pathname.startsWith('/app/students') ||
    location.pathname.startsWith('/app/finance') ||
    location.pathname.startsWith('/app/homework') ||
    location.pathname.startsWith('/app/lessons') ||
    location.pathname === '/app/timetable' ||
    location.pathname === '/app/ranking';

  return (
    <div className="app-shell">
      {/* ==================== LINEAR-MATTE 4-SECTION SIDEBAR (64px / 256px) ==================== */}
      <aside
        ref={sidebarRef}
        id="bisSidebar"
        className={`bis-rail-sidebar ${sidebarExpanded ? 'is-expanded' : ''}`}
        aria-label="Asosiy navigatsiya"
        onClick={handleSidebarEmptyClick}
      >
        {/* Right-edge circular expand/collapse toggle */}
        <button
          type="button"
          id="btnToggleSidebarHamburger"
          className="bis-rail-edge-toggle"
          onClick={(e) => {
            e.stopPropagation();
            setCollapsedGroupsPopoverOpen(false);
            setProfileMenuOpen(false);
            setSidebarExpanded((prev) => !prev);
          }}
          aria-label={sidebarExpanded ? "Menyuni yig'ish" : 'Menyuni kengaytirish'}
          title={sidebarExpanded ? "Yig'ish" : 'Kengaytirish'}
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
              handleNavigateRoute('/app/home');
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

        {/* Dual-Pane Sliding Viewport (Main Nav <-> Quick Xabarlar Slide-Panel) */}
        <div className="bis-rail-viewport">
          <div
            className={`bis-rail-track ${sidebarMessagesOpen ? 'is-messages-open' : ''}`}
          >
            {/* PANE 1: 4-SECTION MAIN NAVIGATION */}
            <div className="bis-rail-pane">
              <div className="bis-rail-scroll">
                {/* Search row */}
                {sidebarExpanded ? (
                  searchMode ? (
                    <div className="bis-rail-search-inline">
                      <Search size={14} strokeWidth={1.65} className="bis-rail-icon" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={sidebarQuery}
                        onChange={(e) => setSidebarQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && filteredSearchResults[0]) {
                            const hit = filteredSearchResults[0];
                            if (hit.type === 'route') {
                              handleNavigateRoute(hit.path);
                            } else if (hit.type === 'group') {
                              handleSelectSidebarGroup(hit.id);
                            } else {
                              handleNavigateRoute('/app/students/list');
                            }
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
                        <X size={13} strokeWidth={1.65} />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      id="btnSidebarQuickSearch"
                      className="bis-rail-search-btn"
                      onClick={handleOpenSearch}
                    >
                      <Search size={14} strokeWidth={1.65} />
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
                        <Search size={16} strokeWidth={1.65} />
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
                              if (hit.type === 'route') {
                                handleNavigateRoute(hit.path);
                              } else if (hit.type === 'group') {
                                handleSelectSidebarGroup(hit.id);
                              } else {
                                handleNavigateRoute('/app/students/list');
                              }
                              setSearchMode(false);
                              setSidebarQuery('');
                            }}
                          >
                            <span className="bis-rail-icon">
                              <HitIcon size={16} strokeWidth={1.65} />
                            </span>
                            <span className="bis-rail-item-label">{hit.label}</span>
                            {hit.sub && <span className="bis-rail-count">{hit.sub}</span>}
                          </button>
                        );
                      })
                    )}
                  </div>
                ) : (
                  <>
                    {/* ==================== 1. ASOSIY ==================== */}
                    {sidebarExpanded ? (
                      <div className="bis-rail-section-label">ASOSIY</div>
                    ) : (
                      <div className="bis-rail-divider" />
                    )}

                    {/* 1.1 Bosh sahifa */}
                    <div className="bis-rail-item-wrap">
                      <button
                        type="button"
                        id="nav-home"
                        className={`bis-rail-item ${isExactPath('/app/home') ? 'is-active' : ''}`}
                        onClick={() => handleNavigateRoute('/app/home')}
                        aria-label="Bosh sahifa"
                      >
                        <span className="bis-rail-icon">
                          <LayoutDashboard size={16} strokeWidth={1.65} />
                        </span>
                        {sidebarExpanded && <span className="bis-rail-item-label">Bosh sahifa</span>}
                      </button>
                      {!sidebarExpanded && (
                        <span className="bis-rail-tooltip">
                          <span>Bosh sahifa</span>
                        </span>
                      )}
                    </div>

                    {/* 1.2 Bildirishnomalar (Linear Inbox #2 position) */}
                    <div className="bis-rail-item-wrap">
                      <button
                        type="button"
                        id="nav-notifications"
                        className={`bis-rail-item ${
                          drawerState?.type === 'notifications' ? 'is-active' : ''
                        }`}
                        onClick={() => {
                          setCollapsedGroupsPopoverOpen(false);
                          setProfileMenuOpen(false);
                          setSidebarExpanded(false);
                          openNotificationsDrawer();
                        }}
                        aria-label="Bildirishnomalar"
                      >
                        <span className="bis-rail-icon">
                          <Bell size={16} strokeWidth={1.65} />
                          {!sidebarExpanded && unreadNotifsCount > 0 && (
                            <span className="bis-rail-dot" />
                          )}
                        </span>
                        {sidebarExpanded && (
                          <>
                            <span className="bis-rail-item-label">Bildirishnomalar</span>
                            {unreadNotifsCount > 0 && (
                              <span className="bis-rail-count is-quiet-pill">
                                {unreadNotifsCount > 99 ? '99+' : unreadNotifsCount}
                              </span>
                            )}
                          </>
                        )}
                      </button>
                      {!sidebarExpanded && (
                        <span className="bis-rail-tooltip">
                          <span>Bildirishnomalar</span>
                          {unreadNotifsCount > 0 && (
                            <span className="bis-rail-tooltip-count">{unreadNotifsCount}</span>
                          )}
                        </span>
                      )}
                    </div>

                    {/* 1.3 Xabarlar (Quick Slide-Panel trigger) */}
                    <div className="bis-rail-item-wrap">
                      <button
                        type="button"
                        id="nav-messages"
                        className={`bis-rail-item ${
                          isExactPath('/app/messages') ? 'is-active' : ''
                        }`}
                        onClick={handleClickMessagesNav}
                        aria-label="Xabarlar"
                      >
                        <span className="bis-rail-icon">
                          <MessageSquare size={16} strokeWidth={1.65} />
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
                              strokeWidth={1.65}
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

                    {/* ==================== 2. GURUHLARIM ==================== */}
                    {sidebarExpanded ? (
                      <div className="bis-rail-section-row">
                        <span className="bis-rail-section-label is-inline">GURUHLARIM</span>
                        <button
                          type="button"
                          id="btnSidebarCreateGroup"
                          className="bis-rail-section-action"
                          onClick={handleCreateNewGroupShortcut}
                          aria-label="Yangi guruh ochish"
                          title="Yangi guruh ochish"
                        >
                          <Plus size={13} strokeWidth={2} />
                        </button>
                      </div>
                    ) : (
                      <div className="bis-rail-divider" />
                    )}

                    {/* Standalone Guruhlar Tree (Expanded) & 1-Click Popover (Collapsed 64px) */}
                    <div className="bis-rail-item-wrap">
                      {sidebarExpanded ? (
                        <button
                          type="button"
                          id="nav-groups"
                          className={`bis-rail-item ${
                            isGroupsPageActive && !selectedFinanceGroupId ? 'is-active' : ''
                          }`}
                          onClick={() => setGroupsTreeOpen((prev) => !prev)}
                          aria-expanded={groupsTreeOpen}
                          aria-label="Guruhlar"
                        >
                          <span className="bis-rail-icon">
                            <Layers size={16} strokeWidth={1.65} />
                          </span>
                          <span className="bis-rail-item-label">Guruhlar</span>
                          <ChevronDown
                            size={14}
                            strokeWidth={1.65}
                            style={{
                              color: 'var(--bis-rail-text-muted)',
                              flexShrink: 0,
                              transform: groupsTreeOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                              transition: 'transform 150ms ease',
                            }}
                          />
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            id="nav-groups-collapsed"
                            className={`bis-rail-item ${
                              isGroupsPageActive || collapsedGroupsPopoverOpen ? 'is-active' : ''
                            }`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setProfileMenuOpen(false);
                              setCollapsedGroupsPopoverOpen((prev) => !prev);
                            }}
                            aria-haspopup="menu"
                            aria-expanded={collapsedGroupsPopoverOpen}
                            aria-label="Guruhlar"
                          >
                            <span className="bis-rail-icon">
                              <Layers size={16} strokeWidth={1.65} />
                              {activeLiveGroup && <span className="bis-rail-dot is-live" />}
                            </span>
                          </button>

                          {!collapsedGroupsPopoverOpen && (
                            <span className="bis-rail-tooltip">
                              <span>Guruhlar</span>
                              {safeGroups.length > 0 && (
                                <span className="bis-rail-tooltip-count">{safeGroups.length}</span>
                              )}
                            </span>
                          )}

                          {collapsedGroupsPopoverOpen && (
                            <div
                              className="bis-rail-groups-popover"
                              role="menu"
                              aria-label="Guruhlar"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="bis-rail-popover-header">
                                <span>GURUHLARIM</span>
                                <button
                                  type="button"
                                  className="bis-rail-section-action"
                                  onClick={handleCreateNewGroupShortcut}
                                  title="Yangi guruh ochish"
                                  aria-label="Yangi guruh ochish"
                                >
                                  <Plus size={13} strokeWidth={2} />
                                </button>
                              </div>
                              <div className="bis-rail-popover-list">
                                {safeGroups.length === 0 ? (
                                  <div className="bis-rail-popover-empty">
                                    Guruh topilmadi
                                  </div>
                                ) : (
                                  safeGroups.map((g, idx) => {
                                    const live = isGroupLiveNow(g);
                                    const activeGrp =
                                      isGroupsPageActive &&
                                      String(selectedFinanceGroupId || '') === String(g.id || '');
                                    return (
                                      <button
                                        key={`pop-grp-${g.id}`}
                                        type="button"
                                        role="menuitem"
                                        className={`bis-rail-popover-item ${activeGrp ? 'is-active' : ''}`}
                                        onClick={() => handleSelectSidebarGroup(g.id)}
                                      >
                                        <span
                                          className={`bis-rail-tree-dot ${live ? 'is-live' : ''}`}
                                          style={
                                            live
                                              ? undefined
                                              : {
                                                  background:
                                                    GROUP_DOT_COLORS[idx % GROUP_DOT_COLORS.length],
                                                }
                                          }
                                        />
                                        <span className="bis-rail-item-label">{g.name}</span>
                                        {live && (
                                          <span className="bis-rail-live-micro">JONLI</span>
                                        )}
                                      </button>
                                    );
                                  })
                                )}
                              </div>
                              <div className="bis-rail-popover-footer">
                                <button
                                  type="button"
                                  className="bis-rail-popover-all"
                                  onClick={() => handleNavigateRoute('/app/students/groups')}
                                >
                                  Barcha guruhlar
                                </button>
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    {/* Expanded Group Tree Children */}
                    {sidebarExpanded && groupsTreeOpen && (
                      <div className="bis-rail-tree" id="nav-groups-tree">
                        {safeGroups.length === 0 ? (
                          <div className="bis-rail-tree-empty">Guruhlar yo&apos;q</div>
                        ) : (
                          safeGroups.map((g, idx) => {
                            const live = isGroupLiveNow(g);
                            const activeGrp =
                              isGroupsPageActive &&
                              String(selectedFinanceGroupId || '') === String(g.id || '');
                            return (
                              <button
                                key={`tree-grp-${g.id}`}
                                type="button"
                                id={`nav-group-${g.id}`}
                                className={`bis-rail-tree-item ${activeGrp ? 'is-active' : ''}`}
                                onClick={() => handleSelectSidebarGroup(g.id)}
                                title={`${g.name}${g.time ? ` • ${g.time}` : ''}`}
                              >
                                <span
                                  className={`bis-rail-tree-dot ${live ? 'is-live' : ''}`}
                                  style={
                                    live
                                      ? undefined
                                      : {
                                          background:
                                            GROUP_DOT_COLORS[idx % GROUP_DOT_COLORS.length],
                                        }
                                  }
                                />
                                <span className="bis-rail-item-label">{g.name}</span>
                                {live && <span className="bis-rail-live-micro">JONLI</span>}
                              </button>
                            );
                          })
                        )}
                        <button
                          type="button"
                          id="nav-groups-all"
                          className="bis-rail-tree-all"
                          onClick={() => handleNavigateRoute('/app/students/groups')}
                        >
                          Barcha guruhlar
                        </button>
                      </div>
                    )}

                    {/* ==================== 3. O'QUV JARAYONI ==================== */}
                    {sidebarExpanded ? (
                      <div className="bis-rail-section-label">O&apos;QUV JARAYONI</div>
                    ) : (
                      <div className="bis-rail-divider" />
                    )}

                    {[
                      {
                        id: 'my-lessons',
                        label: 'Darslarim',
                        icon: BookMarked,
                        path: '/app/my-lessons',
                      },
                      {
                        id: 'journal',
                        label: 'Jurnal',
                        icon: ClipboardCheck,
                        path: '/app/journal',
                      },
                      {
                        id: 'homework',
                        label: 'Uyga vazifalar',
                        icon: ClipboardList,
                        path: '/app/homework',
                      },
                      {
                        id: 'timetable',
                        label: 'Dars jadvali',
                        icon: Calendar,
                        path: '/app/timetable',
                      },
                      {
                        id: 'lessons',
                        label: 'Kutubxona',
                        icon: BookOpen,
                        path: '/app/lessons',
                      },
                    ].map((item) => {
                      const Icon = item.icon;
                      const active =
                        location.pathname === item.path ||
                        location.pathname.startsWith(`${item.path}/`) ||
                        (item.id === 'lessons' && location.pathname.startsWith('/app/library/'));
                      return (
                        <div key={item.id} className="bis-rail-item-wrap">
                          <button
                            type="button"
                            id={`nav-${item.id}`}
                            className={`bis-rail-item ${active ? 'is-active' : ''}`}
                            onClick={() => handleNavigateRoute(item.path)}
                            aria-label={item.label}
                          >
                            <span className="bis-rail-icon">
                              <Icon size={16} strokeWidth={1.65} />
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

                    {/* ==================== 4. BOSHQARUV ==================== */}
                    {sidebarExpanded ? (
                      <div className="bis-rail-section-label">BOSHQARUV</div>
                    ) : (
                      <div className="bis-rail-divider" />
                    )}

                    {/* 4.1 O'quvchilar (No sidebar submenu — tabs inside page) */}
                    <div className="bis-rail-item-wrap">
                      <button
                        type="button"
                        id="nav-students"
                        className={`bis-rail-item ${isStudentsMgmtActive ? 'is-active' : ''}`}
                        onClick={() => handleNavigateRoute('/app/students/list')}
                        aria-label="O'quvchilar"
                      >
                        <span className="bis-rail-icon">
                          <Users size={16} strokeWidth={1.65} />
                        </span>
                        {sidebarExpanded && (
                          <span className="bis-rail-item-label">O&apos;quvchilar</span>
                        )}
                      </button>
                      {!sidebarExpanded && (
                        <span className="bis-rail-tooltip">
                          <span>O&apos;quvchilar</span>
                        </span>
                      )}
                    </div>

                    {/* 4.2 Moliya (No sidebar submenu — tabs inside page + quiet debtors badge) */}
                    <div className="bis-rail-item-wrap">
                      <button
                        type="button"
                        id="nav-finance"
                        className={`bis-rail-item ${isFinanceActive ? 'is-active' : ''}`}
                        onClick={() => handleNavigateRoute('/app/finance/salary')}
                        aria-label="Moliya"
                      >
                        <span className="bis-rail-icon">
                          <Wallet size={16} strokeWidth={1.65} />
                          {!sidebarExpanded && debtorsCount > 0 && (
                            <span className="bis-rail-dot is-warn" />
                          )}
                        </span>
                        {sidebarExpanded && (
                          <>
                            <span className="bis-rail-item-label">Moliya</span>
                            {debtorsCount > 0 && (
                              <span
                                className="bis-rail-count is-quiet-pill"
                                title={`${debtorsCount} ta qarzdor`}
                              >
                                {debtorsCount > 99 ? '99+' : debtorsCount}
                              </span>
                            )}
                          </>
                        )}
                      </button>
                      {!sidebarExpanded && (
                        <span className="bis-rail-tooltip">
                          <span>Moliya</span>
                          {debtorsCount > 0 && (
                            <span className="bis-rail-tooltip-count">{debtorsCount}</span>
                          )}
                        </span>
                      )}
                    </div>

                    {/* 4.3 Reyting */}
                    <div className="bis-rail-item-wrap">
                      <button
                        type="button"
                        id="nav-ranking"
                        className={`bis-rail-item ${isExactPath('/app/ranking') ? 'is-active' : ''}`}
                        onClick={() => handleNavigateRoute('/app/ranking')}
                        aria-label="Reyting"
                      >
                        <span className="bis-rail-icon">
                          <Trophy size={16} strokeWidth={1.65} />
                        </span>
                        {sidebarExpanded && <span className="bis-rail-item-label">Reyting</span>}
                      </button>
                      {!sidebarExpanded && (
                        <span className="bis-rail-tooltip">
                          <span>Reyting</span>
                        </span>
                      )}
                    </div>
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
                    <ChevronLeft size={15} strokeWidth={1.65} />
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

        {/* ==================== PINNED PROFILE FOOTER (1px DIVIDER) ==================== */}
        <div className="bis-rail-footer">
          {sidebarExpanded && (
            <div className="bis-rail-lang-row" id="sidebarLangRow" onClick={(e) => e.stopPropagation()}>
              <span className="bis-rail-lang-label">
                <Globe size={13} strokeWidth={1.75} />
                <span>Til</span>
              </span>
              <LanguageSwitcher
                variant="segmented"
                onLanguageChange={updateAppLanguage}
                className="bis-rail-lang-seg"
              />
            </div>
          )}
          <div className="bis-rail-footer-inner">
            {sidebarExpanded ? (
              <>
                <button
                  type="button"
                  id="btnSidebarProfileMain"
                  className="bis-rail-profile-trigger"
                  onClick={() => handleNavigateRoute('/app/cabinet')}
                  title="Shaxsiy kabinet"
                >
                  <span className="bis-rail-avatar-wrap">
                    {teacher?.avatar ? (
                      <img
                        src={teacher.avatar}
                        alt={teacher.name}
                        className="bis-rail-avatar-img"
                      />
                    ) : (
                      <span className="bis-rail-avatar-initials">{teacherInitials}</span>
                    )}
                    <span className="bis-rail-online-dot" aria-hidden="true" />
                  </span>
                  <span className="bis-rail-profile-meta">
                    <span className="bis-rail-profile-name js-teacher-name">
                      {compactTeacherName}
                    </span>
                    {teacher?.id && (
                      <span className="bis-rail-profile-id tabular-nums">ID: {teacher.id}</span>
                    )}
                  </span>
                </button>

                <div className="bis-rail-footer-actions">
                  <button
                    type="button"
                    id="btnSidebarThemeIcon"
                    className="bis-rail-footer-icon-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleTheme();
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
                    id="btnSidebarProfileMenu"
                    className={`bis-rail-footer-icon-btn ${profileMenuOpen ? 'is-open' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setCollapsedGroupsPopoverOpen(false);
                      setProfileMenuOpen((prev) => !prev);
                    }}
                    aria-haspopup="menu"
                    aria-expanded={profileMenuOpen}
                    aria-label="Profil menyusi"
                    title="Profil menyusi"
                  >
                    <MoreHorizontal size={15} strokeWidth={1.75} />
                  </button>
                </div>
              </>
            ) : (
              <div className="bis-rail-item-wrap">
                <button
                  type="button"
                  id="btnSidebarProfileCollapsed"
                  className="bis-rail-avatar-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCollapsedGroupsPopoverOpen(false);
                    setProfileMenuOpen((prev) => !prev);
                  }}
                  aria-haspopup="menu"
                  aria-expanded={profileMenuOpen}
                  aria-label="Profil menyusi"
                >
                  <span className="bis-rail-avatar-wrap">
                    {teacher?.avatar ? (
                      <img
                        src={teacher.avatar}
                        alt={teacher.name}
                        className="bis-rail-avatar-img"
                      />
                    ) : (
                      <span className="bis-rail-avatar-initials">{teacherInitials}</span>
                    )}
                    <span className="bis-rail-online-dot" aria-hidden="true" />
                  </span>
                </button>
                {!profileMenuOpen && (
                  <span className="bis-rail-tooltip">
                    <span className="js-teacher-name">{compactTeacherName}</span>
                  </span>
                )}
              </div>
            )}

            {/* Upward Profile Menu Popover (Shaxsiy kabinet, Sozlamalar, Tark etish) */}
            {profileMenuOpen && (
              <div
                id="sidebarProfileMenuPopover"
                className={`bis-rail-profile-popover ${
                  sidebarExpanded ? 'is-expanded' : 'is-collapsed'
                }`}
                role="menu"
                aria-label="Profil menyusi"
                onClick={(e) => e.stopPropagation()}
              >
                {!sidebarExpanded && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className="bis-rail-menu-item"
                      onClick={() => {
                        handleToggleTheme();
                        setProfileMenuOpen(false);
                      }}
                    >
                      {isDark ? (
                        <Sun size={15} strokeWidth={1.65} />
                      ) : (
                        <Moon size={15} strokeWidth={1.65} />
                      )}
                      <span>{isDark ? 'Kunduzgi rejim' : 'Tungi rejim'}</span>
                    </button>
                    <div className="bis-rail-popover-lang">
                      <span className="bis-rail-lang-label">
                        <Globe size={13} strokeWidth={1.75} />
                        <span>Til</span>
                      </span>
                      <LanguageSwitcher
                        variant="segmented"
                        onLanguageChange={updateAppLanguage}
                        className="bis-rail-lang-seg"
                      />
                    </div>
                    <div className="bis-rail-menu-sep" />
                  </>
                )}

                <button
                  type="button"
                  role="menuitem"
                  id="menuSidebarCabinet"
                  className="bis-rail-menu-item"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    handleNavigateRoute('/app/cabinet');
                  }}
                >
                  <User size={15} strokeWidth={1.65} />
                  <span>Shaxsiy kabinet</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  id="menuSidebarSettings"
                  className="bis-rail-menu-item"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    setSidebarExpanded(false);
                    if (typeof openSettingsModal === 'function') {
                      openSettingsModal();
                    } else {
                      navigate('/app/cabinet');
                    }
                  }}
                >
                  <Settings size={15} strokeWidth={1.65} />
                  <span>Sozlamalar</span>
                </button>

                <div className="bis-rail-menu-sep" />

                <button
                  type="button"
                  role="menuitem"
                  id="btnSidebarLogout"
                  className="bis-rail-menu-item is-danger"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    setSidebarExpanded(false);
                    openLogoutConfirmModal();
                  }}
                >
                  <LogOut size={15} strokeWidth={1.65} />
                  <span>Tark etish</span>
                </button>
              </div>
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
            {/* Compact AI Assistant Trigger */}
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

            <LanguageSwitcher
              variant="popover"
              onLanguageChange={updateAppLanguage}
            />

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
              onClick={togglePrivacy}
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

            {/* Single Desktop Kabinet / Teacher Profile Entry Point */}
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

      {/* ==================== MOBILE 5-TAB BOTTOM BAR (KABINET RESTORED, ZERO TRUNCATION) ==================== */}
      <nav className="mobile-bottom-nav" aria-label="Mobil navigatsiya">
        {[
          {
            id: 'asosiy',
            label: 'Asosiy',
            path: '/app/home',
            icon: Home,
            isActive: () => location.pathname === '/app/home',
          },
          {
            id: 'darslar',
            label: 'Darslar',
            path: '/app/my-lessons',
            icon: BookMarked,
            isActive: () => location.pathname.startsWith('/app/my-lessons'),
          },
          {
            id: 'jurnal',
            label: 'Jurnal',
            path: '/app/journal',
            icon: ClipboardCheck,
            isActive: () => location.pathname === '/app/journal',
          },
          {
            id: 'chat',
            label: 'Chat',
            path: '/app/messages',
            icon: MessageCircle,
            badge: unreadMessagesCount,
            isActive: () => location.pathname === '/app/messages',
          },
          {
            id: 'kabinet',
            label: 'Kabinet',
            path: '/app/cabinet',
            icon: User,
            isActive: () => isCabinetTabActive,
          },
        ].map((item) => {
          const NavIcon = item.icon;
          const active = item.isActive();
          return (
            <button
              key={item.id}
              type="button"
              id={`mob-nav-${item.id}`}
              onClick={() => navigate(item.path)}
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
      </nav>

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
