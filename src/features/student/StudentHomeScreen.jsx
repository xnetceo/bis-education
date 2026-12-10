import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Coins,
  BookCheck,
  Clock,
  Headphones,
  CreditCard,
  ArrowRight,
  MapPin,
} from 'lucide-react';
import studentApi from '../../services/studentApi';
import { useTheme } from '../../shared/hooks/useTheme';

export default function StudentHomeScreen() {
  const { isDark } = useTheme();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    studentApi
      .getBootstrap()
      .then((res) => {
        if (alive) setData(res);
      })
      .catch((err) => {
        if (alive) setError(err?.message || "Bosh sahifani yuklab bo'lmadi.");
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

  if (loading) {
    return (
      <div className={`rounded-2xl border p-10 text-center text-sm ${cardClass} ${muted}`}>
        Yuklanmoqda...
      </div>
    );
  }

  const student = data?.student || {};
  const grp = data?.primaryGroup || null;
  const stats = data?.stats || {};
  const homeworks = Array.isArray(data?.pendingHomeworks) ? data.pendingHomeworks : [];
  const support = data?.upcomingSupport || null;
  const payment = data?.payment || {};

  return (
    <div className="space-y-5" data-testid="student-home-screen">
      {/* Greeting */}
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">
          Assalomu alaykum, {student.fullName || "O'quvchi"}
        </h1>
        <p className={`text-sm mt-0.5 ${muted}`}>
          {data?.weekdayUz ? `${data.weekdayUz}, ${data.today}` : 'Bugungi darslar va vazifalar'}
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-500 px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {/* Primary Group Card */}
      <section className={`rounded-2xl border p-5 ${cardClass}`}>
        {grp ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-md bg-blue-600 text-white text-xs font-bold">
                  {grp.groupCode}
                </span>
                <span className={`text-xs font-medium ${muted}`}>{grp.level}</span>
                {grp.isLiveNow && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-500 text-xs font-semibold">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    Dars boshlandi
                  </span>
                )}
              </div>
              <div className="mt-3 text-sm font-medium">
                Asosiy ustoz: <span className="font-semibold">{grp.mainTeacherName}</span>
              </div>
              <div className={`text-xs mt-1 ${muted}`}>
                Support ustoz: {grp.supportTeacherName}
              </div>
            </div>

            <div className={`rounded-xl border p-3.5 text-xs space-y-1.5 sm:min-w-[210px] ${subBg}`}>
              <div className="flex items-center gap-2 font-semibold">
                <Clock size={14} className="text-blue-500" />
                <span className="tabular-nums">
                  {grp.startTime} – {grp.endTime}
                </span>
              </div>
              <div className={`flex items-center gap-2 ${muted}`}>
                <MapPin size={14} />
                <span>Xona: {grp.roomNumber}</span>
              </div>
              <div className={muted}>{(grp.daysList || []).join(' · ')}</div>
            </div>
          </div>
        ) : (
          <div className="text-sm">Hozircha guruhga biriktirilmagansiz. Reception bilan bog&apos;laning.</div>
        )}
      </section>

      {/* 3 Compact Stats */}
      <div className="grid grid-cols-3 gap-3">
        {[
          {
            label: 'Davomat',
            value: `${stats.attendancePct ?? 100}%`,
            icon: CheckCircle2,
            tone: 'text-emerald-500',
          },
          {
            label: 'Coinlar',
            value: String(stats.coins ?? 0),
            icon: Coins,
            tone: 'text-amber-500',
          },
          {
            label: 'Kutilayotgan vazifa',
            value: String(stats.pendingHomeworkCount ?? 0),
            icon: BookCheck,
            tone: 'text-blue-500',
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className={`rounded-2xl border p-4 ${cardClass}`}>
              <Icon size={18} strokeWidth={1.75} className={item.tone} />
              <div className="mt-2.5 text-xl sm:text-2xl font-bold tabular-nums">{item.value}</div>
              <div className={`text-xs mt-0.5 leading-snug ${muted}`}>{item.label}</div>
            </div>
          );
        })}
      </div>

      {/* Pending Homework + Support + Payment */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Pending Homework Quick List */}
        <section className={`lg:col-span-7 rounded-2xl border p-5 ${cardClass}`}>
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-base font-semibold">Bugungi uyga vazifalar</h2>
            <Link
              to="/student/homework"
              className="text-xs font-semibold text-blue-500 inline-flex items-center gap-1"
            >
              <span>Barchasi</span>
              <ArrowRight size={13} />
            </Link>
          </div>

          {homeworks.length === 0 ? (
            <div className={`rounded-xl border p-6 text-center ${subBg}`}>
              <CheckCircle2 size={22} className="mx-auto text-emerald-500 mb-1.5" />
              <div className="text-sm font-semibold">Bajarilmagan vazifa yo&apos;q</div>
              <p className={`text-xs mt-1 ${muted}`}>Barakalla! Barcha topshiriqlar bajarilgan.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {homeworks.map((hw) => (
                <Link
                  key={hw.id}
                  to="/student/homework"
                  className={`block rounded-xl border p-3.5 transition-colors hover:border-blue-500/45 ${subBg}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{hw.title}</span>
                    <ArrowRight size={15} className={muted} />
                  </div>
                  <div className={`text-xs mt-1 ${muted}`}>
                    {hw.unitNumber ? `Unit ${hw.unitNumber} · ` : ''}
                    {hw.dueAt ? `Muddat: ${hw.dueAt.slice(0, 10)}` : 'Topshirish kutilmoqda'}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Upcoming Support + Tuition Status */}
        <div className="lg:col-span-5 space-y-4">
          <section className={`rounded-2xl border p-5 ${cardClass}`}>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Headphones size={16} className="text-blue-500" />
                <h2 className="text-sm font-semibold">Yaqin Support darsi</h2>
              </div>
              <Link to="/student/support" className="text-xs font-semibold text-blue-500">
                Yozilish
              </Link>
            </div>
            {support ? (
              <div className={`rounded-xl border p-3.5 text-xs space-y-1 ${subBg}`}>
                <div className="font-semibold text-sm">{support.weakTopic || "Qo'shimcha mashg'ulot"}</div>
                <div className={muted}>
                  {support.slotDate} · {support.slotTime} · {support.roomNumber}
                </div>
                <div className={muted}>Ustoz: {support.supportTeacherName}</div>
              </div>
            ) : (
              <p className={`text-xs ${muted}`}>
                Tushunmagan mavzungiz bormi? Support ustoz bilan qo&apos;shimcha darsga yoziling.
              </p>
            )}
          </section>

          <section className={`rounded-2xl border p-5 ${cardClass}`}>
            <div className="flex items-center gap-2 mb-3">
              <CreditCard size={16} className="text-blue-500" />
              <h2 className="text-sm font-semibold">To&apos;lov holati</h2>
            </div>
            <div className={`rounded-xl border p-3.5 flex items-center justify-between ${subBg}`}>
              <div>
                <div className="text-xs font-semibold">
                  {payment.debtAmountSom > 0 ? "Qarzdorlik mavjud" : "To'lov faol"}
                </div>
                <div className={`text-xs mt-0.5 tabular-nums ${muted}`}>
                  {payment.paidUntilDate
                    ? `${payment.paidUntilDate.slice(0, 10)} gacha`
                    : payment.monthlyPriceSom > 0
                      ? `Oylik: ${Number(payment.monthlyPriceSom).toLocaleString('uz-UZ')} so'm`
                      : 'Faol'}
                </div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold tabular-nums ${
                  payment.debtAmountSom > 0
                    ? 'bg-rose-500/15 text-rose-500'
                    : 'bg-emerald-500/15 text-emerald-500'
                }`}
              >
                {payment.debtAmountSom > 0
                  ? `${Number(payment.debtAmountSom).toLocaleString('uz-UZ')} so'm`
                  : "To'langan"}
              </span>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
