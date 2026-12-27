import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUp,
  Clock,
  Coins,
  Gem,
  Target,
  Trophy,
} from 'lucide-react';
import { studentApi } from '../../../services/studentApi';
import { TactileButton } from './StudentPrimitives';

function formatDuration(sec) {
  const s = Math.max(0, Math.round(Number(sec || 0)));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export default function ExerciseResultRankingModal({
  title = 'Mashq yakunlandi',
  accuracyPct = 0,
  correctCount = 0,
  totalCount = 0,
  elapsedSec = 0,
  crystalsEarned = 0,
  coinsEarned = 0,
  rankDelta = 0,
  primaryCtaLabel = 'Davom etish',
  onPrimaryAction,
  onViewRanking,
}) {
  const navigate = useNavigate();
  const [rankingRows, setRankingRows] = useState([]);
  const [rankingError, setRankingError] = useState(false);
  const [top10Remaining, setTop10Remaining] = useState(0);
  const [top10ProgressPct, setTop10ProgressPct] = useState(0);

  useEffect(() => {
    let active = true;
    setRankingError(false);
    studentApi
      .getRanking({ scope: 'group', metric: 'crystals' })
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res?.entries)
          ? res.entries
          : Array.isArray(res?.leaders)
            ? res.leaders
            : [];
        if (list.length === 0) {
          setRankingRows([]);
          setTop10Remaining(0);
          setTop10ProgressPct(0);
          return;
        }
        const myIdx = list.findIndex((item) => item.isCurrentUser || item.isMe);
        const focusIdx = myIdx >= 0 ? myIdx : 0;
        const start = Math.max(0, Math.min(focusIdx - 2, Math.max(0, list.length - 5)));
        const slice = list.slice(start, start + 5).map((item, idx) => ({
          rank: Number(item.rank || start + idx + 1),
          name: item.fullName || item.name || "O'quvchi",
          crystals: Number(item.totalCrystals ?? item.crystals ?? item.points ?? item.coins ?? 0),
          isMe: Boolean(item.isCurrentUser || item.isMe),
        }));
        setRankingRows(slice);

        const me = slice.find((r) => r.isMe);
        const tenth = list[9] || list[list.length - 1];
        if (me && tenth && me.rank > 10) {
          const target = Math.max(1, Number(tenth.totalCrystals ?? tenth.crystals ?? tenth.points ?? 1));
          const gap = Math.max(0, target - me.crystals + 1);
          setTop10Remaining(gap);
          setTop10ProgressPct(Math.max(0, Math.min(96, Math.round((me.crystals / target) * 100))));
        } else if (me) {
          setTop10Remaining(0);
          setTop10ProgressPct(100);
        } else {
          setTop10Remaining(0);
          setTop10ProgressPct(0);
        }
      })
      .catch(() => {
        if (!active) return;
        setRankingRows([]);
        setRankingError(true);
        setTop10Remaining(0);
        setTop10ProgressPct(0);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleRankingClick = () => {
    if (onViewRanking) {
      onViewRanking();
    } else {
      navigate('/student/ranking');
    }
  };

  return (
    <div
      className="max-w-xl mx-auto student-card p-5 sm:p-7 space-y-6"
      data-testid="exercise-result-ranking-modal"
    >
      {/* Top Celebration Header */}
      <div className="text-center space-y-2">
        <div className="w-16 h-16 rounded-2xl mx-auto flex items-center justify-center bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
          <Trophy size={30} strokeWidth={1.8} />
        </div>
        <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.08em] text-emerald-500">
          <span>Mashq yakunlandi</span>
        </div>
        <h2
          className="text-xl sm:text-2xl font-extrabold tracking-[-0.02em]"
          style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
        >
          {title}
        </h2>
        {rankDelta > 0 && (
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/14 text-emerald-500 border border-emerald-500/30 text-xs font-extrabold">
            <ArrowUp size={14} strokeWidth={2.5} />
            <span>+{rankDelta} pog&apos;ona ko&apos;tarildingiz!</span>
          </div>
        )}
      </div>

      {/* 3 Core Stat Cards */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
        <div className="student-card-soft p-3 text-center">
          <div className="inline-flex items-center justify-center gap-1 text-[11px] font-bold text-[var(--st-text-muted)]">
            <Target size={13} className="text-emerald-500" />
            <span>Aniqlik</span>
          </div>
          <div className="text-lg sm:text-xl font-extrabold tabular-nums mt-1 text-emerald-500">
            {accuracyPct}%
          </div>
        </div>

        <div className="student-card-soft p-3 text-center">
          <div className="inline-flex items-center justify-center gap-1 text-[11px] font-bold text-[var(--st-text-muted)]">
            <Clock size={13} className="text-blue-500" />
            <span>Vaqt</span>
          </div>
          <div className="text-lg sm:text-xl font-extrabold tabular-nums mt-1">
            {formatDuration(elapsedSec)}
          </div>
        </div>

        <div className="student-card-soft p-3 text-center">
          <div className="text-[11px] font-bold text-[var(--st-text-muted)]">To&apos;g&apos;ri</div>
          <div className="text-lg sm:text-xl font-extrabold tabular-nums mt-1">
            {correctCount}/{totalCount}
          </div>
        </div>
      </div>

      {/* Earned Rewards Strip */}
      <div className="grid grid-cols-2 gap-3">
        <div className="student-card-soft px-4 py-3 flex items-center justify-center gap-2 text-sm font-extrabold tabular-nums">
          <Gem size={17} className="text-sky-500 shrink-0" />
          <span>+{crystalsEarned} Kristall</span>
        </div>
        <div className="student-card-soft px-4 py-3 flex items-center justify-center gap-2 text-sm font-extrabold tabular-nums">
          <Coins size={17} className="text-amber-500 shrink-0" />
          <span>+{coinsEarned} Tanga</span>
        </div>
      </div>

      {/* Live 5-Row Ranking Window with SIZ Highlight */}
      <div className="student-card-soft p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold uppercase tracking-[0.06em] text-[var(--st-text-muted)]">
            Jonli reyting oynasi
          </span>
          <button
            type="button"
            onClick={handleRankingClick}
            className="text-xs font-extrabold text-[var(--st-blue)] inline-flex items-center gap-1 hover:underline"
          >
            <span>Reytingni ko&apos;rish</span>
            <ArrowRight size={13} strokeWidth={2.3} />
          </button>
        </div>

        {rankingRows.length === 0 ? (
          <div className="py-3 text-center text-xs text-[var(--st-text-muted)]">
            {rankingError
              ? "Reytingni yuklab bo'lmadi."
              : "Reyting ma'lumotlari hozircha mavjud emas."}
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              {rankingRows.map((row) => (
                <div
                  key={`${row.rank}-${row.name}`}
                  className={`flex items-center justify-between gap-3 px-3 py-2 rounded-xl border text-xs sm:text-sm ${
                    row.isMe
                      ? 'border-[var(--st-blue)] bg-[var(--st-blue-soft)] font-extrabold'
                      : 'border-transparent bg-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-6 text-center font-extrabold tabular-nums text-[var(--st-text-muted)]">
                      #{row.rank}
                    </span>
                    <span className="truncate">{row.name}</span>
                    {row.isMe && (
                      <span className="px-2 py-0.5 rounded-md bg-[var(--st-blue)] text-white text-[10px] font-extrabold tracking-wide shrink-0">
                        SIZ
                      </span>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 font-bold tabular-nums shrink-0">
                    <Gem size={13} className="text-sky-500" />
                    <span>{row.crystals}</span>
                  </span>
                </div>
              ))}
            </div>

            {rankingRows.some((r) => r.isMe) && (
              <div className="pt-2 border-t border-[var(--st-border)] space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span className="text-[var(--st-text-muted)]">
                    {top10Remaining > 0
                      ? `Top 10 ga kirish uchun yana ${top10Remaining} kristall`
                      : 'Siz Top 10 peshqadamlar safidasiz!'}
                  </span>
                  <span className="tabular-nums text-[var(--st-blue)]">{top10ProgressPct}%</span>
                </div>
                <div className="h-2 rounded-full overflow-hidden bg-slate-500/20">
                  <div
                    className="h-full rounded-full bg-[var(--st-blue)] transition-[width] duration-500"
                    style={{ width: `${top10ProgressPct}%` }}
                  />
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Tactile CTAs */}
      <div className="flex flex-col sm:flex-row items-center gap-2.5">
        <TactileButton
          variant="primary"
          size="lg"
          fullWidth
          onClick={onPrimaryAction}
          data-testid="result-modal-primary-btn"
        >
          <span>{primaryCtaLabel}</span>
          <ArrowRight size={16} strokeWidth={2.2} />
        </TactileButton>
        <TactileButton
          variant="ghost"
          size="lg"
          fullWidth
          onClick={handleRankingClick}
        >
          <span>Reytingni ko&apos;rish &gt;</span>
        </TactileButton>
      </div>
    </div>
  );
}
