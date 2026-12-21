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
  MoreHorizontal,
  UserCircle2,
  X,
  Clock,
  Inbox,
  Plug,
  Activity,
  BarChart3,
  Bell,
  CheckCheck,
  Trash2,
} from 'lucide-react';
import BlueLogo from '../../shared/components/ui/BlueLogo';
import PlatformOverlays from '../platform/PlatformOverlays';
import { useTheme } from '../../shared/hooks/useTheme';
import {
  useAuth,
  formatRoleLabelUz,
  formatSafeDisplayId,
} from '../auth/AuthContext';
import { usePlatform } from '../platform/PlatformContext';
import receptionApi from '../../services/receptionApi';
import { socketService } from '../../services/socket';
import { stripRoleParentheses } from '../../shared/utils/validation';
import UserAvatar from '../../shared/components/ui/UserAvatar';
import AiAgentCursor from '../../shared/components/ai/AiAgentCursor';
import ReceptionAiPanel from './ReceptionAiPanel';

const NAV_GROUPS = [
  {
    section: 'ASOSIY',
    items: [
      { to: '/reception/dashboard', label: 'Boshqaruv', icon: LayoutDashboard },
      { to: '/reception/schedule', label: 'Bugungi darslar', icon: Clock },
      { to: '/reception/leads', label: 'Lidlar', icon: Inbox, badgeKey: 'leads' },
      { to: '/reception/messages', label: 'Xabarlar', icon: MessageSquare, badgeKey: 'messages' },
      { to: '/reception/calls', label: "Qo'ng'iroqlar", icon: PhoneCall, badgeKey: 'calls' },
      { to: '/reception/trials', label: 'Sinov darslari', icon: CalendarCheck, badgeKey: 'trials' },
    ],
  },
  {
    section: "O'QUV JARAYONI",
    items: [
      { to: '/reception/students', label: "O'quvchilar", icon: Users },
      { to: '/reception/groups', label: 'Guruhlar', icon: Layers, badgeKey: 'groups' },
      { to: '/reception/teachers', label: 'Ustozlar', icon: GraduationCap },
      { to: '/reception/library', label: 'Kutubxona', icon: BookOpen },
    ],
  },
  {
    section: 'MOLIYA VA NAZORAT',
    items: [
      { to: '/reception/reports', label: 'Oylik hisobotlar', icon: BarChart3, directorOnly: true },
      { to: '/reception/finance', label: 'Moliya va Oylik', icon: Wallet },
      { to: '/reception/tickets', label: 'Shikoyat & Support', icon: Headphones },
      { to: '/reception/sms', label: 'SMS & Kirish', icon: MessageSquareText },
      { to: '/reception/channels', label: 'Kanallar', icon: Plug },
    ],
  },
];

const SCREEN_TITLES = {
  '/reception/dashboard': 'Boshqaruv markazi',
  '/reception/reports': 'Oylik hisobotlar va Tushumlar',
  '/reception/schedule': 'Bugungi darslar',
  '/reception/leads': 'Lidlar',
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
  '/reception/channels': 'Kanallar',
  '/reception/cabinet': 'Kabinet',
};

