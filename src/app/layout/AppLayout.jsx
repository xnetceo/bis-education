import React, { useState, useEffect, useRef } from 'react';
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
  GraduationCap,
  LogOut,
  Home,
  MessageCircle,
  User,
  X,
  ChevronDown,
  Award,
  CheckCircle2,
  AlertTriangle,
  Layers,
  Search,
  Check,
} from 'lucide-react';

const NAV_ITEMS = [
  { id: 'home', label: 'Bosh sahifa', icon: LayoutDashboard, path: '/app/home' },
  { id: 'journal', label: 'Jurnal', icon: ClipboardCheck, path: '/app/journal' },
  {
    id: 'students',
    label: "O'quvchilar",
    icon: Users,
    path: '/app/students/list',
    children: [
      { id: 'students-groups', label: 'Guruhlar', icon: Layers, path: '/app/students/groups' },
      { id: 'students-list', label: "Barcha o'quvchilar", icon: GraduationCap, path: '/app/students/list' },
      { id: 'students-top', label: "A'lochilar", icon: Award, path: '/app/students/top' },
    ],
  },
  {
    id: 'finance',
    label: 'Moliya',
    icon: Wallet,
    path: '/app/finance/paid',
    children: [
      { id: 'finance-paid', label: "To'laganlar", icon: CheckCircle2, path: '/app/finance/paid' },
      { id: 'finance-debtors', label: 'Qarzdorlar', icon: AlertTriangle, path: '/app/finance/debtors' },
      { id: 'finance-salary', label: 'Oylik daromad', icon: Coins, path: '/app/finance/salary' },
    ],
  },
  { id: 'my-lessons', label: 'Darslarim', icon: BookMarked, path: '/app/my-lessons' },
  { id: 'lessons', label: 'Kutubxona', icon: BookOpen, path: '/app/lessons' },
  { id: 'homework', label: 'Uyga vazifalar', icon: ClipboardList, path: '/app/homework' },
  { id: 'timetable', label: 'Dars jadvali', icon: Calendar, path: '/app/timetable' },
  { id: 'messages', label: 'Xabarlar', icon: MessageSquare, path: '/app/messages' },
  { id: 'ranking', label: 'Reyting', icon: Trophy, path: '/app/ranking' },
];

