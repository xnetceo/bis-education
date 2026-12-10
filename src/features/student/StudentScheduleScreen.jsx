import React, { useEffect, useState } from 'react';
import { CalendarDays, Clock, MapPin, Headphones } from 'lucide-react';
import studentApi from '../../services/studentApi';
import { useTheme } from '../../shared/hooks/useTheme';

export default function StudentScheduleScreen() {
  const { isDark } = useTheme();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    studentApi
      .getSchedule()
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

  const weekly = Array.isArray(data?.weeklyMainLessons) ? data.weeklyMainLessons : [];
  const support = Array.isArray(data?.supportSessions) ? data.supportSessions : [];

  return (
    <div className="space-y-6" data-testid="student-schedule-screen">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em]">Dars jadvali</h1>
        <p className={`text-sm mt-0.5 ${muted}`}>
          Haftalik asosiy darslar va Support Teacher qo&apos;shimcha mashg&apos;ulotlari
        </p>
      </div>

      {loading ? (
        <div className={`rounded-2xl border p-10 text-center text-sm ${cardClass} ${muted}`}>
          Yuklanmoqda...
        </div>
      ) : (
        <>
          {/* Weekly Main Schedule */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {weekly.map((dayBlock) => {
              const isToday = dayBlock.day === data?.todayWeekdayUz;
              return (
                <section
                  key={dayBlock.day}
                  className={`rounded-2xl border p-4 ${cardClass} ${
                    isToday ? 'ring-1 ring-blue-500/60' : ''
                  }`}
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <CalendarDays size={15} className="text-blue-500" />
                      <h2 className="text-sm font-semibold">{dayBlock.day}</h2>
                    </div>
                    {isToday && (
                      <span className="px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-500 text-[11px] font-semibold">
                        Bugun
                      </span>
                    )}
                  </div>

                  {dayBlock.lessons.length === 0 ? (
                    <div className={`text-xs py-4 text-center rounded-xl border ${subBg} ${muted}`}>
                      Dars yo&apos;q
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {dayBlock.lessons.map((l) => (
                        <div key={`${dayBlock.day}_${l.groupId}`} className={`rounded-xl border p-3 ${subBg}`}>
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-semibold">{l.groupCode}</span>
                            <span className={`text-xs tabular-nums ${muted}`}>
                              <Clock size={11} className="inline mr-1" />
                              {l.startTime}–{l.endTime}
                            </span>
                          </div>
                          <div className={`text-xs mt-1 ${muted}`}>
                            {l.teacherName} · <MapPin size={11} className="inline" /> {l.roomNumber}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>

          {/* Support Sessions */}
          <section className={`rounded-2xl border p-5 ${cardClass}`}>
            <div className="flex items-center gap-2 mb-3.5">
              <Headphones size={16} className="text-blue-500" />
              <h2 className="text-base font-semibold">Belgilangan Support darslari</h2>
            </div>

            {support.length === 0 ? (
              <p className={`text-xs ${muted}`}>Hozircha belgilangan qo&apos;shimcha Support darsi yo&apos;q.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {support.map((s) => (
                  <div key={s.id} className={`rounded-xl border p-3.5 ${subBg}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{s.weakTopic || "Qo'shimcha dars"}</span>
                      <span className="px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-500 text-[11px] font-semibold">
                        {s.status === 'completed' ? 'Yakunlangan' : 'Belgilangan'}
                      </span>
                    </div>
                    <div className={`text-xs mt-1 ${muted}`}>
                      {s.slotDate} · {s.slotTime} · {s.roomNumber} · {s.supportTeacherName}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
