import React from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Home,
  Route as RouteIcon,
  PenTool,
  Mic,
  BookOpen,
  BookCheck,
  CalendarDays,
  BarChart3,
  Trophy,
  ShoppingBag,
  Users,
  Headphones,
  MessageCircle,
  LogOut,
  Swords,
  Settings,
  Award,
  Compass,
} from 'lucide-react';
import BlueLogo from '../../shared/components/ui/BlueLogo';
import { useAuth } from '../auth/AuthContext';
import { useTheme } from '../../shared/hooks/useTheme';
import { resolveApiUrl } from '../../shared/utils/apiBase';
import { socketService } from '../../services/socket';
import { FloatingDock } from './components/StudentPrimitives';
import '../../styles/student-app.css';

const DESKTOP_SECTIONS = [
  {
    title: "O'quv jarayoni",
    items: [
      { to: '/student/home', label: 'Asosiy', icon: Home },
      { to: '/student/path', label: 'Darslar', icon: RouteIcon },
      { to: '/student/battle', label: 'Jang', icon: Swords },
      { to: '/student/whiteboard', label: 'Doska AI', icon: PenTool },
      { to: '/student/speaking', label: 'Speaking', icon: Mic },
    ],
  },
  {
    title: 'Resurslar va jadval',
    items: [
      { to: '/student/library', label: 'Kutubxona', icon: BookOpen },
      { to: '/student/schedule', label: 'Kalendar', icon: CalendarDays },
      { to: '/student/homework', label: 'Vazifalar', icon: BookCheck },
      { to: '/student/progress', label: 'Natijalar', icon: BarChart3 },
    ],
  },
  {
    title: 'Motivatsiya va hisob',
    items: [
      { to: '/student/ranking', label: 'Reyting', icon: Trophy },
      { to: '/student/certificates', label: 'Sertifikatlar', icon: Award },
      { to: '/student/shop', label: "Do'kon", icon: ShoppingBag },
      { to: '/student/support', label: 'Support', icon: Headphones },
      { to: '/student/chat', label: 'Chat', icon: MessageCircle },
      { to: '/student/referrals', label: 'Referal', icon: Users },
      { to: '/student/profile', label: 'Sozlamalar', icon: Settings },
    ],
  },
];

