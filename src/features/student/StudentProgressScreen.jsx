import React, { useEffect, useState } from 'react';
import { CheckCircle2, Coins, Trophy, Calendar } from 'lucide-react';
import studentApi from '../../services/studentApi';
import { useTheme } from '../../shared/hooks/useTheme';

const ATT_BADGE = {
  present: { label: 'Kelgan', cls: 'bg-emerald-500/15 text-emerald-500' },
  late: { label: 'Kechikkan', cls: 'bg-sky-500/15 text-sky-500' },
  excused: { label: 'Sababli', cls: 'bg-amber-500/15 text-amber-500' },
  absent: { label: 'Besabab', cls: 'bg-rose-500/15 text-rose-500' },
};

export default function StudentProgressScreen() {
  const { isDark } = useTheme();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    studentApi
      .getProgress()
      .then((res) => {
        if (alive) setData(res);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const cardClass = isDark
    ? 'bg-[#0E1525] border-white/[0.08] text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';
  const subBg = isDark ? 'bg-[#060A14] border-white/[0.08]' : 'bg-slate-50 border-slate-200';

  const summary = data?.summary || {};
  const history = Array.isArray(data?.attendanceHistory) ? data.attendanceHistory : [];
  const coins = Array.isArray(data?.coinsHistory) ? data.coinsHistory : [];
  const leaderboard = Array.isArray(data?.leaderboard) ? data.leaderboard : [];

  return (
    <div className="space-y-6" data-testid="student-progress-screen">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">Natijalar va Davomat</h1>
        <p className={`text-sm mt-0.5 ${muted}`}>
          Davomat tarixi, Reception izohlari, coinlar va guruh reytingi
        </p>
      </div>

      {loading ? (
        <div className={`rounded-2xl border p-10 text-center text-sm ${cardClass} ${muted}`}>
          Yuklanmoqda...
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3">
            <div className={`rounded-2xl border p-4 ${cardClass}`}>
              <CheckCircle2 size={18} className="text-emerald-500" />
              <div className="mt-2 text-2xl font-bold tabular-nums">
                {summary.attendancePct !== null && summary.attendancePct !== undefined
                  ? `${summary.attendancePct}%`
                  : '—'}
              </div>
              <div className={`text-xs ${muted}`}>
                {summary.attendancePct !== null && summary.attendancePct !== undefined
                  ? 'Umumiy davomat'
                  : 'Belgilanmagan'}
              </div>
            </div>
            <div className={`rounded-2xl border p-4 ${cardClass}`}>
              <Coins size={18} className="text-amber-500" />
              <div className="mt-2 text-2xl font-bold tabular-nums">{summary.totalCoins ?? 0}</div>
              <div className={`text-xs ${muted}`}>Jami coinlar</div>
            </div>
            <div className={`rounded-2xl border p-4 ${cardClass}`}>
              <Trophy size={18} className="text-blue-500" />
              <div className="mt-2 text-2xl font-bold tabular-nums">
                #{summary.myRank ?? 1} / {summary.groupSize ?? 1}
              </div>
              <div className={`text-xs ${muted}`}>Guruh reytingi</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Attendance history */}
            <section className={`lg:col-span-7 rounded-2xl border p-5 ${cardClass}`}>
              <div className="flex items-center gap-2 mb-3.5">
                <Calendar size={16} className="text-blue-500" />
                <h2 className="text-base font-semibold">Davomat tarixi</h2>
              </div>

              {history.length === 0 ? (
                <p className={`text-xs ${muted}`}>Davomat yozuvlari hali shakllanmagan.</p>
              ) : (
                <div className="space-y-2">
                  {history.slice(0, 20).map((row) => {
                    const st = ATT_BADGE[row.status] || ATT_BADGE.present;
                    return (
                      <div
                        key={row.id}
                        className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 ${subBg}`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold tabular-nums">
                            {row.date} · {row.groupCode}
                          </div>
                          {row.comment && (
                            <div className={`text-xs mt-0.5 truncate ${muted}`}>{row.comment}</div>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {row.score !== null && row.score !== undefined && (
                            <span className="text-xs font-semibold tabular-nums">{row.score} ball</span>
                          )}
                          <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${st.cls}`}>
                            {st.label}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Leaderboard + Coins */}
            <div className="lg:col-span-5 space-y-4">
              <section className={`rounded-2xl border p-5 ${cardClass}`}>
                <h2 className="text-base font-semibold mb-3">Guruh reytingi</h2>
                {leaderboard.length === 0 ? (
                  <p className={`text-xs ${muted}`}>Reyting hali mavjud emas.</p>
                ) : (
                  <div className="space-y-2">
                    {leaderboard.slice(0, 10).map((item) => (
                      <div
                        key={item.studentId}
                        className={`rounded-xl border px-3 py-2 flex items-center justify-between text-xs ${
                          item.isMe
                            ? isDark
                              ? 'bg-blue-500/15 border-blue-500/40 font-semibold'
                              : 'bg-blue-50 border-blue-300 font-semibold'
                            : subBg
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 text-center font-bold tabular-nums">#{item.rank}</span>
                          <span className="truncate">{item.name}</span>
                        </div>
                        <span className="font-semibold tabular-nums">{item.ratingPct}%</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className={`rounded-2xl border p-5 ${cardClass}`}>
                <h2 className="text-base font-semibold mb-3">Coinlar tarixi</h2>
                {coins.length === 0 ? (
                  <p className={`text-xs ${muted}`}>Hozircha coin yozuvlari yo&apos;q.</p>
                ) : (
                  <div className="space-y-2">
                    {coins.slice(0, 8).map((c) => (
                      <div
                        key={c.id}
                        className={`rounded-xl border px-3 py-2 flex items-center justify-between text-xs ${subBg}`}
                      >
                        <span className="truncate">{c.reason}</span>
                        <span className="font-bold text-amber-500 tabular-nums">
                          {c.amount >= 0 ? `+${c.amount}` : c.amount}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
