import React, { useState, useEffect, useRef } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useTheme } from '../../shared/hooks/useTheme';
import { usePlatform } from '../../features/platform/PlatformContext';
import PlatformOverlays from '../../features/platform/PlatformOverlays';
import { socketService } from '../../services/socket';
import AIAssistantPanel from '../../features/ai/AIAssistantPanel';
import {
  getDebtorStudents,
  getPaidStudents,
  getHighPerformingStudents,
} from '../../features/finance/financeUtils';
import {
  LayoutDashboard,
  ClipboardCheck,
  Wallet,
  BookOpen,
  Calendar,
  MessageSquare,
  Trophy,
  Bell,
  Eye,
  EyeOff,
  Coins,
  Moon,
  Sun,
  Users,
  AlertTriangle,
  CheckCircle2,
  Award,
  ChevronRight,
  GraduationCap,
  LogOut,
  Home,
  MessageCircle,
  User,
} from 'lucide-react';

const NAV_ITEMS = [
  { id: 'home', label: 'Bosh sahifa', icon: LayoutDashboard, path: '/app/home' },
  { id: 'journal', label: 'Jurnal', icon: ClipboardCheck, path: '/app/journal' },
  { id: 'students', label: "O'quvchilar", icon: Users, path: '/app/students', hasFlyout: true },
  { id: 'finance', label: 'Moliya', icon: Wallet, path: '/app/finance', hasFlyout: true },
  { id: 'lessons', label: 'Kutubxona', icon: BookOpen, path: '/app/lessons' },
  { id: 'timetable', label: 'Dars jadvali', icon: Calendar, path: '/app/timetable' },
  { id: 'messages', label: 'Xabarlar', icon: MessageSquare, path: '/app/messages' },
  { id: 'ranking', label: 'Reyting', icon: Trophy, path: '/app/ranking' },
];

