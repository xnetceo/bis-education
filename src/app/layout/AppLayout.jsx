import React, { useState, useEffect, useRef } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../features/auth/AuthContext';
import { useTheme } from '../../shared/hooks/useTheme';
import { usePlatform } from '../../features/platform/PlatformContext';
import PlatformOverlays from '../../features/platform/PlatformOverlays';
import { socketService } from '../../services/socket';
import AIAssistantPanel from '../../features/ai/AIAssistantPanel';
import {
  LayoutDashboard,
  ClipboardCheck,
  Users,
  BookOpen,
  Calendar,
  MessageSquare,
  Trophy,
  Settings,
  LogOut,
  Bell,
  Eye,
  EyeOff,
  Coins,
  FileText,
  Moon,
  Sun,
} from 'lucide-react';

const NAV_ITEMS = [
  { id: 'home', label: 'Bosh sahifa', icon: LayoutDashboard, path: '/app/home' },
  { id: 'journal', label: 'Jurnal va Davomat', icon: ClipboardCheck, path: '/app/journal', badge: '14:00 Dars', badgeLive: true },
  { id: 'finance', label: "O'quvchilar va Moliya", icon: Users, path: '/app/finance', badge: '98' },
  { id: 'lessons', label: 'Darsliklar va Doska', icon: BookOpen, path: '/app/lessons', badge: 'TV' },
  { id: 'timetable', label: "Dars Jadvali va Ko'mak", icon: Calendar, path: '/app/timetable', badge: '3/5' },
  { id: 'messages', label: 'BIS Messenger', icon: MessageSquare, path: '/app/messages', badge: '4' },
  { id: 'ranking', label: 'Ustozlar Reytingi', icon: Trophy, path: '/app/ranking' },
];

const SCREEN_TITLES_MAP = {
  '/app/home': 'Bosh sahifa',
  '/app/journal': 'Jurnal va Davomat',
  '/app/finance': "O'quvchilar va Moliya",
  '/app/lessons': 'Darsliklar va Raqamli Kutubxona',
  '/app/timetable': "Dars Jadvali va Ko'mak",
  '/app/messages': 'BIS Messenger',
  '/app/ranking': 'Ustozlar Reytingi va Analitika',
  '/app/cabinet': 'Shaxsiy Kabinet va Moliya',
};