const SCREEN_TITLES_MAP = {
  '/app/home': 'Bosh sahifa',
  '/app/journal': 'Jurnal',
  '/app/students': "O'quvchilar",
  '/app/students/groups': "O'quvchilar • Guruhlar",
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

export default function AppLayout() {
  const { isDark, toggleTheme } = useTheme();
  const {
    teacher,
    groups,
    activeGroupId,
    setActiveGroupId,
    notifications,
    chatMeta,
    enableLessonNotifications,
    privacyMode,
    togglePrivacy,
    openCoinsHistoryModal,
    openNotificationsDrawer,
    openLogoutConfirmModal,
    jumpToJournalGroup,
    liveNotifBanner,
    dismissLiveNotifBanner,
    updateUiThemeMode,
    activeLiveSession,
  } = usePlatform();

  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [headerScrolled, setHeaderScrolled] = useState(false);
  const [openAccordions, setOpenAccordions] = useState({
    students: false,
    finance: false,
  });
  const sidebarRef = useRef(null);
  const [groupMenuOpen, setGroupMenuOpen] = useState(false);
  const [groupSearch, setGroupSearch] = useState('');
  const groupMenuRef = useRef(null);

  useEffect(() => {
    if (!groupMenuOpen) return;
    const handleOutside = (e) => {
      if (groupMenuRef.current && !groupMenuRef.current.contains(e.target)) {
        setGroupMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [groupMenuOpen]);

  useEffect(() => {
    setGroupMenuOpen(false);
    setGroupSearch('');
  }, [location.pathname]);

  useEffect(() => {
    const onScroll = () => setHeaderScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const unreadNotifsCount = Array.isArray(notifications)
    ? notifications.filter((n) => !n.read).length
    : 0;
  const unreadMessagesCount = Object.values(chatMeta || {}).reduce(
    (sum, meta) => sum + (Number(meta?.unreadCount ?? meta?.unread) || 0),
    0
  );

  // Active lesson: show compact "Jonli · GroupName" next to section title when a lesson is live
  const activeLiveGroup = groups.find((g) => g.isLive) || null;
  const activeLiveGroupName =
    activeLiveGroup?.name ||
    (activeLiveSession?.status === 'live' ? activeLiveSession.groupName : '') ||
    '';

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

  // Enable smooth drag-to-scroll on horizontal strips (both touch and mouse drag in mobile/tablet mode)
  useEffect(() => {
    const HORIZONTAL_SELECTOR =
      '#home8StatusCards, .in-day-pills-box, .in-group-tabs-bar, .day-filter-pills, .group-tabs-strip, .mob-filter-strip, .timetable-matrix-scroll';
    let activeEl = null;
    let isDown = false;
    let startX = 0;
    let scrollLeft = 0;
    let moved = false;

    const onPointerDown = (e) => {
      if (e.pointerType === 'touch') return; // Native touch scroll handles touch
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

  useEffect(() => {
    const onDocClick = (e) => {
      if (sidebarExpanded && sidebarRef.current && !sidebarRef.current.contains(e.target)) {
        setSidebarExpanded(false);
      }
      const hasOpenAccordion = openAccordions.students || openAccordions.finance;
      if (hasOpenAccordion && !e.target.closest?.('[data-accordion-item="true"]')) {
        setOpenAccordions({ students: false, finance: false });
      }
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, [sidebarExpanded, openAccordions.students, openAccordions.finance]);

  const handleSidebarEmptyClick = (e) => {
    if (
      !e.target.closest(
        '.nav-btn, #btnToggleSidebarHamburger, #brandHomeBtn, #sidebarProfileCard, button, a'
      )
    ) {
      e.stopPropagation();
      setSidebarExpanded((prev) => !prev);
    }
  };

  const handleToggleTheme = () => {
    if (typeof updateUiThemeMode === 'function') {
      updateUiThemeMode(isDark ? 'light' : 'dark');
    } else {
      toggleTheme();
    }
  };

  const handleTogglePrivacy = () => {
    togglePrivacy();
  };

  const activeNav = NAV_ITEMS.find((item) => {
    if (item.id === 'finance') return location.pathname.startsWith('/app/finance');
    if (item.id === 'students') return location.pathname.startsWith('/app/students');
    return location.pathname === item.path;
  });
  const ActiveIcon = activeNav?.icon || LayoutDashboard;
  const activeSectionTitle = SCREEN_TITLES_MAP[location.pathname] || 'Bosh sahifa';

  return (
    <div className="app-shell">
      {/* ==================== CHAP YON MENYU ==================== */}
      <aside
        ref={sidebarRef}
        id="sidebar"
        onClick={handleSidebarEmptyClick}
        className={`sidebar ${sidebarExpanded ? 'expanded' : ''}`}
      >
        <div className="sidebar-brand-banner">
          <div
            className="bis-brand-row"
            id="brandHomeBtn"
            onClick={() => navigate('/app/home')}
            title="Bosh sahifa"
          >
            <div className="bis-emblem-box">
              <img src="/bis-owl-white.png" alt="BIS Logo" className="bis-emblem-img" />
            </div>
            <div className="bis-brand-text">
              <span className="bis-brand-name">BIS Ustoz</span>
            </div>
          </div>
          <button
            type="button"
            className="sidebar-hamburger-btn"
            id="btnToggleSidebarHamburger"
            aria-label={sidebarExpanded ? 'Menyuni yigish' : 'Menyuni kengaytirish'}
            onClick={(e) => {
              e.stopPropagation();
              setSidebarExpanded((prev) => !prev);
            }}
            title="Menyuni kengaytirish"
          >
            <svg
              id="sidebarLayoutIconSvg"
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect width="18" height="18" x="3" y="3" rx="2" />
              <path d="M9 3v18" />
              {sidebarExpanded ? <path d="m16 15-3-3 3-3" /> : <path d="m14 9 3 3-3 3" />}
            </svg>
          </button>
        </div>

        <nav className="sidebar-nav">
          <ul className="nav-list" id="mainNavList">
            {NAV_ITEMS.map((item) => {
              const IconComp = item.icon;
              const hasChildren = Array.isArray(item.children) && item.children.length > 0;
              const active =
                item.id === 'finance'
                  ? location.pathname.startsWith('/app/finance')
                  : item.id === 'students'
                  ? location.pathname.startsWith('/app/students')
                  : location.pathname === item.path;
              const isOpen = hasChildren && Boolean(openAccordions[item.id]);

              return (
                <li
                  key={item.id}
                  className="nav-item-li"
                  data-accordion-item={hasChildren ? 'true' : undefined}
                  style={{ position: 'relative' }}
                >
                  <button
                    type="button"
                    id={`nav-item-${item.id}`}
                    aria-expanded={hasChildren ? isOpen : undefined}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (hasChildren) {
                        setOpenAccordions((prev) => ({
                          students: item.id === 'students' ? !prev.students : false,
                          finance: item.id === 'finance' ? !prev.finance : false,
                        }));
                      } else {
                        setOpenAccordions({ students: false, finance: false });
                        navigate(item.path);
                      }
                    }}
                    className={`nav-btn ${active ? 'active' : ''} ${hasChildren ? 'has-accordion' : ''}`}
                    title={item.label}
                  >
                    <span className="nav-icon-wrap">
                      <IconComp size={20} strokeWidth={2.2} />
                      {hasChildren && !sidebarExpanded && (
                        <ChevronDown
                          size={11}
                          strokeWidth={2.6}
                          className={`nav-collapsed-chevron ${isOpen ? 'is-open' : ''}`}
                        />
                      )}
                    </span>
                    <span className="nav-label">{item.label}</span>
                    {hasChildren && (
                      <ChevronDown
                        size={15}
                        strokeWidth={2.3}
                        className={`nav-accordion-chevron ${isOpen ? 'is-open' : ''}`}
                      />
                    )}
                  </button>

                  {hasChildren && isOpen && (
                    <ul className="nav-sublist" role="group" aria-label={`${item.label} bo'limlari`}>
                      {item.children.map((sub) => {
                        const SubIcon = sub.icon;
                        const subActive = location.pathname === sub.path;
                        return (
                          <li key={sub.id}>
                            <button
                              type="button"
                              id={`nav-sub-${sub.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate(sub.path);
                              }}
                              className={`nav-sub-btn ${subActive ? 'active' : ''}`}
                              title={sub.label}
                            >
                              <SubIcon size={16} strokeWidth={2.2} />
                              <span className="nav-sub-label">{sub.label}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            id="nav-item-logout"
            onClick={(e) => {
              e.stopPropagation();
              openLogoutConfirmModal();
            }}
            className="nav-btn"
            title="Tark etish"
          >
            <LogOut size={20} strokeWidth={2.2} />
            <span className="nav-label">Tark etish</span>
          </button>
        </div>
      </aside>

      {/* ==================== ASOSIY ISH MAYDONI ==================== */}
      <div className="workspace-wrap">
        <header className={`top-header ${headerScrolled ? 'is-scrolled' : ''}`}>
          <div className="header-left-context">
            <div className="header-section-breadcrumb" id="headerActiveSectionTitle">
              <ActiveIcon size={18} strokeWidth={2.2} />
              <span id="headerActiveSectionText">{activeSectionTitle}</span>
            </div>

            {Array.isArray(groups) &&
              groups.length > 0 &&
              ['/app/journal', '/app/homework', '/app/students'].some((prefix) =>
                location.pathname.startsWith(prefix)
              ) && (() => {
                const selectedGroup =
                  groups.find((g) => g.id === activeGroupId) || groups[0];
                const q = groupSearch.trim().toLowerCase();
                const filteredGroups = q
                  ? groups.filter(
                      (g) =>
                        String(g.name || '').toLowerCase().includes(q) ||
                        String(g.time || '').toLowerCase().includes(q) ||
                        String(g.level || '').toLowerCase().includes(q)
                    )
                  : groups;
                return (
                  <div
                    ref={groupMenuRef}
                    className="relative"
                    data-testid="central-group-selector"
                  >
                    <button
                      type="button"
                      id="centralActiveGroupSelect"
                      aria-label="Faol guruhni tanlash"
                      aria-expanded={groupMenuOpen}
                      onClick={() => setGroupMenuOpen((prev) => !prev)}
                      className="header-group-select-wrap flex items-center gap-2 cursor-pointer"
                    >
                      <Layers size={14} className="text-blue-700 dark:text-blue-400 shrink-0" />
                      <span className="truncate max-w-[180px] sm:max-w-[220px] text-left font-semibold text-[13px]">
                        {selectedGroup?.name}
                        {selectedGroup?.time ? ` · ${selectedGroup.time}` : ''}
                      </span>
                      <ChevronDown
                        size={14}
                        className={`shrink-0 opacity-70 transition-transform ${groupMenuOpen ? 'rotate-180' : ''}`}
                      />
                    </button>

                    {groupMenuOpen && (
                      <div className="absolute left-0 top-full mt-2 z-50 w-[290px] rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#111722] shadow-2xl p-2">
                        <div className="flex items-center gap-2 px-2.5 py-1.5 mb-1.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/60">
                          <Search size={14} className="text-slate-400 shrink-0" />
                          <input
                            type="text"
                            value={groupSearch}
                            onChange={(e) => setGroupSearch(e.target.value)}
                            placeholder="Guruh qidirish..."
                            autoFocus
                            className="w-full bg-transparent text-[13px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                          />
                        </div>
                        <div className="max-h-[260px] overflow-y-auto space-y-0.5">
                          {filteredGroups.length === 0 ? (
                            <div className="px-3 py-4 text-center text-[12.5px] text-slate-500 dark:text-slate-400">
                              Mos guruh topilmadi
                            </div>
                          ) : (
                            filteredGroups.map((g) => {
                              const isSelected = g.id === (selectedGroup?.id || '');
                              return (
                                <button
                                  key={g.id}
                                  type="button"
                                  onClick={() => {
                                    setActiveGroupId(g.id);
                                    setGroupMenuOpen(false);
                                    setGroupSearch('');
                                  }}
                                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition cursor-pointer ${
                                    isSelected
                                      ? 'bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-200'
                                      : 'hover:bg-slate-100 dark:hover:bg-white/[0.06] text-slate-800 dark:text-slate-200'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <div className="truncate text-[13px] font-semibold">
                                      {g.name}
                                    </div>
                                    <div className="truncate text-[11.5px] text-slate-500 dark:text-slate-400">
                                      {[g.time, g.level, typeof g.students === 'number' ? `${g.students} o‘quvchi` : '']
                                        .filter(Boolean)
                                        .join(' · ')}
                                    </div>
                                  </div>
                                  {isSelected && <Check size={15} className="shrink-0 text-indigo-500" />}
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

            {activeLiveGroupName && (
              <div
                className="header-live-status"
                id="liveClockBar"
                data-testid="header-live-indicator"
                title={`Jonli dars: ${activeLiveGroupName}`}
              >
                <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
                <span className="text-emerald-600 dark:text-emerald-400 font-bold">Jonli</span>
                <span className="opacity-45" aria-hidden="true">·</span>
                <span id="liveDayAndTimeText" className="truncate font-semibold">
                  {activeLiveGroupName}
                </span>
              </div>
            )}
          </div>

          <div className="header-actions">
            <button
              type="button"
              className="theme-switch-pill"
              id="btnHeaderThemeToggle"
              aria-label="Kun va tun rejimini almashtirish"
              onClick={handleToggleTheme}
              title="Kun va Tun rejimi"
            >
              {isDark ? <Sun size={16} strokeWidth={2.2} /> : <Moon size={16} strokeWidth={2.2} />}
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
              {privacyMode ? <EyeOff size={18} strokeWidth={2.1} /> : <Eye size={18} strokeWidth={2.1} />}
            </button>

            <button
              type="button"
              className="icon-action-btn coin-action-btn"
              id="btnHeaderCoinsPopover"
              aria-label="Bonus tangalar"
              onClick={openCoinsHistoryModal}
              title="Bonus tangalar"
            >
              <Coins size={18} strokeWidth={2.1} />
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
                <BellRing size={18} strokeWidth={2.2} />
              ) : (
                <Bell size={18} strokeWidth={2.1} />
              )}
              {unreadNotifsCount > 0 && (
                <span
                  id="headerNotificationsUnreadBadge"
                  style={{
                    position: 'absolute',
                    top: -5,
                    right: -5,
                    minWidth: 19,
                    height: 19,
                    padding: '0 5px',
                    borderRadius: 999,
                    background: '#DC2626',
                    color: '#FFFFFF',
                    fontSize: 11,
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
              <MessageSquare size={18} strokeWidth={2.1} />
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
                {teacher.avatar ? (
                  <img
                    src={teacher.avatar}
                    alt={teacher.name}
                    className="js-teacher-avatar"
                    width="34"
                    height="34"
                  />
                ) : (
                  <span className="header-teacher-initials">
                    {String(teacher.name || 'JA')
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((p) => p[0]?.toUpperCase() || '')
                      .join('') || 'JA'}
                  </span>
                )}
                <div className="header-teacher-meta">
                  <span className="header-teacher-name js-teacher-name">{teacher.name}</span>
                  <span className="header-teacher-role" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    O&apos;qituvchi {teacher.id ? `• ID: ${teacher.id}` : ''}
                  </span>
                </div>
              </button>
            )}
          </div>
        </header>

        <LiveLessonBanner />

        {!teacher.notificationsEnabled && location.pathname !== '/app/messages' && (
          <div
            id="lessonNotificationOptInBar"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '9px 18px',
              background: 'var(--bg-card)',
              borderBottom: '1px solid var(--border)',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <span
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 8,
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--text-main)',
                  flexShrink: 0,
                }}
              >
                <Bell size={15} strokeWidth={2.3} />
              </span>
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-main)' }}>
                Har bir dars boshlanishidan 10 daqiqa oldin va dars boshlanganda bildirishnoma yuborilsinmi?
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

      {/* Mobile Bottom Nav */}
      <nav className="mobile-bottom-nav" aria-label="Mobil navigatsiya">
        {[
          {
            id: 'asosiy',
            label: 'Asosiy',
            path: '/app/home',
            icon: Home,
            isActive: (p) => p === '/app/home',
          },
          {
            id: 'oquvchilar',
            label: "O'quvchilar",
            path: '/app/students/list',
            icon: GraduationCap,
            isActive: (p) => p.startsWith('/app/students'),
          },
          {
            id: 'chat',
            label: 'Chat',
            path: '/app/messages',
            icon: MessageCircle,
            isActive: (p) => p === '/app/messages',
          },
          {
            id: 'vazifalar',
            label: 'Vazifalar',
            path: '/app/homework',
            icon: ClipboardList,
            isActive: (p) => p.startsWith('/app/homework'),
          },
          {
            id: 'kutubxona',
            label: 'Darslar',
            path: '/app/my-lessons',
            icon: BookMarked,
            isActive: (p) =>
              p.startsWith('/app/my-lessons') ||
              p.startsWith('/app/lessons') ||
              p === '/app/journal' ||
              p === '/app/timetable',
          },
          {
            id: 'profil',
            label: 'Profil',
            path: '/app/cabinet',
            icon: User,
            isActive: (p) =>
              p === '/app/cabinet' || p.startsWith('/app/finance') || p === '/app/ranking',
          },
        ].map((item) => {
          const NavIcon = item.icon;
          const active = item.isActive(location.pathname);
          return (
            <button
              key={item.id}
              type="button"
              id={`mob-nav-${item.id}`}
              onClick={() => navigate(item.path)}
              className={`mob-nav-btn ${active ? 'active' : ''}`}
              aria-current={active ? 'page' : undefined}
            >
              <NavIcon size={21} strokeWidth={active ? 2.4 : 1.9} />
              <span className="mob-nav-label">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Live Noticeable Notification Alert Banner */}
      {liveNotifBanner && (
        <div
          id="liveNotificationAlertBanner"
          role="status"
          aria-live="polite"
          style={{
            position: 'fixed',
            top: 72,
            right: 20,
            zIndex: 1450,
            maxWidth: 380,
            width: 'calc(100vw - 32px)',
            background: 'var(--bg-card)',
            border: '1px solid var(--border)',
            borderRadius: 14,
            boxShadow: 'var(--shadow-lg)',
            padding: '14px 16px',
            display: 'flex',
            alignItems: 'flex-start',
            gap: 12,
          }}
        >
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              background: 'rgba(220, 38, 38, 0.1)',
              color: liveNotifBanner.tagColor || '#DC2626',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <BellRing size={18} strokeWidth={2.3} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <strong style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--text-main)' }}>
                {liveNotifBanner.name || liveNotifBanner.title || 'Yangi bildirishnoma'}
              </strong>
              <button
                type="button"
                aria-label="Yopish"
                onClick={dismissLiveNotifBanner}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: 2,
                  display: 'inline-flex',
                }}
              >
                <X size={15} />
              </button>
            </div>
            <div style={{ fontSize: 12.5, lineHeight: 1.45, color: 'var(--text-secondary)', marginTop: 3 }}>
              {liveNotifBanner.text}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 9 }}>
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

      {/* Spacious BIS AI Workspace Modal (launcher hidden inside Messenger so it never covers composer) */}
      <AIAssistantPanel hideFloatingTrigger={location.pathname === '/app/messages'} />
    </div>
  );
}