function getInitials(name, fallback = 'B') {
  const parts = String(stripRoleParentheses(name) || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return fallback;
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

function compactName(name) {
  const cleaned = stripRoleParentheses(name);
  const parts = String(cleaned || '')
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
  const [activityModalOpen, setActivityModalOpen] = React.useState(false);
  const [activityItems, setActivityItems] = React.useState([]);
  const [activityLoading, setActivityLoading] = React.useState(false);
  const [activityError, setActivityError] = React.useState('');
  const [activityQuery, setActivityQuery] = React.useState('');
  const [activityFilter, setActivityFilter] = React.useState('all'); // 'all' | 'online' | 'offline' | 'teachers' | 'students'
  const [expandedActivityUserId, setExpandedActivityUserId] = React.useState('');

  const openActivityModal = React.useCallback(async () => {
    setActivityModalOpen(true);
    setActivityLoading(true);
    setActivityError('');
    try {
      const d = await receptionApi.getUserActivity();
      setActivityItems(Array.isArray(d?.items) ? d.items : []);
    } catch (err) {
      setActivityError(err?.message || "Faollik ma'lumotlarini yuklab bo'lmadi");
      setActivityItems([]);
    } finally {
      setActivityLoading(false);
    }
  }, []);

  const filteredActivityItems = React.useMemo(() => {
    const q = activityQuery.trim().toLowerCase();
    return activityItems.filter((u) => {
      const roleLow = String(u.role || '').toLowerCase();
      if (activityFilter === 'online' && !u.is_online) return false;
      if (activityFilter === 'offline' && u.is_online) return false;
      if (activityFilter === 'teachers' && !roleLow.includes('teacher')) return false;
      if (activityFilter === 'students' && roleLow !== 'student') return false;
      if (!q) return true;
      return [u.full_name, u.display_code, u.phone, u.phone_number, u.role]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [activityItems, activityQuery, activityFilter]);

  const activityOnlineCount = React.useMemo(
    () => activityItems.filter((u) => Boolean(u.is_online)).length,
    [activityItems]
  );

  const fmtDuration = (sec) => {
    const s = Math.max(0, Number(sec) || 0);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (h > 0) return `${h} soat ${m} daq`;
    if (m > 0) return `${m} daqiqa`;
    return s > 0 ? `${s} soniya` : '0 daq';
  };
  const fmtTime = (iso) => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    } catch { return String(iso).slice(0, 16); }
  };
  const fmtRoleUz = (r) => {
    const low = String(r || '').toLowerCase();
    if (low === 'director') return 'Direktor';
    if (low === 'admin' || low === 'super_admin' || low === 'owner') return 'Admin';
    if (low === 'reception') return 'Qabulxona';
    if (low === 'main_teacher') return 'Asosiy ustoz';
    if (low === 'support_teacher') return 'Support ustoz';
    if (low === 'student') return "O'quvchi";
    return r || 'Foydalanuvchi';
  };
  const railRef = useRef(null);
  const wsRefreshTimerRef = useRef(null);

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
  const [newLeadsCount, setNewLeadsCount] = useState(0);
  const [pendingGroupRequestsCount, setPendingGroupRequestsCount] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notifUnread, setNotifUnread] = useState(0);
  const [notifLoading, setNotifLoading] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const loadNotifications = useCallback(async () => {
    setNotifLoading(true);
    try {
      const res = await receptionApi.getNotifications();
      const items = Array.isArray(res?.items) ? res.items : [];
      setNotifications(items);
      setNotifUnread(Number(res?.unreadCount ?? items.filter((i) => !i.isRead).length));
    } catch {
      // ignore transient errors
    } finally {
      setNotifLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications, refreshTick]);

  const handleOpenNotif = async (n) => {
    setNotifOpen(false);
    if (!n.isRead) {
      setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)));
      setNotifUnread((c) => Math.max(0, c - 1));
      receptionApi.markNotificationRead(n.id).catch(() => {});
    }
    if (n.actionUrl && n.actionUrl.startsWith('/')) navigate(n.actionUrl);
  };

  const handleReadAllNotifs = async () => {
    setNotifications((prev) => prev.map((x) => ({ ...x, isRead: true })));
    setNotifUnread(0);
    await receptionApi.markAllNotificationsRead().catch(() => {});
  };

  const handleDeleteNotif = async (e, id) => {
    e.stopPropagation();
    const wasUnread = notifications.find((x) => x.id === id && !x.isRead);
    setNotifications((prev) => prev.filter((x) => x.id !== id));
    if (wasUnread) setNotifUnread((c) => Math.max(0, c - 1));
    await receptionApi.deleteNotification(id).catch(() => {});
  };

  const isChatRoute = location.pathname === '/reception/messages';
  const isDirectorRole = ['director', 'owner', 'super_admin'].includes(
    String(user?.dbRole || user?.role || '').toLowerCase()
  );
  const roleLabel = isDirectorRole ? 'Direktor' : formatRoleLabelUz(user?.dbRole, user?.role);
  const workspaceSectionTitle = isDirectorRole ? 'RAHBARIYAT' : 'QABULXONA';
  const cleanUserName = stripRoleParentheses(user?.name) || roleLabel;
  const safeDisplayId = formatSafeDisplayId(user?.id, user?.dbRole, user?.phone);
  const initials = getInitials(cleanUserName, 'B');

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
      const [overviewRes, leadsRes] = await Promise.all([
        receptionApi.getOverview(),
        receptionApi.getLeads({ stage: 'new' }).catch(() => null),
      ]);
      setUnexcusedCount(Number(overviewRes?.kpis?.unexcusedCount || 0));
      setUncontactedTrialsCount(Number(overviewRes?.kpis?.uncontactedTrialsCount || 0));
      setPendingGroupRequestsCount(Number(overviewRes?.kpis?.pendingGroupRequestsCount || 0));
      if (leadsRes?.countsByStage) {
        setNewLeadsCount(Number(leadsRes.countsByStage.new || 0));
      }
    } catch {
      // ignore background poll errors
    }
  }, []);

  useEffect(() => {
    loadBadges();
    const timer = setInterval(loadBadges, 60000);
    return () => clearInterval(timer);
  }, [loadBadges, refreshTick]);

  // Toggle body.in-cabinet-mode so mobile hides top header cleanly inside Reception Cabinet
  useEffect(() => {
    const inCabinet = location.pathname.startsWith('/reception/cabinet');
    document.body.classList.toggle('in-cabinet-mode', inCabinet);
    return () => {
      document.body.classList.remove('in-cabinet-mode');
    };
  }, [location.pathname]);

  // Real-time WebSocket auto-refresh across all Reception screens without reload
  useEffect(() => {
    socketService.connect().catch(() => {});
    const unsub = socketService.onPlatformEvent((evt) => {
      if (!evt?.type) return;
      if (
        evt.type === 'data:changed' ||
        evt.type === 'notification:new' ||
        evt.type === 'lead:new' ||
        evt.type === 'reception:data_changed' ||
        evt.type === 'reception:call_logged' ||
        evt.type === 'library:updated' ||
        evt.type === 'lesson:live_changed' ||
        evt.type === 'lesson:auto_started' ||
        evt.type === 'lesson:auto_ended' ||
        evt.type === 'homework:submitted' ||
        evt.type === 'student.red_list.updated' ||
        evt.type === 'student.shop.order_created' ||
        evt.type === 'support:booked' ||
        evt.type === 'group:live_toggled'
      ) {
        if (evt.type === 'data:changed' && evt.payload?.domain === 'messages') return;
        if (wsRefreshTimerRef.current) clearTimeout(wsRefreshTimerRef.current);
        wsRefreshTimerRef.current = setTimeout(() => {
          triggerRefresh();
        }, 250);
      }
    });
    return () => {
      if (wsRefreshTimerRef.current) clearTimeout(wsRefreshTimerRef.current);
      unsub?.();
    };
  }, [triggerRefresh]);

  // Keyboard shortcuts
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
      { to: '/reception/students?new=1', label: "Yangi o'quvchi / sinov darsi", section: 'TEZKOR', icon: Plus },
      { to: '/reception/finance?pay=1', label: "To'lov qabul qilish", section: 'TEZKOR', icon: Wallet },
      { to: '/reception/cabinet', label: 'Shaxsiy kabinet', section: 'TEZKOR', icon: UserCircle2 },
    ];
    const pool = [...allNavItems, ...quickActions];
    if (!q) return pool;
    return pool.filter((item) => item.label.toLowerCase().includes(q) || item.section.toLowerCase().includes(q));
  }, [allNavItems, cmdQuery]);

  const getBadgeCount = (badgeKey) => {
    if (badgeKey === 'messages') return unreadMessagesCount;
    if (badgeKey === 'calls') return unexcusedCount;
    if (badgeKey === 'trials') return uncontactedTrialsCount;
    if (badgeKey === 'leads') return newLeadsCount;
    if (badgeKey === 'groups') return pendingGroupRequestsCount;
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
            title="Blue"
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
                {/* Blue AI Button — 1:1 with AppLayout.jsx */}
                <div className="bis-rail-agent-slot">
                  <div className="bis-rail-item-wrap" style={{ width: railExpanded ? '100%' : 'auto' }}>
                    <button
                      type="button"
                      className={`bis-rail-agent-btn ${aiOpen ? 'is-open' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setAiOpen((prev) => !prev);
                      }}
                      aria-label={aiOpen ? 'Blue AI faol' : 'Blue AI ochish'}
                      aria-pressed={Boolean(aiOpen)}
                      title="Blue AI"
                      data-testid="reception-ai-trigger"
                    >
                      {railExpanded ? (
                        <>
                          <span className="bis-rail-agent-icon-circle" aria-hidden="true">
                            <Sparkles size={14} strokeWidth={2} />
                          </span>
                          <span className="bis-rail-agent-label">Blue AI</span>
                          <span className="bis-rail-agent-chevron" aria-hidden="true">
                            <ChevronRight size={14} strokeWidth={2} />
                          </span>
                        </>
                      ) : (
                        <Sparkles size={17} strokeWidth={2} />
                      )}
                    </button>
                    {!railExpanded && (
                      <span className="bis-rail-tooltip">
                        <span>Blue AI</span>
                      </span>
                    )}
                  </div>
                </div>

                {NAV_GROUPS.map((group, gIdx) => (
                  <React.Fragment key={group.section}>
                    {railExpanded ? (
                      <>
                        {gIdx > 0 && <div className="bis-rail-divider" />}
                        <div className="bis-rail-section-label">
                          {gIdx === 0 ? workspaceSectionTitle : group.section}
                        </div>
                      </>
                    ) : (
                      <div className="bis-rail-divider" />
                    )}
                    {group.items
                      .filter((item) => !item.directorOnly || isDirectorRole)
                      .map((item) => {
                      const Icon = item.icon;
                      const active = location.pathname === item.to;
                      const badge = getBadgeCount(item.badgeKey);
                      return (
                        <div className="bis-rail-item-wrap" key={item.to}>
                          <button
                            type="button"
                            onClick={() => navigate(item.to)}
                            className={`bis-rail-item ${active ? 'is-active' : ''}`}
                            aria-label={item.label}
                            title={railExpanded ? undefined : item.label}
                            data-testid={`reception-nav-${item.to.split('/').pop()}`}
                          >
                            <span className="bis-rail-icon relative">
                              <Icon size={16} strokeWidth={1.65} />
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
                            {railExpanded && <span className="bis-rail-item-label">{item.label}</span>}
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
                          {!railExpanded && (
                            <span className="bis-rail-tooltip">
                              <span className="mob-nav-label">{item.label}</span>
                              {badge > 0 && <span className="bis-rail-tooltip-count">{badge}</span>}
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

        {/* Footer — Profile -> Cabinet + Theme + Logout */}
        <div className="bis-rail-footer">
          <div className="bis-rail-footer-inner">
            {railExpanded ? (
              <>
                <button
                  type="button"
                  className="bis-rail-profile-trigger"
                  onClick={() => navigate('/reception/cabinet')}
                  title={`${cleanUserName} • Kabinet`}
                  data-testid="reception-sidebar-cabinet"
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
                    navigate('/reception/cabinet');
                  }}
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

      {/* Main Workspace */}
      <div className="workspace-wrap">
        {/* Top Header — clean, uncluttered, 1:1 tokens */}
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
              aria-label="Qidirish"
            >
              <Search size={13} strokeWidth={1.7} />
              <span>Qidirish...</span>
            </button>
          </div>

          <div className="header-actions shrink-0">
            <button
              type="button"
              onClick={() => navigate('/reception/students?new=1')}
              className="inline-flex items-center justify-center gap-1.5 h-8 w-8 sm:w-auto sm:px-3 rounded-lg text-xs font-semibold text-white transition-colors shrink-0"
              style={{ background: 'var(--accent-primary)' }}
              title="Yangi o'quvchi"
              aria-label="Yangi o'quvchi"
              data-testid="reception-new-student-btn"
            >
              <Plus size={14} strokeWidth={2} />
              <span className="hidden sm:inline">Yangi o&apos;quvchi</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((p) => {
                    const next = !p;
                    if (next) loadNotifications();
                    return next;
                  });
                }}
                className="header-icon-btn relative"
                title="Bildirishnomalar"
                aria-label="Bildirishnomalar"
                data-testid="reception-notifications-btn"
              >
                <Bell size={16} strokeWidth={1.65} />
                {notifUnread > 0 && (
                  <span
                    className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full text-[10px] font-bold text-white flex items-center justify-center tabular-nums"
                    style={{ background: 'var(--accent-primary)' }}
                  >
                    {notifUnread > 99 ? '99+' : notifUnread}
                  </span>
                )}
              </button>

              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-[290]" onClick={() => setNotifOpen(false)} />
                  <div
                    className="absolute right-0 mt-2 w-[330px] sm:w-[370px] max-w-[92vw] rounded-2xl overflow-hidden z-[300] flex flex-col max-h-[460px]"
                    style={{
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-primary)',
                    }}
                  >
                    <div
                      className="px-4 py-3 flex items-center justify-between gap-2 shrink-0"
                      style={{ borderBottom: '1px solid var(--border-primary)' }}
                    >
                      <div className="text-sm font-semibold">
                        Bildirishnomalar {notifUnread > 0 ? `(${notifUnread})` : ''}
                      </div>
                      {notifUnread > 0 && (
                        <button
                          type="button"
                          onClick={handleReadAllNotifs}
                          className="text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          style={{ color: 'var(--accent-primary)' }}
                        >
                          <CheckCheck size={13} />
                          <span>Barchasini o&apos;qilgan</span>
                        </button>
                      )}
                    </div>
                    <div className="flex-1 overflow-y-auto divide-y" style={{ borderColor: 'var(--border-primary)' }}>
                      {notifLoading && notifications.length === 0 ? (
                        <div className="p-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>Yuklanmoqda...</div>
                      ) : notifications.length === 0 ? (
                        <div className="p-8 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                          Hozircha bildirishnomalar yo&apos;q.
                        </div>
                      ) : (
                        notifications.map((n) => (
                          <div
                            key={n.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => handleOpenNotif(n)}
                            onKeyDown={(e) => { if (e.key === 'Enter') handleOpenNotif(n); }}
                            className="px-4 py-3 flex items-start gap-2.5 cursor-pointer transition-colors"
                            style={{
                              background: n.isRead ? 'transparent' : 'var(--bg-secondary)',
                            }}
                          >
                            <span
                              className="w-2 h-2 rounded-full mt-1.5 shrink-0"
                              style={{ background: n.isRead ? 'transparent' : 'var(--accent-primary)' }}
                            />
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="text-xs font-semibold leading-snug">{n.title}</div>
                              {n.body && (
                                <div className="text-[11.5px] leading-snug line-clamp-2" style={{ color: 'var(--text-secondary)' }}>
                                  {n.body}
                                </div>
                              )}
                              <div className="text-[10.5px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                                {n.createdAt ? fmtTime(n.createdAt) : ''}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => handleDeleteNotif(e, n.id)}
                              className="w-6 h-6 rounded flex items-center justify-center shrink-0 cursor-pointer"
                              style={{ color: 'var(--text-secondary)' }}
                              aria-label="O'chirish"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={openActivityModal}
              className="header-icon-btn relative"
              title="Foydalanuvchilar faolligi"
              aria-label="Foydalanuvchilar faolligi"
              data-testid="reception-user-activity-btn"
            >
              <Activity size={16} strokeWidth={1.65} />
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

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-bottom-nav" aria-label="Mobil navigatsiya">
        {[
          { to: '/reception/dashboard', label: 'Boshqaruv', icon: LayoutDashboard },
          { to: '/reception/leads', label: 'Lidlar', icon: Inbox, badge: newLeadsCount },
          { to: '/reception/schedule', label: 'Darslar', icon: Clock },
          { to: '/reception/messages', label: 'Chat', icon: MessageSquare, badge: unreadMessagesCount },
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
              <span className="mob-nav-label">{item.label}</span>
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
          <span className="mob-nav-label">Menyu</span>
        </button>
      </nav>

      {/* Mobile Full Menu Sheet */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-[340] bg-black/55 flex items-end md:hidden"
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
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  navigate('/reception/cabinet');
                }}
                className="text-left"
              >
                <div className="text-sm font-semibold">{cleanUserName}</div>
                <div className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  {roleLabel} • {safeDisplayId}
                </div>
              </button>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center"
                aria-label="Yopish"
              >
                <X size={17} />
              </button>
            </div>

            {NAV_GROUPS.map((group, gIdx) => (
              <div key={group.section} className="space-y-1.5">
                <div
                  className="text-[11px] font-semibold uppercase tracking-wider px-1"
                  style={{ color: 'var(--text-tertiary)' }}
                >
                  {gIdx === 0 ? workspaceSectionTitle : group.section}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {group.items
                    .filter((item) => !item.directorOnly || isDirectorRole)
                    .map((item) => {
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
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  navigate('/reception/cabinet');
                }}
                className="flex-1 h-10 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                  color: 'var(--text-primary)',
                }}
              >
                <UserCircle2 size={14} />
                <span>Kabinet</span>
              </button>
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

      {/* Command Palette */}
      {cmdOpen && (
        <div
          className="fixed inset-0 z-[340] bg-black/55 flex items-start justify-center pt-20 p-4"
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
                      <span className="mob-nav-label">{item.label}</span>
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

      {/* Blue Reception AI — Left-Docked Rounded Workspace 1:1 with Teacher Panel */}
      <ReceptionAiPanel
        open={aiOpen}
        sidebarExpanded={railExpanded}
        onClose={() => setAiOpen(false)}
        onDataChanged={triggerRefresh}
        onActionCompleted={triggerRefresh}
      />

      {activityModalOpen && (
        <div
          className="fixed inset-0 z-[1600] bg-black/60 flex items-center justify-center p-3 sm:p-5"
          onClick={(e) => { if (e.target === e.currentTarget) setActivityModalOpen(false); }}
        >
          <div className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-2xl w-full max-w-5xl max-h-[86vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--border-primary)] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-[15px] font-bold text-[var(--text-primary)]">
                  Foydalanuvchilar faolligi
                </h3>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Hozir onlayn: <strong className="text-[var(--text-primary)] tabular-nums">{activityOnlineCount}</strong> / {activityItems.length} nafar • Kirish–chiqish vaqti va umumiy ishlash davomiyligi
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={openActivityModal}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer hover:border-[var(--accent-primary)] transition"
                >
                  Yangilash
                </button>
                <button
                  type="button"
                  onClick={() => setActivityModalOpen(false)}
                  aria-label="Yopish"
                  className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-xs font-bold bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] cursor-pointer"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            <div className="px-5 py-3 border-b border-[var(--border-primary)] flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="relative flex-1 max-w-sm">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={activityQuery}
                  onChange={(e) => setActivityQuery(e.target.value)}
                  placeholder="Ism, telefon yoki ID bo'yicha qidirish..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg text-xs bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-primary)]"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'all', label: 'Barchasi' },
                  { id: 'online', label: 'Onlayn' },
                  { id: 'offline', label: 'Oflayn' },
                  { id: 'teachers', label: 'Ustozlar' },
                  { id: 'students', label: "O'quvchilar" },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setActivityFilter(f.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11.5px] font-semibold transition cursor-pointer ${activityFilter === f.id
                      ? 'bg-[var(--accent-primary)] text-white'
                      : 'bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4 overflow-y-auto flex-1">
              {activityLoading ? (
                <div className="py-12 text-center text-xs text-[var(--text-secondary)]">Yuklanmoqda...</div>
              ) : activityError ? (
                <div className="py-10 text-center text-xs font-medium text-rose-500">{activityError}</div>
              ) : filteredActivityItems.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--text-secondary)]">Mos foydalanuvchi topilmadi</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border-primary)] text-[var(--text-secondary)]">
                        <th className="py-2 pr-3 font-semibold">Foydalanuvchi</th>
                        <th className="py-2 pr-3 font-semibold">Holati / Oxirgi kirish</th>
                        <th className="py-2 pr-3 font-semibold">Bugun</th>
                        <th className="py-2 pr-3 font-semibold">Jami</th>
                        <th className="py-2 font-semibold">Kirish–chiqish tarixi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredActivityItems.map((u) => {
                        const sessions = Array.isArray(u.recent_sessions) ? u.recent_sessions : [];
                        const lastS = sessions[0] || null;
                        const isExpanded = expandedActivityUserId === u.user_id;
                        return (
                          <React.Fragment key={u.user_id}>
                            <tr
                              className="border-b border-[var(--border-primary)]/60 hover:bg-[var(--bg-secondary)]/50 transition cursor-pointer"
                              onClick={() =>
                                setExpandedActivityUserId(isExpanded ? '' : u.user_id)
                              }
                            >
                              <td className="py-2.5 pr-3">
                                <div className="font-semibold text-[var(--text-primary)]">{u.full_name}</div>
                                <div className="text-[11px] text-[var(--text-secondary)]">
                                  {fmtRoleUz(u.role)} · {u.display_code || u.phone || u.phone_number || ''}
                                </div>
                              </td>
                              <td className="py-2.5 pr-3">
                                {u.is_online ? (
                                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold">
                                    ● Onlayn
                                  </span>
                                ) : (
                                  <span className="text-[var(--text-secondary)] tabular-nums">{fmtTime(u.last_seen_at)}</span>
                                )}
                              </td>
                              <td className="py-2.5 pr-3 font-semibold text-[var(--text-primary)] tabular-nums">
                                {fmtDuration(u.today_seconds)}
                              </td>
                              <td className="py-2.5 pr-3 font-semibold text-[var(--text-secondary)] tabular-nums">
                                {fmtDuration(u.total_seconds)}
                              </td>
                              <td className="py-2.5 text-[11px] text-[var(--text-secondary)] tabular-nums">
                                {lastS
                                  ? `${fmtTime(lastS.connected_at)} → ${lastS.disconnected_at ? fmtTime(lastS.disconnected_at) : 'Hozir faol'} (${fmtDuration(lastS.duration_seconds)})`
                                  : 'Hali yozilmagan'}
                                {sessions.length > 1 && (
                                  <span className="ml-2 text-[var(--accent-primary)] font-semibold">
                                    {isExpanded ? 'Yopish' : `+${sessions.length - 1} ta`}
                                  </span>
                                )}
                              </td>
                            </tr>
                            {isExpanded && sessions.length > 0 && (
                              <tr className="bg-[var(--bg-secondary)]/45 border-b border-[var(--border-primary)]/60">
                                <td colSpan={5} className="px-4 py-2.5">
                                  <div className="space-y-1">
                                    {sessions.map((s, sIdx) => (
                                      <div
                                        key={`${u.user_id}-sess-${sIdx}`}
                                        className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--text-secondary)] tabular-nums"
                                      >
                                        <span>
                                          {fmtTime(s.connected_at)} → {s.disconnected_at ? fmtTime(s.disconnected_at) : 'Hozir faol'}
                                        </span>
                                        <span className="font-semibold text-[var(--text-primary)]">
                                          {fmtDuration(s.duration_seconds)}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <PlatformOverlays />
      <AiAgentCursor />
    </div>
  );
}
