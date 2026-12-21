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
  { to: '/student/profile', label: 'Kabinet', icon: Settings },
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
 * FloatingDock — Clean matte 5-tab bottom bar matching Teacher & Reception (Kabinet hub).
 */
export function FloatingDock({ isDark = true }) {
  const location = useLocation();

  return (
    <div className="lg:hidden fixed bottom-0 inset-x-0 z-40">
      <nav
        aria-label="Mobil navigatsiya"
        data-testid="student-mobile-nav"
        className="mobile-bottom-nav"
      >
        {MOBILE_DOCK_TABS.map((tab) => {
          const Icon = tab.icon;
          const isSpeaking = tab.to === '/student/speaking';
          const isCabinet = tab.to === '/student/profile';
          return (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={({ isActive }) => {
                const active =
                  isActive ||
                  (isSpeaking && location.pathname.startsWith('/student/speaker')) ||
                  (isCabinet &&
                    ['/student/profile', '/student/library', '/student/schedule', '/student/ranking', '/student/certificates', '/student/shop', '/student/homework', '/student/support', '/student/chat', '/student/referrals', '/student/whiteboard', '/student/progress'].some((p) =>
                      location.pathname.startsWith(p)
                    ));
                return `mob-nav-btn ${active ? 'active' : ''}`;
              }}
            >
              <Icon size={20} strokeWidth={1.75} />
              <span className="mob-nav-label">{tab.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
