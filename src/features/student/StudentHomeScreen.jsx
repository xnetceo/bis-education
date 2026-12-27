import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  Coins,
  CreditCard,
  Lightbulb,
  MapPin,
  MessageCircle,
  X,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
} from 'lucide-react';
import { studentApi } from '../../services/studentApi';
import { useTheme } from '../../shared/hooks/useTheme';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../shared/hooks/useToast';
import VerifiedBadge from '../../shared/components/ui/VerifiedBadge';

const SKILL_CONFIG = [
  { key: 'vocabulary', label: 'Vocabulary', color: '#0EA5A4', route: '/student/path?skill=vocabulary' },
  { key: 'writing', label: 'Writing', color: '#3B82F6', route: '/student/reading/lost-for-words' },
  { key: 'reading', label: 'Reading', color: '#6366F1', route: '/student/reading/lost-for-words' },
  { key: 'listening', label: 'Listening', color: '#F59E0B', route: '/student/library' },
  { key: 'grammar', label: 'Grammar', color: '#10B981', route: '/student/whiteboard' },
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

function buildSkillEqualizer(feed) {
  const apiMap = new Map(
    (Array.isArray(feed?.skills) ? feed.skills : []).map((s) => [
      String(s.key || s.label || '').toLowerCase(),
      Math.max(0, Math.min(100, Number(s.pct) || 0)),
    ])
  );
  return SKILL_CONFIG.map((cfg) => ({
    ...cfg,
    pct: apiMap.has(cfg.key) ? apiMap.get(cfg.key) : 0,
  }));
}

export default function StudentHomeScreen() {
  const { isDark } = useTheme();
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [feed, setFeed] = useState(null);
  const [leaderboardTop4, setLeaderboardTop4] = useState([]);
  const [myRank, setMyRank] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const onDataChanged = () => setRefreshTick((t) => t + 1);
    window.addEventListener('bis:data-changed', onDataChanged);
    return () => window.removeEventListener('bis:data-changed', onDataChanged);
  }, []);
  const [loading, setLoading] = useState(true);
  const [activeStoryIndex, setActiveStoryIndex] = useState(null);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentProvider, setPaymentProvider] = useState('payme');
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [rsvpBusyId, setRsvpBusyId] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.allSettled([
      studentApi.getHomeFeed(),
      studentApi.getBootstrap(),
      studentApi.getRanking?.() || Promise.resolve(null),
    ])
      .then(([homeRes, bootRes, rankRes]) => {
        if (!active) return;
        const apiFeed = homeRes.status === 'fulfilled' ? homeRes.value : null;
        const boot = bootRes.status === 'fulfilled' ? bootRes.value : null;
        const rank = rankRes.status === 'fulfilled' ? rankRes.value : null;

        const rawRankList = Array.isArray(rank?.entries)
          ? rank.entries
          : Array.isArray(rank?.leaders)
            ? rank.leaders
            : [];
        if (rawRankList.length > 0) {
          const palette = ['#0EA5A4', '#2563EB', '#6366F1', '#10B981'];
          setLeaderboardTop4(
            rawRankList.slice(0, 4).map((item, idx) => ({
              id: item.studentId || item.id || `l-${idx}`,
              name: item.fullName || item.name || "O'quvchi",
              initials: getInitials(item.fullName || item.name),
              coins: Number(item.totalCoins ?? item.coins ?? item.points ?? 0),
              bg: palette[idx % palette.length],
            }))
          );
          if (rank.myRank && Number(rank.myRank) > 0) setMyRank(Number(rank.myRank));
        }

        setFeed((prev) => {
          const basePrev = prev || { student: {}, stories: [], events: [], currentUnit: {} };
          const walletCoins =
            typeof apiFeed?.wallet?.coins === 'number'
              ? apiFeed.wallet.coins
              : typeof apiFeed?.student?.coins === 'number'
                ? apiFeed.student.coins
                : boot?.student?.total_coins ?? basePrev.student?.coins ?? 0;
          const mergedStudent = {
            ...(basePrev.student || {}),
            ...(boot?.student || {}),
            ...(apiFeed?.student || {}),
            coins: Number(walletCoins || 0),
            name:
              apiFeed?.student?.name ||
              boot?.student?.full_name ||
              boot?.student?.name ||
              user?.name ||
              basePrev.student?.name ||
              "O'quvchi",
            groupName:
              apiFeed?.student?.groupName ||
              boot?.group?.name ||
              boot?.student?.group_name ||
              basePrev.student?.groupName ||
              '',
          };

          return {
            ...basePrev,
            ...(apiFeed || {}),
            student: mergedStudent,
            stories: Array.isArray(apiFeed?.stories) ? apiFeed.stories : (basePrev.stories || []),
            events: Array.isArray(apiFeed?.events) ? apiFeed.events : (basePrev.events || []),
            currentUnit: apiFeed?.currentUnit || basePrev.currentUnit || null,
            paymentReminder:
              apiFeed?.paymentReminder !== undefined
                ? apiFeed.paymentReminder
                : basePrev.paymentReminder,
            redListAlert:
              apiFeed?.redListAlert !== undefined ? apiFeed.redListAlert : basePrev.redListAlert,
          };
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.name, refreshTick]);

  const handleToggleRsvp = async (ev) => {
    const prevGoing = Boolean(ev.rsvped);
    const nextGoing = !prevGoing;
    setRsvpBusyId(ev.id);
    setFeed((prev) => ({
      ...prev,
      events: prev.events.map((item) =>
        item.id === ev.id
          ? {
              ...item,
              rsvped: nextGoing,
              seatsLeft: Math.max(0, (item.seatsLeft || 0) + (nextGoing ? -1 : 1)),
            }
          : item
      ),
    }));
    try {
      const res = await studentApi.rsvpEvent(ev.id, { going: nextGoing });
      if (res && res.ok === false) {
        throw new Error(res.error || "Yozilishda xatolik yuz berdi.");
      }
      toast.success(
        nextGoing
          ? `"${ev.title}" tadbiriga yozildingiz`
          : `"${ev.title}" ro'yxatidan chiqdingiz`
      );
    } catch (err) {
      // Roll back optimistic state honestly — never fake success!
      setFeed((prev) => ({
        ...prev,
        events: prev.events.map((item) =>
          item.id === ev.id
            ? {
                ...item,
                rsvped: prevGoing,
                seatsLeft: Math.max(0, (item.seatsLeft || 0) + (prevGoing ? -1 : 1)),
              }
            : item
        ),
      }));
      toast.error(err?.message || "Tadbirga yozilib bo'lmadi.");
    } finally {
      setRsvpBusyId(null);
    }
  };

  const handlePaymentSubmit = async () => {
    setPaymentSubmitting(true);
    try {
      const amt = Number(feed?.paymentReminder?.amountUzs ?? feed?.paymentReminder?.monthlyPriceSom ?? 0);
      const res = await studentApi.createPaymentIntent({
        method: paymentProvider,
        provider: paymentProvider,
        amountSom: amt,
        amountUzs: amt,
      });
      if (!res || res.ok === false) {
        toast.error(res?.error || "To'lov so'rovini yaratib bo'lmadi.");
        return;
      }
      setPaymentModalOpen(false);
      setRefreshTick((t) => t + 1);
      toast.success(res.message || "To'lov so'rovi qabul qilindi.");
    } catch (err) {
      toast.error(err?.message || "To'lov so'rovini yaratishda xatolik yuz berdi.");
    } finally {
      setPaymentSubmitting(false);
    }
  };

  const handleStoryAction = (story) => {
    setActiveStoryIndex(null);
    if (!story?.ctaAction) return;
    if (story.ctaAction.startsWith('route:')) {
      navigate(story.ctaAction.slice(6));
      return;
    }
    if (story.ctaAction.startsWith('event:')) {
      const targetId = story.ctaAction.slice(6);
      const ev = (feed?.events || []).find((e) => e.id === targetId);
      if (ev && !ev.rsvped) handleToggleRsvp(ev);
    }
  };

  const scrollToEvents = () => {
    const el = document.getElementById('events');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const cardBg = isDark ? 'bg-[#0E1525] border-white/[0.08]' : 'bg-white border-slate-200/90';
  const softBg = isDark ? 'bg-[#070C18] border-white/[0.08]' : 'bg-slate-50 border-slate-200/80';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  if (!feed) {
    return (
      <div className="space-y-4 p-6 text-center text-sm" data-testid="student-home-screen">
        <div className={muted}>
          {loading ? 'Yuklanmoqda...' : "Ma'lumotlarni yuklab bo'lmadi."}
        </div>
      </div>
    );
  }

  const skillBars = buildSkillEqualizer(feed);
  const firstName = String(feed.student?.name || user?.name || "O'quvchi").split(' ')[0];
  const initials = getInitials(feed.student?.name || user?.name);
  const nextEvent = feed.events?.[0] || null;
  const activeStory = activeStoryIndex !== null ? feed.stories?.[activeStoryIndex] : null;
  const payDaysLeft = Number(feed.paymentReminder?.daysUntilPayment ?? feed.paymentReminder?.daysUntilDue);
  const showPaymentCard =
    feed.paymentReminder && Number.isFinite(payDaysLeft) && payDaysLeft <= 10;

  return (
    <div className="space-y-6" data-testid="student-home-screen">
      {/* Greeting & Quick Studio Shortcuts */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3" data-testid="student-home-topbar">
        <button
          type="button"
          onClick={() => navigate('/student/profile')}
          className="flex items-center gap-3.5 min-w-0 text-left group"
        >
          <div className="w-12 h-12 rounded-2xl bg-[var(--st-blue)] text-white font-extrabold text-sm flex items-center justify-center shrink-0 border-b-4 border-[#1D4ED8]">
            {initials}
          </div>
          <div className="min-w-0">
            <h1
              className="text-xl sm:text-2xl font-extrabold tracking-[-0.025em] inline-flex items-center gap-1.5 min-w-0"
              style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
            >
              <span className="truncate">Salom, {firstName}!</span>
              <VerifiedBadge
                verified={Boolean(feed.student?.isVerifiedStudent)}
                reason={feed.student?.verifiedBadgeReason}
                size={18}
              />
            </h1>
            <p className={`text-xs truncate ${muted}`}>
              {feed.student.groupName ? `${feed.student.groupName} · ` : ''}{feed.student.coins || 0} tanga
            </p>
          </div>
        </button>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/student/speaking')}
            data-testid="home-speaking-btn"
            className="st-btn st-btn--emerald h-10 px-3 sm:px-4 text-xs"
          >
            <span>Speaking</span>
            <ArrowUpRight size={14} strokeWidth={2.2} />
          </button>
          <button
            type="button"
            onClick={() => navigate('/student/whiteboard')}
            aria-label="Doska AI"
            data-testid="home-doska-btn"
            className="st-btn st-btn--primary h-10 px-3 sm:px-4 text-xs"
          >
            <Lightbulb size={15} strokeWidth={2} />
            <span>Doska AI</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/student/chat')}
            aria-label="Chat"
            data-testid="home-chat-btn"
            className={`relative w-10 h-10 rounded-xl border flex items-center justify-center transition-colors ${cardBg}`}
          >
            <MessageCircle size={18} strokeWidth={1.8} />
          </button>
        </div>
      </header>

      {/* 5-Skill Colorful Equalizer Card */}
      <section
        aria-label="5-Skill Equalizer"
        data-testid="home-skill-equalizer"
        className={`rounded-3xl border p-5 sm:p-6 ${cardBg}`}
      >
        <div className="flex items-center justify-between gap-2 mb-5">
          <div>
            <h2
              className="text-sm sm:text-base font-bold tracking-normal"
              style={{ fontFamily: "'Inter', 'Plus Jakarta Sans', sans-serif" }}
            >
              Ko&apos;nikmalar muvozanati
            </h2>
            <p className={`text-xs mt-0.5 ${muted}`}>
              Mashqga o&apos;tish uchun istalgan ustunni bosing
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/student/progress')}
            className="text-xs font-bold text-[#2563EB] hover:underline inline-flex items-center gap-1 shrink-0"
          >
            <span>Batafsil</span>
            <ArrowUpRight size={14} strokeWidth={2} />
          </button>
        </div>

        <div className="grid grid-cols-5 gap-2.5 sm:gap-5 items-end">
          {skillBars.map((skill) => (
            <button
              key={skill.key}
              type="button"
              onClick={() => navigate(skill.route)}
              data-testid={`skill-col-${skill.key}`}
              className="group flex flex-col items-center gap-2 min-w-0 focus:outline-none"
            >
              <span
                className="text-xs sm:text-sm font-bold tabular-nums"
                style={{ color: skill.color }}
              >
                {skill.pct}%
              </span>
              <div
                className={`w-full max-w-[54px] h-28 sm:h-32 rounded-2xl p-1.5 flex items-end border transition-transform group-hover:-translate-y-0.5 ${softBg}`}
              >
                <div
                  className="w-full rounded-xl transition-all duration-500"
                  style={{
                    height: `${Math.max(4, skill.pct)}%`,
                    backgroundColor: skill.pct > 0 ? skill.color : 'rgba(148,163,184,0.35)',
                  }}
                />
              </div>
              <span className="text-[11px] sm:text-xs font-semibold truncate w-full text-center">
                {skill.label}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* 3 Large Tactile Visual Cards: Jang | Tadbirlar | Peshqadamlar jadvali */}
      <section
        aria-label="Asosiy yo'nalishlar"
        data-testid="home-tactile-cards"
        className="grid grid-cols-1 md:grid-cols-3 gap-4"
      >
        {/* CARD 1: JANG (Crisp geometric emerald-blue tactile card, ZERO PlayStation icons) */}
        <button
          type="button"
          onClick={() => navigate('/student/battle')}
          data-testid="home-card-battle"
          className="relative overflow-hidden rounded-3xl bg-[#1D4ED8] text-white border-b-4 border-[#1E3A8A] active:translate-y-[2px] active:border-b-2 p-5 min-h-[184px] text-left flex flex-col justify-between transition-all"
        >
          {/* Bespoke Geometric Arena Arcs SVG */}
          <svg
            aria-hidden="true"
            viewBox="0 0 240 160"
            className="pointer-events-none absolute -right-4 -bottom-4 w-44 h-32 opacity-20"
          >
            <circle cx="170" cy="115" r="76" stroke="#FFFFFF" strokeWidth="14" fill="none" />
            <circle cx="170" cy="115" r="44" stroke="#93C5FD" strokeWidth="8" fill="none" />
            <path d="M90 120 L170 40 L218 88" stroke="#FFFFFF" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </svg>

          <div className="relative z-10 flex items-center justify-between gap-2">
            <span className="px-3 py-1 rounded-full bg-white/18 text-white text-xs font-bold tracking-wide">
              Jang
            </span>
            <span className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center">
              <ArrowUpRight size={16} strokeWidth={2.2} />
            </span>
          </div>

          <div className="relative z-10 space-y-1 pt-5">
            <div
              className="text-lg font-bold leading-snug"
              style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
            >
              1v1, Guruh &amp; AI duel
            </div>
            <p className="text-xs text-blue-100 leading-relaxed">
              10 soniyalik tezkor savollar · Tangalar va kristallar yuting
            </p>
          </div>
        </button>

        {/* CARD 2: TADBIRLAR (Tactile Teal/Emerald Geometric Card with Next Event + RSVP) */}
        <div
          data-testid="home-card-events"
          className="relative overflow-hidden rounded-3xl bg-[#0F766E] text-white border-b-4 border-[#115E59] p-5 min-h-[184px] flex flex-col justify-between"
        >
          {/* Bespoke Geometric Calendar Grid SVG */}
          <svg
            aria-hidden="true"
            viewBox="0 0 240 160"
            className="pointer-events-none absolute -right-4 -bottom-4 w-40 h-28 opacity-15"
          >
            <rect x="108" y="34" width="106" height="96" rx="18" stroke="#FFFFFF" strokeWidth="10" fill="none" />
            <line x1="108" y1="68" x2="214" y2="68" stroke="#99F6E4" strokeWidth="8" />
            <circle cx="140" cy="96" r="8" fill="#FFFFFF" />
            <circle cx="176" cy="96" r="8" fill="#99F6E4" />
          </svg>

          <div className="relative z-10 flex items-center justify-between gap-2">
            <span className="px-3 py-1 rounded-full bg-white/18 text-white text-xs font-bold tracking-wide">
              Tadbirlar
            </span>
            <button
              type="button"
              onClick={scrollToEvents}
              aria-label="Barcha tadbirlar"
              className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition-colors"
            >
              <ArrowUpRight size={16} strokeWidth={2.2} />
            </button>
          </div>

          <div className="relative z-10 space-y-2.5 pt-4">
            <div>
              <div
                className="text-base font-bold leading-snug truncate"
                style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
              >
                {nextEvent?.title || "Rejalashtirilgan tadbir yo'q"}
              </div>
              <div className="text-xs text-teal-100 mt-0.5 flex items-center gap-1.5">
                <CalendarDays size={13} />
                <span className="truncate">{nextEvent?.dateLabel || "Tez orada e'lon qilinadi"}</span>
              </div>
            </div>
            {nextEvent && (
              <button
                type="button"
                disabled={rsvpBusyId === nextEvent.id}
                onClick={() => handleToggleRsvp(nextEvent)}
                className={`h-8 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                  nextEvent.rsvped
                    ? 'bg-white text-[#0F766E]'
                    : 'bg-white/20 hover:bg-white/30 text-white'
                }`}
              >
                {nextEvent.rsvped && <Check size={13} strokeWidth={2.4} />}
                <span>{nextEvent.rsvped ? 'Yozildingiz' : '1 bosishda yozilish'}</span>
              </button>
            )}
          </div>
        </div>

        {/* CARD 3: PESHQADAMLAR JADVALI (Top-4 Circular Avatars + My Rank & Coins right on card!) */}
        <button
          type="button"
          onClick={() => navigate('/student/ranking')}
          data-testid="home-card-leaderboard"
          className="relative overflow-hidden rounded-3xl bg-[#0F172A] text-white border-b-4 border-[#020617] active:translate-y-[2px] active:border-b-2 p-5 min-h-[184px] text-left flex flex-col justify-between transition-all"
        >
          {/* Bespoke Geometric Podium Columns SVG */}
          <svg
            aria-hidden="true"
            viewBox="0 0 240 160"
            className="pointer-events-none absolute -right-2 -bottom-2 w-40 h-28 opacity-20"
          >
            <rect x="92" y="88" width="36" height="68" rx="8" fill="#60A5FA" />
            <rect x="136" y="54" width="38" height="102" rx="8" fill="#FBBF24" />
            <rect x="182" y="102" width="36" height="54" rx="8" fill="#34D399" />
          </svg>

          <div className="relative z-10 flex items-center justify-between gap-2">
            <span className="px-3 py-1 rounded-full bg-white/15 text-white text-xs font-bold tracking-wide">
              Peshqadamlar jadvali
            </span>
            <span className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center">
              <ArrowUpRight size={16} strokeWidth={2.2} />
            </span>
          </div>

          <div className="relative z-10 space-y-3 pt-4">
            {/* Top-4 Circular Avatars */}
            {leaderboardTop4.length > 0 ? (
              <div className="flex items-center -space-x-2">
                {leaderboardTop4.map((leader, idx) => (
                  <div
                    key={leader.id}
                    title={`${idx + 1}. ${leader.name} (${leader.coins} tanga)`}
                    className="w-9 h-9 rounded-full border-2 border-[#0F172A] text-white text-[11px] font-bold flex items-center justify-center"
                    style={{ backgroundColor: leader.bg }}
                  >
                    {leader.initials}
                  </div>
                ))}
                <span className="pl-3.5 text-[11px] font-semibold text-slate-300">Top-4</span>
              </div>
            ) : (
              <div className="text-xs font-medium text-slate-300">Hali reyting shakllanmagan</div>
            )}

            <div className="flex items-center justify-between text-xs pt-1 border-t border-white/10">
              <span className="text-slate-300">
                Sizning o&apos;rningiz: <strong className="text-white tabular-nums">{myRank ? `#${myRank}` : '—'}</strong>
              </span>
              <span className="inline-flex items-center gap-1 font-bold text-amber-300 tabular-nums">
                <Coins size={13} />
                {feed.student.coins || 0}
              </span>
            </div>
          </div>
        </button>
      </section>

      {/* Current Lesson Continue Card with Unit Progress Bar + "Davom etish →" */}
      <section
        data-testid="home-current-lesson-card"
        className={`rounded-3xl border p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5 ${cardBg}`}
      >
        <div className="flex-1 min-w-0 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-[0.07em] text-[#2563EB]">
              Joriy dars bosqichi
            </span>
            <span className="text-xs font-bold tabular-nums text-[#2563EB]">
              {feed.currentUnit?.progressPct || 0}%
            </span>
          </div>
          <h2
            className="text-lg sm:text-xl font-bold leading-snug tracking-[-0.015em]"
            style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
          >
            {feed.currentUnit?.title || (feed.currentUnit?.unitNumber ? `Unit ${feed.currentUnit.unitNumber}` : 'Darsingizni boshlang')}
          </h2>
          <p className={`text-xs sm:text-sm tabular-nums ${muted}`}>
            {feed.currentUnit?.completedSteps ?? 0}/{feed.currentUnit?.totalSteps ?? 0} mashq bajarildi
            {feed.currentUnit?.bookTitle ? ` · ${feed.currentUnit.bookTitle}` : ''}
          </p>
          <div className={`h-2.5 rounded-full overflow-hidden ${isDark ? 'bg-white/[0.08]' : 'bg-slate-100'}`}>
            <div
              className="h-full rounded-full bg-[#2563EB] transition-all duration-300"
              style={{ width: `${Math.max(0, Math.min(100, feed.currentUnit?.progressPct || 0))}%` }}
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            navigate(`/student/path?start=${encodeURIComponent(feed.currentUnit?.unitKey || '')}`)
          }
          className="h-12 px-6 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] border-b-4 border-[#1E40AF] active:translate-y-[2px] active:border-b-2 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0 transition-all"
        >
          <span>Davom etish</span>
          <ArrowRight size={16} strokeWidth={2.2} />
        </button>
      </section>

      {/* Optional Red List Mandatory Support Alert */}
      {feed.redListAlert?.active && (
        <section
          className={`rounded-3xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            isDark ? 'bg-[#0E1525] border-rose-500/35' : 'bg-white border-rose-200'
          }`}
        >
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-600 dark:text-rose-400">
              <AlertTriangle size={15} />
              <span>Majburiy qo&apos;shimcha dars</span>
            </div>
            <div className="text-sm font-bold">{feed.redListAlert.title}</div>
            <p className={`text-xs ${muted}`}>{feed.redListAlert.message}</p>
          </div>
          <button
            type="button"
            onClick={() =>
              navigate(`/student/path?start=${encodeURIComponent(feed.redListAlert.unitKey || '')}`)
            }
            className="h-11 px-5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
          >
            <span>Hoziroq bajarish</span>
            <ArrowRight size={14} />
          </button>
        </section>
      )}

      {/* Tuition Payment Reminder (when <= 10 days left) */}
      {showPaymentCard && (
        <section
          className={`rounded-3xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            isDark ? 'bg-[#0E1525] border-amber-500/30' : 'bg-white border-amber-300/80'
          }`}
        >
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${
                isDark
                  ? 'bg-amber-500/10 border-amber-500/25 text-amber-400'
                  : 'bg-amber-50 border-amber-200 text-amber-700'
              }`}
            >
              <Coins size={19} />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold leading-snug">
                To&apos;lovga {feed.paymentReminder.daysUntilPayment ?? feed.paymentReminder.daysUntilDue ?? 0} kun qoldi — hozir to&apos;lov
                qilib +{feed.paymentReminder.bonusCoins ?? feed.paymentReminder.earlyBonusCoins ?? 0} tanga oling
              </div>
              <p className={`text-xs mt-1 tabular-nums ${muted}`}>
                Keyingi sana: {feed.paymentReminder.dueDateLabel || feed.paymentReminder.dueDateIso || '—'} ·{' '}
                {Number(feed.paymentReminder.amountUzs ?? feed.paymentReminder.monthlyPriceSom ?? 0).toLocaleString('uz-UZ')} so&apos;m
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPaymentModalOpen(true)}
            className="h-11 px-5 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center justify-center gap-2 shrink-0"
          >
            <CreditCard size={15} />
            <span>To&apos;lov qilish</span>
          </button>
        </section>
      )}

      {/* Center News / Stories Strip */}
      {feed.stories.length > 0 && (
        <section aria-label="Markaz yangiliklari" className="space-y-3">
          <h2
            className="text-base font-bold tracking-[-0.015em]"
            style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
          >
            Markaz yangiliklari
          </h2>
          <div className="flex items-center gap-3 overflow-x-auto pb-1">
            {feed.stories.map((story, idx) => (
              <button
                key={story.id}
                type="button"
                onClick={() => setActiveStoryIndex(idx)}
                className={`shrink-0 w-[200px] rounded-2xl border p-3.5 text-left transition-colors hover:border-[#2563EB]/50 ${cardBg}`}
              >
                <div className="text-[11px] font-bold text-[#2563EB] uppercase tracking-[0.04em]">
                  {story.badge}
                </div>
                <div className="text-sm font-bold mt-1 truncate">{story.title}</div>
                <div className={`text-xs mt-0.5 truncate ${muted}`}>{story.headline}</div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Center Events (#events anchor) */}
      <section id="events" className="space-y-3.5 scroll-mt-20">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2
              className="text-base font-bold tracking-[-0.015em]"
              style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
            >
              Markaz tadbirlari
            </h2>
            <p className={`text-xs mt-0.5 ${muted}`}>
              Klub mashg&apos;ulotlariga bir bosishda yoziling
            </p>
          </div>
          {loading && <span className={`text-xs ${muted}`}>Yangilanmoqda...</span>}
        </div>

        {feed.events.length === 0 ? (
          <div className={`rounded-2xl border p-6 text-center text-xs ${cardBg} ${muted}`}>
            Hozircha rejalashtirilgan tadbirlar mavjud emas.
          </div>
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {feed.events.map((ev) => (
            <article
              key={ev.id}
              className={`rounded-3xl border p-5 flex flex-col justify-between gap-4 ${cardBg}`}
            >
              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#2563EB]">
                  {ev.category}
                </div>
                <h3 className="text-sm font-bold leading-snug">{ev.title}</h3>
                <div className={`text-xs flex items-center gap-1.5 ${muted}`}>
                  <CalendarDays size={14} />
                  <span>{ev.dateLabel}</span>
                </div>
                <div className={`text-xs flex items-center gap-1.5 ${muted}`}>
                  <MapPin size={14} />
                  <span className="truncate">{ev.location}</span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-current/10">
                <span className={`text-xs tabular-nums ${muted}`}>{ev.seatsLeft} joy qoldi</span>
                <button
                  type="button"
                  disabled={rsvpBusyId === ev.id}
                  onClick={() => handleToggleRsvp(ev)}
                  className={`h-9 px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    ev.rsvped
                      ? isDark
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white'
                  }`}
                >
                  {ev.rsvped && <Check size={14} />}
                  <span>{ev.rsvped ? 'Yozildingiz' : 'Yozilish'}</span>
                </button>
              </div>
            </article>
          ))}
        </div>
        )}
      </section>

      {/* Story Viewer Modal */}
      {activeStory && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={activeStory.title}
        >
          <div className={`w-full max-w-md rounded-3xl border overflow-hidden ${cardBg}`}>
            <div className="p-5 space-y-4">
              <div
                className="grid gap-1.5"
                style={{ gridTemplateColumns: `repeat(${feed.stories.length}, minmax(0, 1fr))` }}
              >
                {feed.stories.map((st, idx) => (
                  <div
                    key={st.id}
                    className={`h-1 rounded-full ${
                      idx <= activeStoryIndex
                        ? 'bg-[#2563EB]'
                        : isDark
                          ? 'bg-white/15'
                          : 'bg-slate-200'
                    }`}
                  />
                ))}
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#2563EB]">
                  {activeStory.title} · {activeStory.badge}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveStoryIndex(null)}
                  aria-label="Yopish"
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center ${softBg}`}
                >
                  <X size={16} />
                </button>
              </div>

              <div className={`rounded-2xl border p-5 min-h-[190px] flex flex-col justify-between ${softBg}`}>
                <h3 className="text-lg font-bold leading-snug">{activeStory.headline}</h3>
                <p className={`text-sm leading-relaxed mt-3 ${muted}`}>{activeStory.description}</p>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={activeStoryIndex === 0}
                    onClick={() => setActiveStoryIndex((i) => Math.max(0, i - 1))}
                    aria-label="Oldingi"
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center disabled:opacity-40 ${softBg}`}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    type="button"
                    disabled={activeStoryIndex >= feed.stories.length - 1}
                    onClick={() =>
                      setActiveStoryIndex((i) => Math.min(feed.stories.length - 1, i + 1))
                    }
                    aria-label="Keyingi"
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center disabled:opacity-40 ${softBg}`}
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => handleStoryAction(activeStory)}
                  className="h-10 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <span>{activeStory.ctaLabel}</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Payment Modal */}
      {paymentModalOpen && feed.paymentReminder && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="To'lov qilish"
        >
          <div className={`w-full max-w-md rounded-3xl border p-6 space-y-5 ${cardBg}`}>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">Oylik to&apos;lov</h3>
                <p className={`text-xs mt-0.5 tabular-nums ${muted}`}>
                  Summa: {Number(feed.paymentReminder.amountUzs ?? feed.paymentReminder.monthlyPriceSom ?? 0).toLocaleString('uz-UZ')} so&apos;m
                  · Bonus: +{feed.paymentReminder.bonusCoins ?? feed.paymentReminder.earlyBonusCoins ?? 0} tanga
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaymentModalOpen(false)}
                aria-label="Yopish"
                className={`w-9 h-9 rounded-xl border flex items-center justify-center ${softBg}`}
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              {[
                { id: 'payme', label: 'Payme' },
                { id: 'click', label: 'Click' },
                { id: 'uzum', label: 'Uzum Bank' },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPaymentProvider(p.id)}
                  className={`h-11 rounded-xl border text-xs font-bold transition-colors ${
                    paymentProvider === p.id
                      ? 'border-[#2563EB] bg-[#2563EB]/12 text-[#2563EB]'
                      : softBg
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPaymentModalOpen(false)}
                className={`h-11 px-4 rounded-xl border text-xs font-semibold ${softBg}`}
              >
                Bekor qilish
              </button>
              <button
                type="button"
                disabled={paymentSubmitting}
                onClick={handlePaymentSubmit}
                className="h-11 px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold disabled:opacity-60"
              >
                {paymentSubmitting ? 'Yuborilmoqda...' : "To'lovni tasdiqlash"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