export default function AppLayout() {
  const { logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const {
    teacher,
    privacyMode,
    togglePrivacy,
    notifications,
    showToast,
    openCoinsHistoryModal,
    openScoreXrayModal,
    openNotificationsDrawer,
    openSettingsModal,
  } = usePlatform();

  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const sidebarRef = useRef(null);

  useEffect(() => {
    socketService.connect().catch(() => {});
    return () => socketService.disconnect();
  }, []);

  // Sync body.in-chat-mode class 1:1 with legacy app.js
  useEffect(() => {
    const isChat = location.pathname === '/app/messages';
    document.body.classList.toggle('in-chat-mode', isChat);
    return () => {
      document.body.classList.remove('in-chat-mode');
    };
  }, [location.pathname]);

  // Outside click closes expanded sidebar
  useEffect(() => {
    const onDocClick = (e) => {
      if (sidebarExpanded && sidebarRef.current && !sidebarRef.current.contains(e.target)) {
        setSidebarExpanded(false);
      }
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, [sidebarExpanded]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const handleSidebarEmptyClick = (e) => {
    if (!e.target.closest('.nav-btn, #btnToggleSidebarHamburger, #brandHomeBtn, #sidebarProfileCard, button, a')) {
      e.stopPropagation();
      setSidebarExpanded((prev) => !prev);
    }
  };

  const handleToggleTheme = () => {
    const nextDark = !isDark;
    toggleTheme();
    showToast(nextDark ? "Tun rejimi yoqildi (Chat o'z mavzusida qoldi)" : 'Kun rejimi yoqildi');
  };

  const handleTogglePrivacy = () => {
    const next = !privacyMode;
    togglePrivacy();
    showToast(
      next
        ? 'Maxfiylik rejimi yoqildi: Moliya raqamlari yashirildi (••• ••• so\'m)'
        : "Maxfiylik rejimi o'chirildi: Moliya raqamlari ko'rsatilmoqda"
    );
  };

  const activeNav = NAV_ITEMS.find((item) => location.pathname === item.path);
  const ActiveIcon = activeNav?.icon || LayoutDashboard;
  const activeSectionTitle = SCREEN_TITLES_MAP[location.pathname] || 'Bosh sahifa';
  const unreadNotifsCount = notifications.filter((n) => !n.read).length;

  return (
    <div className="app-shell">
      {/* ==================== CHAP YON MENYU (LEGACY 1:1) ==================== */}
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
            title="Bosh sahifaga o'tish"
          >
            <div className="bis-emblem-box">BIS</div>
            <div className="bis-brand-text">
              <span className="bis-brand-name">BIS Staff</span>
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
            title="Yon panelni kengaytirish / yig'ish"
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

        <nav className="sidebar-nav" title="Yon panelni ochish / yopish uchun bo'sh joyni bosing">
          <ul className="nav-list" id="mainNavList">
            {NAV_ITEMS.map((item) => {
              const IconComp = item.icon;
              const active = location.pathname === item.path;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => navigate(item.path)}
                    className={`nav-btn ${active ? 'active' : ''}`}
                    title={item.label}
                  >
                    <IconComp size={20} strokeWidth={2} />
                    <span className="nav-label">{item.label}</span>
                    {item.badge && (
                      <span className={`nav-pill-badge ${item.badgeLive ? 'badge-live' : ''}`}>
                        {item.badge}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            className="nav-btn btn-with-spin-icon"
            id="btnSidebarSettings"
            onClick={openSettingsModal}
            title="Tizim sozlamalari"
            style={{
              background: 'rgba(99,102,241,0.14)',
              border: '1px solid rgba(129,140,248,0.25)',
            }}
          >
            <Settings className="spin-gear-svg" size={20} strokeWidth={2} />
            <span className="nav-label">Tizim sozlamalari</span>
          </button>

          <div
            className="sidebar-user-card"
            id="sidebarProfileCard"
            onClick={() => navigate('/app/cabinet')}
            title="Ustoz shaxsiy kabineti va moliya hisobi"
          >
            <img
              src={teacher.avatar}
              alt={teacher.name}
              className="js-teacher-avatar"
              width="40"
              height="40"
            />
            <div className="sidebar-user-info">
              <div className="sidebar-user-name js-teacher-name">{teacher.name}</div>
              <div className="sidebar-user-role">Asosiy ustoz • IELTS 8.5</div>
            </div>
          </div>
        </div>
      </aside>

      {/* ==================== ASOSIY ISH MAYDONI ==================== */}
      <div className="workspace-wrap">
        <header className="top-header">
          <div className="header-left-context">
            <div className="header-section-breadcrumb" id="headerActiveSectionTitle">
              <ActiveIcon size={18} strokeWidth={2} />
              <span id="headerActiveSectionText">{activeSectionTitle}</span>
            </div>
            <div className="live-clock-bar" id="liveClockBar" title="Joriy faol guruh va xona">
              <span className="clock-dot" />
              <span id="liveDayAndTimeText">Hozirgi dars: ENG-512 • 3-xona</span>
            </div>
          </div>

          <div className="header-actions">
            <button
              type="button"
              className="theme-switch-pill"
              id="btnHeaderThemeToggle"
              onClick={handleToggleTheme}
              title="Kun va Tun rejimini almashtirish (Chatga ta'sir qilmaydi)"
            >
              {isDark ? <Sun size={17} strokeWidth={2} /> : <Moon size={17} strokeWidth={2} />}
              <span id="headerThemeLabelText">{isDark ? 'Kun rejimi' : 'Tun rejimi'}</span>
            </button>

            <button
              type="button"
              className={`icon-action-btn ${privacyMode ? 'privacy-active' : ''}`}
              id="btnHeaderPrivacyToggle"
              onClick={handleTogglePrivacy}
              title="Moliya raqamlarini yashirish (Maxfiylik rejimi)"
            >
              {privacyMode ? <EyeOff size={19} strokeWidth={2} /> : <Eye size={19} strokeWidth={2} />}
            </button>

            <button
              type="button"
              className="icon-action-btn coin-action-btn"
              id="btnHeaderCoinsPopover"
              onClick={openCoinsHistoryModal}
              title="O'quvchilarga berilgan bonus tangalar (BIS Coins)"
            >
              <Coins size={19} strokeWidth={2} />
            </button>

            <button
              type="button"
              className="icon-action-btn"
              id="btnHeaderAppealsPopover"
              onClick={() => openScoreXrayModal('S-10024', 54)}
              title="O'quvchilar apellyatsiyasi va murojaatlari"
            >
              <FileText size={19} strokeWidth={2} />
              <span className="action-counter-badge badge-amber">2</span>
            </button>

            <button
              type="button"
              className="icon-action-btn"
              id="btnHeaderNotifications"
              onClick={openNotificationsDrawer}
              title="Bildirishnomalar"
            >
              <Bell size={19} strokeWidth={2} />
              {unreadNotifsCount > 0 && (
                <span className="action-counter-badge" id="notifCounterBadge">
                  {unreadNotifsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              className="icon-action-btn"
              id="btnHeaderMessages"
              onClick={() => navigate('/app/messages')}
              title="Muloqot va Chat (Guruhlar • O'quvchilar • Admin)"
            >
              <MessageSquare size={19} strokeWidth={2} />
              <span className="action-counter-badge badge-indigo">4</span>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="icon-action-btn"
              title="Chiqish"
              style={{ color: '#E11D48' }}
            >
              <LogOut size={18} strokeWidth={2} />
            </button>
          </div>
        </header>

        <main className="main-stage">
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav className="mobile-bottom-nav">
        {[
          { label: 'Bosh sahifa', path: '/app/home' },
          { label: 'Jurnal', path: '/app/journal' },
          { label: 'Moliya', path: '/app/finance' },
          { label: 'Chat', path: '/app/messages' },
          { label: 'Reyting', path: '/app/ranking' },
        ].map((item) => (
          <button
            key={item.path}
            type="button"
            onClick={() => navigate(item.path)}
            className={`mob-nav-btn ${location.pathname === item.path ? 'active' : ''}`}
          >
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <PlatformOverlays />

      {/* AI Assistant Panel */}
      <AIAssistantPanel />
    </div>
  );
}