const SCREEN_TITLES_MAP = {
  '/app/home': 'Bosh sahifa',
  '/app/journal': 'Jurnal',
  '/app/students': "O'quvchilar",
  '/app/students/groups': 'Guruhlar',
  '/app/students/list': "O'quvchilar",
  '/app/students/top': "A'lochilar",
  '/app/finance': 'Moliya',
  '/app/finance/paid': "To'laganlar",
  '/app/finance/debtors': 'Qarzdorlar',
  '/app/finance/salary': 'Oylik daromad',
  '/app/finance/groups': 'Guruhlar',
  '/app/finance/top': "A'lochilar",
  '/app/lessons': 'Kutubxona',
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
    students,
    notifications,
    chatMeta,
    enableLessonNotifications,
    privacyMode,
    togglePrivacy,
    showToast,
    openCoinsHistoryModal,
    openNotificationsDrawer,
    openLogoutConfirmModal,
    jumpToFinanceTab,
  } = usePlatform();

  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [openFlyoutId, setOpenFlyoutId] = useState(null);
  const sidebarRef = useRef(null);

  const debtorCount = getDebtorStudents(students).length;
  const paidCount = getPaidStudents(students).length;
  const topCount = getHighPerformingStudents(students, 70).length;
  const unreadNotifsCount = Array.isArray(notifications)
    ? notifications.filter((n) => !n.read).length
    : 0;
  const unreadMessagesCount = Object.values(chatMeta || {}).reduce(
    (sum, meta) => sum + (Number(meta?.unreadCount ?? meta?.unread) || 0),
    0
  );

  // Active lesson: only shown in the top bar when a lesson is actively open/live
  const activeLiveGroup = groups.find((g) => g.isLive) || null;

  const FLYOUT_MENUS = {
    students: [
      {
        key: 'groups',
        label: 'Guruhlar',
        count: `${groups.length} ta`,
        icon: Users,
      },
      {
        key: 'list',
        label: "O'quvchilar",
        count: `${students.length} ta`,
        icon: GraduationCap,
      },
      {
        key: 'top',
        label: "A'lochilar",
        count: `${topCount} ta`,
        icon: Award,
      },
    ],
    finance: [
      {
        key: 'paid',
        label: "To'laganlar",
        count: `${paidCount} ta`,
        icon: CheckCircle2,
      },
      {
        key: 'debtors',
        label: 'Qarzdorlar',
        count: `${debtorCount} ta`,
        icon: AlertTriangle,
      },
      {
        key: 'salary',
        label: 'Oylik daromad',
        count: `${teacher.sharePct || 50}%`,
        icon: Wallet,
      },
    ],
  };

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
      if (
        openFlyoutId &&
        !e.target.closest('.finance-flyout-menu') &&
        !e.target.closest('#nav-item-finance') &&
        !e.target.closest('#nav-item-students')
      ) {
        setOpenFlyoutId(null);
      }
      if (sidebarExpanded && sidebarRef.current && !sidebarRef.current.contains(e.target)) {
        setSidebarExpanded(false);
      }
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, [openFlyoutId, sidebarExpanded]);

  const handleSidebarEmptyClick = (e) => {
    if (
      !e.target.closest(
        '.nav-btn, .finance-flyout-menu, #btnToggleSidebarHamburger, #brandHomeBtn, #sidebarProfileCard, button, a'
      )
    ) {
      e.stopPropagation();
      setSidebarExpanded((prev) => !prev);
    }
  };

  const handleToggleTheme = () => {
    const nextDark = !isDark;
    toggleTheme();
    showToast(nextDark ? 'Tun rejimi yoqildi' : 'Kun rejimi yoqildi');
  };

  const handleTogglePrivacy = () => {
    const next = !privacyMode;
    togglePrivacy();
    showToast(next ? 'Maxfiylik rejimi yoqildi' : "Maxfiylik rejimi o'chirildi");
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
            onClick={() => {
              setOpenFlyoutId(null);
              navigate('/app/home');
            }}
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
              const hasFlyout = Boolean(item.hasFlyout);
              const isFlyoutOpen = openFlyoutId === item.id;
              const active =
                item.id === 'finance'
                  ? location.pathname.startsWith('/app/finance')
                  : item.id === 'students'
                  ? location.pathname.startsWith('/app/students')
                  : location.pathname === item.path;

              const subItems = FLYOUT_MENUS[item.id] || [];
              const isHighlighted = openFlyoutId ? isFlyoutOpen : active;

              return (
                <li key={item.id} style={{ position: 'relative' }}>
                  <button
                    type="button"
                    id={`nav-item-${item.id}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (hasFlyout) {
                        setOpenFlyoutId((prev) => (prev === item.id ? null : item.id));
                      } else {
                        setOpenFlyoutId(null);
                        navigate(item.path);
                      }
                    }}
                    className={`nav-btn ${isHighlighted ? 'active' : ''}`}
                    title={item.label}
                  >
                    <IconComp size={20} strokeWidth={2.2} />
                    <span className="nav-label">{item.label}</span>
                    {hasFlyout && (
                      <ChevronRight
                        size={15}
                        className="nav-label"
                        style={{ marginLeft: 'auto', opacity: 0.75 }}
                      />
                    )}
                  </button>

                  {hasFlyout && isFlyoutOpen && (
                    <div
                      className="finance-flyout-menu"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="finance-flyout-list">
                        {subItems.map((sub) => {
                          const SubIcon = sub.icon;
                          const isSubActive =
                            location.pathname === `/app/finance/${sub.key}` ||
                            location.pathname === `/app/students/${sub.key}`;
                          return (
                            <button
                              key={sub.key}
                              type="button"
                              id={`flyout-item-${sub.key}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenFlyoutId(null);
                                jumpToFinanceTab(sub.key);
                              }}
                              className={`finance-flyout-item ${isSubActive ? 'active' : ''}`}
                            >
                              <div className="finance-flyout-icon">
                                <SubIcon size={16} strokeWidth={2.2} />
                              </div>
                              <span className="finance-flyout-title">{sub.label}</span>
                              <span className="finance-flyout-count">{sub.count}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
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
              setOpenFlyoutId(null);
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
        <header className="top-header">
          <div className="header-left-context">
            <div className="header-section-breadcrumb" id="headerActiveSectionTitle">
              <ActiveIcon size={18} strokeWidth={2.3} />
              <span id="headerActiveSectionText">{activeSectionTitle}</span>
            </div>
            {activeLiveGroup && (
              <div className="live-clock-bar" id="liveClockBar" title="Hozirgi faol dars">
                <span id="liveDayAndTimeText">
                  {activeLiveGroup.name} • 1-xona • {activeLiveGroup.time.split('–')[0].trim()}
                </span>
              </div>
            )}
          </div>

          <div className="header-actions">
            <button
              type="button"
              className="theme-switch-pill"
              id="btnHeaderThemeToggle"
              onClick={handleToggleTheme}
              title="Kun va Tun rejimi"
            >
              {isDark ? <Sun size={16} strokeWidth={2.3} /> : <Moon size={16} strokeWidth={2.3} />}
              <span id="headerThemeLabelText">{isDark ? 'Kun' : 'Tun'}</span>
            </button>

            <button
              type="button"
              className={`icon-action-btn ${privacyMode ? 'privacy-active' : ''}`}
              id="btnHeaderPrivacyToggle"
              onClick={handleTogglePrivacy}
              title="Summani yashirish"
            >
              {privacyMode ? <EyeOff size={18} strokeWidth={2.2} /> : <Eye size={18} strokeWidth={2.2} />}
            </button>

            <button
              type="button"
              className="icon-action-btn coin-action-btn"
              id="btnHeaderCoinsPopover"
              onClick={openCoinsHistoryModal}
              title="Bonus tangalar"
            >
              <Coins size={18} strokeWidth={2.2} />
            </button>

            <button
              type="button"
              className="icon-action-btn"
              id="btnHeaderNotifications"
              onClick={openNotificationsDrawer}
              title="Bildirishnomalar"
              style={{ position: 'relative' }}
            >
              <Bell size={18} strokeWidth={2.2} />
              {unreadNotifsCount > 0 && (
                <span className="header-mini-badge">
                  {unreadNotifsCount > 9 ? '9+' : unreadNotifsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              className="icon-action-btn"
              id="btnHeaderMessages"
              onClick={() => navigate('/app/messages')}
              title="Xabarlar"
              style={{ position: 'relative' }}
            >
              <MessageSquare size={18} strokeWidth={2.2} />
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
                  <span className="header-teacher-role">O'qituvchi</span>
                </div>
              </button>
            )}
          </div>
        </header>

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
            path: '/app/lessons',
            icon: ClipboardCheck,
            isActive: (p) =>
              p.startsWith('/app/lessons') || p === '/app/journal' || p === '/app/timetable',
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

      {/* Modals, Drawers, Fullscreen TV Reader */}
      <PlatformOverlays />

      {/* Floating AI Assistant */}
      {location.pathname !== '/app/messages' && <AIAssistantPanel />}
    </div>
  );
}
