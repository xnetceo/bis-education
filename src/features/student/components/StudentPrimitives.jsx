import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  XCircle,
  ArrowRight,
  PenTool,
  Home,
  Route as RouteIcon,
  Swords,
  Mic,
  LayoutGrid,
  X,
  BookOpen,
  CalendarDays,
  Trophy,
  ShoppingBag,
  Award,
  Headphones,
  MessageCircle,
  Users,
  Settings,
  BookCheck,
} from 'lucide-react';

/**
 * TactileButton — Blue's physical pressable button with 3px bottom lip that sinks 2px on :active.
 */
export function TactileButton({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  className = '',
  children,
  type = 'button',
  ...props
}) {
  const sizeClass =
    size === 'sm'
      ? 'h-9 px-3.5 text-xs'
      : size === 'lg'
        ? 'h-12 px-6 text-[15px]'
        : 'h-11 px-5 text-sm';

  return (
    <button
      type={type}
      className={`su-tactile-btn su-tactile-btn--${variant} ${sizeClass} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

/**
 * SegmentedProgress — 10-segment sleek progress bar (completed: blue-indigo, current: emerald).
 */
export function SegmentedProgress({ current = 0, total = 10, segments = 10, isDark = true, className = '' }) {
  const safeTotal = Math.max(1, Number(total) || 1);
  const ratio = Math.max(0, Math.min(1, Number(current) / safeTotal));
  const filledCount = Math.floor(ratio * segments);
  const activeIdx = Math.min(segments - 1, filledCount);

  return (
    <div
      className={`grid gap-1.5 w-full ${className}`}
      style={{ gridTemplateColumns: `repeat(${segments}, minmax(0, 1fr))` }}
      role="progressbar"
      aria-valuenow={Math.round(ratio * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      {Array.from({ length: segments }).map((_, idx) => {
        const isDone = idx < filledCount;
        const isCurrent = idx === activeIdx && ratio < 1 && current > 0;
        const bg = isDone
          ? 'bg-[#2563EB]'
          : isCurrent
            ? 'bg-[#22C55E]'
            : isDark
              ? 'bg-white/[0.1]'
              : 'bg-slate-200';
        return <div key={idx} className={`h-2 rounded-full transition-colors duration-200 ${bg}`} />;
      })}
    </div>
  );
}

/**
 * FeedbackSheet — Tactile bottom feedback panel sliding up on answer submission.
 */
export function FeedbackSheet({
  isCorrect,
  title,
  explanation,
  correctAnswer,
  onContinue,
  continueLabel = 'Davom etish',
  onExplainOnBoard,
  isDark = true,
}) {
  const toneWrap = isCorrect
    ? isDark
      ? 'bg-[#0C2217] border-[#22C55E]/40 text-emerald-100'
      : 'bg-emerald-50 border-emerald-300 text-emerald-950'
    : isDark
      ? 'bg-[#250F14] border-[#EF4444]/40 text-rose-100'
      : 'bg-rose-50 border-rose-300 text-rose-950';

  return (
    <div
      data-testid="student-feedback-sheet"
      className={`su-feedback-sheet rounded-2xl border p-4 sm:p-5 space-y-4 ${toneWrap}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              isCorrect
                ? 'bg-[#22C55E] text-white'
                : 'bg-[#EF4444] text-white'
            }`}
          >
            {isCorrect ? (
              <CheckCircle2 size={22} strokeWidth={2} />
            ) : (
              <XCircle size={22} strokeWidth={2} />
            )}
          </div>
          <div className="min-w-0 space-y-1">
            <div className="su-heading text-base sm:text-lg font-bold leading-tight">
              {title || (isCorrect ? "To'g'ri!" : "Noto'g'ri")}
            </div>
            {!isCorrect && correctAnswer && (
              <div className="text-xs sm:text-sm font-medium">
                To&apos;g&apos;ri javob:{' '}
                <span className="font-bold underline decoration-2 underline-offset-2">
                  {correctAnswer}
                </span>
              </div>
            )}
            {explanation && (
              <p className="text-xs sm:text-sm opacity-90 leading-relaxed">{explanation}</p>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {!isCorrect && onExplainOnBoard ? (
          <TactileButton variant="surface" size="sm" onClick={onExplainOnBoard}>
            <PenTool size={14} strokeWidth={1.65} className="text-[#2563EB]" />
            <span>Doska AI&apos;da tushuntir</span>
          </TactileButton>
        ) : (
          <span />
        )}

        <TactileButton
          variant={isCorrect ? 'success' : 'danger'}
          size="md"
          onClick={onContinue}
          className="w-full sm:w-auto sm:min-w-[180px]"
        >
          <span>{continueLabel}</span>
          <ArrowRight size={16} strokeWidth={1.85} />
        </TactileButton>
      </div>
    </div>
  );
}

const MOBILE_DOCK_TABS = [
  { to: '/student/home', label: 'Asosiy', icon: Home },
  { to: '/student/path', label: 'Darslar', icon: RouteIcon },
  { to: '/student/battle', label: 'Jang', icon: Swords },
  { to: '/student/speaking', label: 'Speaking', icon: Mic },
];

const MORE_DRAWER_ITEMS = [
  { to: '/student/whiteboard', label: 'Doska AI', desc: 'Katakli oq doska', icon: PenTool },
  { to: '/student/library', label: 'Kutubxona', desc: 'Dialog, kino va reading', icon: BookOpen },
  { to: '/student/schedule', label: 'Kalendar', desc: 'Darslar va tadbirlar', icon: CalendarDays },
  { to: '/student/ranking', label: 'Reyting', desc: 'Peshqadamlar jadvali', icon: Trophy },
  { to: '/student/certificates', label: 'Sertifikatlar', desc: 'Blue rasmiy sertifikat', icon: Award },
  { to: '/student/shop', label: "Do'kon", desc: 'Tangalarga sovg‘alar', icon: ShoppingBag },
  { to: '/student/homework', label: 'Vazifalar', desc: 'Uy ishlari', icon: BookCheck },
  { to: '/student/support', label: 'Support', desc: 'Qo‘shimcha dars', icon: Headphones },
  { to: '/student/chat', label: 'Chat', desc: 'Ustoz va guruh', icon: MessageCircle },
  { to: '/student/referrals', label: 'Referal', desc: 'Do‘stlarni taklif qilish', icon: Users },
  { to: '/student/profile', label: 'Sozlamalar', desc: 'Profil va Tun/Kun', icon: Settings },
];

/**
 * FloatingDock — Elevated 12px floating glass-matte capsule bottom dock for 390px mobile.
 */
export function FloatingDock({ isDark = true }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const isMoreActive = MORE_DRAWER_ITEMS.some((item) => location.pathname.startsWith(item.to));

  return (
    <>
      <div className="lg:hidden fixed bottom-3 inset-x-3 z-40 pointer-events-none flex justify-center">
        <nav
          aria-label="Mobil navigatsiya"
          data-testid="student-mobile-nav"
          className="su-floating-dock pointer-events-auto w-full max-w-[420px] rounded-full px-2 py-1.5 grid grid-cols-5 items-center"
        >
          {MOBILE_DOCK_TABS.map((tab) => {
            const Icon = tab.icon;
            const isSpeaking = tab.to === '/student/speaking';
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                onClick={() => setMoreOpen(false)}
                className={({ isActive }) => {
                  const active =
                    isActive || (isSpeaking && location.pathname.startsWith('/student/speaker'));
                  return `flex flex-col items-center justify-center gap-0.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
                    active
                      ? 'text-[#2563EB] font-semibold'
                      : isDark
                        ? 'text-slate-400 hover:text-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                  }`;
                }}
              >
                {({ isActive }) => {
                  const active =
                    isActive || (isSpeaking && location.pathname.startsWith('/student/speaker'));
                  return (
                    <>
                      <span
                        className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                          active ? 'bg-[#2563EB] text-white' : ''
                        }`}
                      >
                        <Icon size={17} strokeWidth={1.75} />
                      </span>
                      <span className="leading-none whitespace-nowrap">{tab.label}</span>
                    </>
                  );
                }}
              </NavLink>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
              moreOpen || isMoreActive
                ? 'text-[#2563EB] font-semibold'
                : isDark
                  ? 'text-slate-400 hover:text-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                moreOpen || isMoreActive ? 'bg-[#2563EB] text-white' : ''
              }`}
            >
              <LayoutGrid size={17} strokeWidth={1.75} />
            </span>
            <span className="leading-none whitespace-nowrap">Ko&apos;proq</span>
          </button>
        </nav>
      </div>

      {moreOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/65 flex items-end p-3"
          role="dialog"
          aria-modal="true"
          aria-label="Ko'proq bo'limlar"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className={`su-feedback-sheet w-full rounded-3xl border p-4 pb-5 space-y-4 max-h-[82vh] overflow-y-auto ${
              isDark
                ? 'bg-[#111827] border-white/[0.1] text-slate-100'
                : 'bg-white border-slate-200 text-slate-900'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="su-heading text-base font-bold">Barcha bo&apos;limlar</span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Yopish"
                className={`w-9 h-9 rounded-xl border flex items-center justify-center ${
                  isDark ? 'bg-[#080C16] border-white/[0.08]' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <X size={16} strokeWidth={1.65} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {MORE_DRAWER_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.to}
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      navigate(item.to);
                    }}
                    className={`su-choice-card rounded-2xl p-3 text-left flex items-center gap-2.5`}
                  >
                    <span
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isDark ? 'bg-[#2563EB]/16 text-blue-400' : 'bg-blue-50 text-[#2563EB]'
                      }`}
                    >
                      <Icon size={17} strokeWidth={1.65} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold truncate">{item.label}</span>
                      <span
                        className={`block text-[11px] truncate ${
                          isDark ? 'text-slate-400' : 'text-slate-500'
                        }`}
                      >
                        {item.desc}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
