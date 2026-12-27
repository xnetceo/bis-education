import React, { useEffect, useMemo, useState } from 'react';
import { Trophy, Gem, Star, Flame, Medal, Clock, Zap } from 'lucide-react';
import { studentApi } from '../../services/studentApi';
import { useTheme } from '../../shared/hooks/useTheme';

const SCOPES = [
  { id: 'group', label: 'Guruh' },
  { id: 'center', label: 'Markaz' },
  { id: 'global', label: 'Umumiy' },
];

function computeWeeklySprintCountdown() {
  const now = new Date();
  const daysUntilSunday = (7 - now.getDay()) % 7;
  const end = new Date(now);
  end.setDate(now.getDate() + (daysUntilSunday === 0 ? 0 : daysUntilSunday));
  end.setHours(23, 59, 59, 999);
  const diffSec = Math.max(0, Math.floor((end.getTime() - now.getTime()) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  return `${days} kun ${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function StudentRankingScreen() {
  const { isDark } = useTheme();
  const [scope, setScope] = useState('group');
  const [metric, setMetric] = useState('crystals');
  const [rows, setRows] = useState([]);
  const [serverMyRank, setServerMyRank] = useState(null);
  const [loading, setLoading] = useState(true);
  const [countdown, setCountdown] = useState(() => computeWeeklySprintCountdown());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCountdown(computeWeeklySprintCountdown());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const apiScope = scope === 'global' ? 'overall' : scope;
    studentApi
      .getRanking({ scope: apiScope, metric })
      .then((res) => {
        if (!active) return;
        const rawList = Array.isArray(res?.entries)
          ? res.entries
          : Array.isArray(res?.items)
            ? res.items
            : [];
        const normalized = rawList.map((r, idx) => ({
          id: r.studentId || r.id || `r-${idx}`,
          name: r.fullName || r.name || "O'quvchi",
          group: r.groupCode || r.group || '',
          coins: Number(r.totalCoins ?? r.coins ?? 0),
          crystals: Number(r.totalCrystals ?? r.crystals ?? 0),
          stars: Number(r.totalStars ?? r.stars ?? 0),
          streak: Number(r.streakDays ?? r.streak ?? 0),
          isMe: Boolean(r.isCurrentUser || r.isMe),
        }));
        setRows(normalized);
        setServerMyRank(typeof res?.myRank === 'number' && res.myRank > 0 ? res.myRank : null);
      })
      .catch(() => {
        if (!active) return;
        setRows([]);
        setServerMyRank(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [scope, metric]);

  const sortedRows = useMemo(() => {
    return [...rows].sort((a, b) => Number(b[metric] || 0) - Number(a[metric] || 0));
  }, [rows, metric]);

  const myIndex = sortedRows.findIndex((r) => r.isMe);
  const myRank = serverMyRank || (myIndex >= 0 ? myIndex + 1 : 0);
  const myScore = myIndex >= 0 ? Number(sortedRows[myIndex][metric] || 0) : 0;
  const top10Threshold =
    sortedRows.length >= 10
      ? Number(sortedRows[9][metric] || 0)
      : Number(sortedRows[0]?.[metric] || 100);
  const top10Remaining =
    myRank === 0 ? 0 : myRank <= 10 ? 0 : Math.max(1, top10Threshold - myScore + 1);
  const top10Pct =
    myRank === 0
      ? 0
      : myRank <= 10
        ? 100
        : Math.max(0, Math.min(96, Math.round((myScore / Math.max(1, top10Threshold)) * 100)));

  const top3 = sortedRows.slice(0, 3);
  const podiumOrder = [top3[1], top3[0], top3[2]].filter(Boolean);

  const cardBg = isDark ? 'bg-[#0E1525] border-white/[0.08]' : 'bg-white border-slate-200';
  const softBg = isDark ? 'bg-[#0B1220] border-white/[0.08]' : 'bg-slate-50 border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  return (
    <div className="space-y-6" data-testid="student-ranking-screen">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1
            className="text-xl sm:text-2xl font-extrabold tracking-[-0.025em]"
            style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
          >
            Reyting
          </h1>
          <p className={`text-sm mt-0.5 ${muted}`}>
            Eng faol o&apos;quvchilar jadvali · haftalik kristall va yulduzlar
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className={`inline-flex rounded-xl border p-1 ${cardBg}`}>
            {SCOPES.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setScope(s.id)}
                className={`h-8 px-3 rounded-lg text-xs font-bold transition-colors ${
                  scope === s.id ? 'bg-[#2563EB] text-white' : muted
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className={`inline-flex rounded-xl border p-1 ${cardBg}`}>
            <button
              type="button"
              onClick={() => setMetric('crystals')}
              className={`h-8 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1 ${
                metric === 'crystals' ? 'bg-[#2563EB] text-white' : muted
              }`}
            >
              <Gem size={13} />
              <span>Kristall</span>
            </button>
            <button
              type="button"
              onClick={() => setMetric('stars')}
              className={`h-8 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1 ${
                metric === 'stars' ? 'bg-[#2563EB] text-white' : muted
              }`}
            >
              <Star size={13} />
              <span>Yulduz</span>
            </button>
          </div>
        </div>
      </div>

      {/* Final Sprint Banner + Live Countdown + Top-10 Meter */}
      <section
        className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${cardBg}`}
        data-testid="ranking-final-sprint-banner"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/14 text-amber-500 border border-amber-500/30 flex items-center justify-center shrink-0">
              <Zap size={18} strokeWidth={2} />
            </div>
            <div>
              <div className="text-sm sm:text-base font-extrabold tracking-tight">
                Final sprint!
              </div>
              <div className={`text-xs ${muted}`}>
                Haftalik liga yakunlanishiga qolgan vaqt
              </div>
            </div>
          </div>

          <div
            className={`px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-extrabold tabular-nums inline-flex items-center gap-2 ${softBg}`}
          >
            <Clock size={14} className="text-[#2563EB]" />
            <span>{countdown}</span>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className={muted}>
              {myRank === 0
                ? "Reytingda hali o'rin belgilanmagan"
                : top10Remaining === 0
                  ? `Siz hozir #${myRank} o'rindasiz — Top 10 peshqadamlar safidasiz!`
                  : `Top 10 ga kirish uchun yana ${top10Remaining} ${
                      metric === 'crystals' ? 'kristall' : 'yulduz'
                    } kerak`}
            </span>
            <span className="tabular-nums text-[#2563EB]">{top10Pct}%</span>
          </div>
          <div className={`h-2.5 rounded-full overflow-hidden ${isDark ? 'bg-white/10' : 'bg-slate-200/80'}`}>
            <div
              className="h-full rounded-full bg-[#2563EB] transition-[width] duration-500"
              style={{ width: `${top10Pct}%` }}
            />
          </div>
        </div>
      </section>

      {/* Top 3 Podium */}
      {podiumOrder.length > 0 && (
        <section className="grid grid-cols-3 gap-2.5 sm:gap-4 items-end pt-1">
          {podiumOrder.map((person) => {
            const rank = sortedRows.findIndex((r) => r.id === person.id) + 1;
            const isFirst = rank === 1;
            const medalTone =
              rank === 1
                ? 'text-amber-500 border-amber-500/35 bg-amber-500/10'
                : rank === 2
                  ? 'text-slate-400 border-slate-400/35 bg-slate-400/10'
                  : 'text-orange-500 border-orange-500/35 bg-orange-500/10';
            return (
              <div
                key={person.id}
                className={`rounded-2xl border p-3 sm:p-5 text-center flex flex-col items-center justify-between ${
                  isFirst ? 'min-h-[178px] border-amber-500/40' : 'min-h-[150px]'
                } ${cardBg}`}
              >
                <div
                  className={`w-9 h-9 rounded-full border flex items-center justify-center ${medalTone}`}
                >
                  {isFirst ? <Trophy size={17} /> : <Medal size={16} />}
                </div>
                <div className="mt-2 min-w-0 w-full">
                  <div className="text-xs sm:text-sm font-bold truncate">{person.name}</div>
                  <div className={`text-[11px] truncate ${muted}`}>{person.group}</div>
                </div>
                <div className="mt-2 text-sm sm:text-base font-extrabold tabular-nums inline-flex items-center gap-1">
                  {metric === 'crystals' ? (
                    <Gem size={14} className="text-sky-500" />
                  ) : (
                    <Star size={14} className="text-amber-500" />
                  )}
                  <span>{person[metric]}</span>
                </div>
                <div className={`text-[10px] font-bold mt-1 ${muted}`}>#{rank} o&apos;rin</div>
              </div>
            );
          })}
        </section>
      )}

      {/* Full Leaderboard Table */}
      <section className={`rounded-2xl border overflow-hidden ${cardBg}`}>
        <div className="px-4 py-3 border-b border-current/10 flex items-center justify-between text-xs font-bold">
          <span>Barcha ishtirokchilar</span>
          {loading && <span className={muted}>Yangilanmoqda...</span>}
        </div>
        <div className="divide-y divide-current/10">
          {!loading && sortedRows.length === 0 ? (
            <div className={`p-8 text-center text-sm ${muted}`}>
              Hozircha reyting ma&apos;lumotlari mavjud emas.
            </div>
          ) : sortedRows.map((person, idx) => {
            const rank = idx + 1;
            return (
              <div
                key={person.id}
                className={`px-4 py-3.5 flex items-center justify-between gap-3 ${
                  person.isMe
                    ? isDark
                      ? 'bg-[#2563EB]/14'
                      : 'bg-blue-50/90'
                    : ''
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-7 h-7 rounded-lg border text-xs font-bold tabular-nums flex items-center justify-center shrink-0 ${
                      person.isMe
                        ? 'bg-[#2563EB] border-[#2563EB] text-white'
                        : softBg
                    }`}
                  >
                    {rank}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-bold truncate flex items-center gap-2">
                      <span className="truncate">{person.name}</span>
                      {person.isMe && (
                        <span className="px-2 py-0.5 rounded-md bg-[#2563EB] text-white text-[10px] font-extrabold tracking-wide shrink-0">
                          SIZ
                        </span>
                      )}
                    </div>
                    <div className={`text-xs truncate ${muted}`}>{person.group}</div>
                  </div>
                </div>

                <div className="flex items-center gap-3 sm:gap-5 shrink-0 text-xs font-bold tabular-nums">
                  <span className={`hidden sm:inline-flex items-center gap-1 ${muted}`}>
                    <Flame size={13} className="text-orange-500" />
                    {person.streak} kun
                  </span>
                  <span className="inline-flex items-center gap-1 text-sm">
                    {metric === 'crystals' ? (
                      <Gem size={14} className="text-sky-500" />
                    ) : (
                      <Star size={14} className="text-amber-500" />
                    )}
                    {person[metric]}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