function getInitials(name) {
  const parts = String(name || "O'quvchi")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'O';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function resolvePageTitle(pathname) {
  if (pathname.startsWith('/student/whiteboard') || pathname.startsWith('/student/ai-tutor')) {
    return 'Doska AI';
  }
  if (pathname.startsWith('/student/speaking') || pathname.startsWith('/student/speaker')) {
    return 'Speaking Studio';
  }
  if (pathname.startsWith('/student/battle')) return 'Jang';
  if (pathname.startsWith('/student/path')) return 'Darslar';
  if (pathname.startsWith('/student/library') || pathname.startsWith('/student/reading')) return 'Kutubxona';
  if (pathname.startsWith('/student/schedule')) return 'Kalendar';
  if (pathname.startsWith('/student/ranking')) return 'Reyting';
  if (pathname.startsWith('/student/certificates')) return 'Sertifikatlar';
  if (pathname.startsWith('/student/shop')) return "Do'kon";
  if (pathname.startsWith('/student/profile')) return 'Profil va sozlamalar';
  return 'Bosh sahifa';
}

export default function StudentLayout() {
  const { user, logout } = useAuth();
  const { isDark } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

  const [refreshTick, setRefreshTick] = React.useState(0);
  // Fail-safe client-poaching protection: hide /explore until backend confirms student is NOT bound to any center
  const [workspaceState, setWorkspaceState] = React.useState({
    loaded: false,
    isBoundToCenter: true,
    showExplore: false,
    activeCenterName: '',
  });

  React.useEffect(() => {
    let active = true;
    const token =
      typeof window !== 'undefined' ? localStorage.getItem('bis_access_token') || '' : '';
    if (!token) return undefined;

    fetch(resolveApiUrl('/api/student/workspace'), {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!active || !res.ok || !data || data.ok === false) return;
        const bound = Boolean(data.isBoundToCenter);
        setWorkspaceState({
          loaded: true,
          isBoundToCenter: bound,
          // Strictly hide /explore whenever bound to any active center group
          showExplore: !bound && data.showExplore === true,
          activeCenterName: String(data.activeCenter?.name || ''),
        });
      })
      .catch(() => {
        // Fail-safe: keep showExplore = false on network/API error
      });

    return () => {
      active = false;
    };
  }, [refreshTick]);

  React.useEffect(() => {
    socketService.connect().catch(() => {});
    let timer = null;
    const unsub = socketService.onPlatformEvent((evt) => {
      if (!evt?.type) return;
      if (
        evt.type === 'data:changed' ||
        evt.type === 'homework:submitted' ||
        evt.type === 'student.red_list.updated' ||
        evt.type === 'student.shop.order_created' ||
        evt.type === 'support:booked' ||
        evt.type === 'library:updated' ||
        evt.type === 'lesson:live_changed' ||
        evt.type === 'lesson:auto_started' ||
        evt.type === 'lesson:auto_ended'
      ) {
        if (evt.type === 'data:changed' && evt.payload?.domain === 'messages') return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          setRefreshTick((t) => t + 1);
          try {
            window.dispatchEvent(new CustomEvent('bis:data-changed', { detail: evt.payload || { domain: 'all' } }));
          } catch {
            // ignore
          }
        }, 300);
      }
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsub?.();
    };
  }, []);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const isWideWorkspace =
    location.pathname.startsWith('/student/whiteboard') ||
    location.pathname.startsWith('/student/ai-tutor') ||
    location.pathname.startsWith('/student/speaking') ||
    location.pathname.startsWith('/student/speaker');

  const isProfileActive = location.pathname.startsWith('/student/profile');
  const initials = getInitials(user?.name);
  const pageTitle = resolvePageTitle(location.pathname);

  const surfaceBg = isDark
    ? 'bg-[#111827] border-white/[0.08]'
    : 'bg-white border-slate-200/90';
  const borderCol = isDark ? 'border-white/[0.08]' : 'border-slate-200/90';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  return (
    <div
      className={`student-universe min-h-screen flex ${isDark ? 'student-universe--dark' : ''}`}
      data-testid="student-layout"
    >
      {/* Desktop Clean Tactile Sidebar — ZERO Light/Dark toggle here */}
      <aside
        className={`hidden lg:flex flex-col w-[248px] shrink-0 border-r sticky top-0 h-screen ${surfaceBg}`}
      >
        <div className={`h-16 px-5 border-b flex items-center justify-between gap-2 ${borderCol}`}>
          <Link to="/student/home" className="inline-flex items-center gap-2.5 min-w-0">
            <BlueLogo size={28} textSize={19} tone={isDark ? 'light' : 'dark'} />
            <span
              className={`text-[11px] font-semibold tracking-wider uppercase ${
                isDark ? 'text-slate-400' : 'text-slate-500'
              }`}
            >
              Student
            </span>
          </Link>
        </div>

        <nav
          className="flex-1 overflow-y-auto px-3 py-5 space-y-6"
          aria-label="O'quvchi navigatsiya"
        >
          {DESKTOP_SECTIONS.map((section) => (
            <div key={section.title} className="space-y-1">
              <div
                className={`px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] ${
                  isDark ? 'text-slate-500' : 'text-slate-500'
                }`}
              >
                {section.title}
              </div>
              {section.items.map((item) => {
                const Icon = item.icon;
                const isDoskaItem = item.to === '/student/whiteboard';
                const isSpeakingItem = item.to === '/student/speaking';
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) => {
                      const active =
                        isActive ||
                        (isDoskaItem && location.pathname.startsWith('/student/ai-tutor')) ||
                        (isSpeakingItem && location.pathname.startsWith('/student/speaker'));
                      return `flex items-center gap-3 px-3 h-10 rounded-xl text-[13.5px] font-medium transition-colors ${
                        active
                          ? isDark
                            ? 'bg-[#2563EB]/20 text-blue-300 font-semibold'
                            : 'bg-[#2563EB]/10 text-[#1D4ED8] font-semibold'
                          : isDark
                            ? 'text-slate-300 hover:bg-white/[0.04] hover:text-white'
                            : 'text-slate-700 hover:bg-slate-100/80 hover:text-slate-900'
                      }`;
                    }}
                  >
                    <Icon size={17} strokeWidth={1.65} className="shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </NavLink>
                );
              })}
            </div>
          ))}

          {workspaceState.loaded && !workspaceState.isBoundToCenter && workspaceState.showExplore && (
            <div className="space-y-1 pt-2 border-t" style={{ borderColor: isDark ? 'rgba(255,255,255,0.08)' : '#e2e8f0' }}>
              <NavLink
                to="/explore"
                data-testid="student-explore-link"
                className={`flex items-center gap-3 px-3 h-10 rounded-xl text-[13.5px] font-medium transition-colors ${
                  isDark
                    ? 'text-slate-300 hover:bg-white/[0.04] hover:text-white'
                    : 'text-slate-700 hover:bg-slate-100/80 hover:text-slate-900'
                }`}
              >
                <Compass size={17} strokeWidth={1.65} className="shrink-0" />
                <span className="truncate">Markazlarni ko&apos;rish</span>
              </NavLink>
            </div>
          )}
        </nav>

        {/* Sidebar Footer: Profile link + Logout ONLY (NO theme toggle) */}
        <div className={`p-3 border-t flex items-center justify-between gap-2 ${borderCol}`}>
          <Link
            to="/student/profile"
            className={`flex-1 min-w-0 flex items-center gap-2.5 px-2 py-1.5 rounded-xl transition-colors ${
              isDark ? 'hover:bg-white/[0.04]' : 'hover:bg-slate-100/80'
            }`}
          >
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-bold shrink-0 ${
                isDark
                  ? 'bg-[#2563EB]/20 text-blue-300 border border-[#2563EB]/30'
                  : 'bg-[#2563EB]/10 text-[#1D4ED8] border border-[#2563EB]/20'
              }`}
            >
              {initials}
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold truncate">{user?.name || "O'quvchi"}</div>
              <div className={`text-[11px] tabular-nums truncate ${muted}`}>
                {user?.id ? `ID: ${user.id}` : 'Sozlamalar'}
              </div>
            </div>
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            aria-label="Chiqish"
            title="Hisobdan chiqish"
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
              isDark
                ? 'text-slate-400 hover:bg-white/[0.05] hover:text-rose-400'
                : 'text-slate-500 hover:bg-slate-100 hover:text-rose-600'
            }`}
          >
            <LogOut size={16} strokeWidth={1.65} />
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Minimal Header — ZERO Light/Dark toggle here */}
        <header
          className={`sticky top-0 z-30 h-14 lg:h-16 border-b px-4 lg:px-6 flex items-center justify-between gap-3 ${surfaceBg}`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Link to="/student/home" className="lg:hidden inline-flex items-center">
              <BlueLogo size={26} textSize={18} tone={isDark ? 'light' : 'dark'} />
            </Link>
            <div className="hidden lg:flex items-center gap-2 text-xs font-medium min-w-0">
              <span className={muted}>{workspaceState.activeCenterName || 'Blue Learning'}</span>
              <span className={isDark ? 'text-slate-600' : 'text-slate-300'}>/</span>
              <span className="font-semibold truncate">{pageTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              to="/student/whiteboard"
              aria-label="Doska AI"
              title="Doska AI"
              className={`h-9 px-2.5 sm:px-3 rounded-xl border inline-flex items-center gap-1.5 text-xs font-semibold transition-colors ${
                location.pathname.startsWith('/student/whiteboard')
                  ? 'border-[#2563EB]/40 bg-[#2563EB]/12 text-[#2563EB]'
                  : isDark
                    ? 'border-white/[0.09] text-slate-200 hover:bg-white/[0.05]'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <PenTool size={15} strokeWidth={1.65} className="text-[#2563EB]" />
              <span className="hidden sm:inline">Doska AI</span>
            </Link>

            <Link
              to="/student/chat"
              aria-label="Chat"
              title="Chat"
              className={`relative w-9 h-9 rounded-xl border flex items-center justify-center transition-colors ${
                isDark
                  ? 'border-white/[0.09] text-slate-200 hover:bg-white/[0.05]'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <MessageCircle size={17} strokeWidth={1.65} />
            </Link>

            <Link
              to="/student/profile"
              aria-label="Profil va sozlamalar"
              title="Profil va sozlamalar"
              data-testid="header-profile-link"
              className={`h-9 w-9 sm:w-auto sm:pl-1.5 sm:pr-2.5 rounded-xl border inline-flex items-center justify-center gap-2 transition-colors ${
                isProfileActive
                  ? isDark
                    ? 'border-[#2563EB]/50 bg-[#2563EB]/15 text-blue-300'
                    : 'border-[#2563EB]/40 bg-[#2563EB]/10 text-[#1D4ED8]'
                  : isDark
                    ? 'border-white/[0.09] text-slate-200 hover:bg-white/[0.05]'
                    : 'border-slate-200 text-slate-800 hover:bg-slate-100'
              }`}
            >
              <span className="w-6 h-6 rounded-lg bg-[#2563EB] text-white flex items-center justify-center text-[11px] font-bold">
                {initials}
              </span>
              <span className="hidden sm:inline text-xs font-semibold max-w-[120px] truncate">
                {String(user?.name || "O'quvchi").split(' ')[0]}
              </span>
            </Link>
          </div>
        </header>

        <main
          className={`flex-1 w-full mx-auto overflow-x-hidden ${
            isWideWorkspace
              ? 'max-w-[1480px] px-3 sm:px-4 lg:px-5 py-3 lg:py-4 pb-20 lg:pb-6'
              : 'max-w-5xl px-4 lg:px-8 py-6 lg:py-8 pb-20 lg:pb-10'
          }`}
        >
          <Outlet context={{ refreshTick, workspace: workspaceState }} />
        </main>
      </div>

      {/* Mobile Floating Capsule Dock (390px) */}
      <FloatingDock />
    </div>
  );
}
