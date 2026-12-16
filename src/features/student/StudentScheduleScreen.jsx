import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Headphones,
  MapPin,
  Sparkles,
  CalendarDays,
} from 'lucide-react';
import studentApi from '../../services/studentApi';
import { TactileButton } from './components/StudentPrimitives';
import { useTheme } from '../../shared/hooks/useTheme';

const WEEKDAY_SHORT_UZ = ['DU', 'SE', 'CH', 'PA', 'JU', 'SH', 'YA'];
const WEEKDAY_FULL_UZ = [
  'Yakshanba',
  'Dushanba',
  'Seshanba',
  'Chorshanba',
  'Payshanba',
  'Juma',
  'Shanba',
];
const MONTH_UZ = [
  'yanvar',
  'fevral',
  'mart',
  'aprel',
  'may',
  'iyun',
  'iyul',
  'avgust',
  'sentabr',
  'oktabr',
  'noyabr',
  'dekabr',
];

const HOURS = Array.from({ length: 14 }, (_, i) => i + 8); // 08:00 -> 21:00

function toIsoDate(d) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseIsoDate(iso) {
  const [y, m, d] = String(iso || '')
    .split('-')
    .map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d);
}

function addDaysIso(iso, delta) {
  const d = parseIsoDate(iso);
  d.setDate(d.getDate() + delta);
  return toIsoDate(d);
}

function getMondayOfWeek(iso) {
  const d = parseIsoDate(iso);
  const dow = d.getDay(); // 0=Sun..6=Sat
  const diff = dow === 0 ? -6 : 1 - dow;
  d.setDate(d.getDate() + diff);
  return d;
}

function formatUzbekHeading(iso) {
  const d = parseIsoDate(iso);
  return `${WEEKDAY_FULL_UZ[d.getDay()]}, ${d.getDate()}-${MONTH_UZ[d.getMonth()]}`;
}

function mapLegacyScheduleToCalendarItems(legacyRes, weekDates) {
  const result = [];
  const weekly = Array.isArray(legacyRes?.weeklyMainLessons) ? legacyRes.weeklyMainLessons : [];
  const dayNameToIndex = {
    Dushanba: 0,
    Seshanba: 1,
    Chorshanba: 2,
    Payshanba: 3,
    Juma: 4,
    Shanba: 5,
    Yakshanba: 6,
  };
  for (const block of weekly) {
    const idx = dayNameToIndex[block.day];
    if (idx === undefined || !weekDates[idx]) continue;
    for (const lesson of block.lessons || []) {
      result.push({
        id: `legacy-${block.day}-${lesson.groupId}`,
        date: weekDates[idx].iso,
        startTime: String(lesson.startTime || '15:00').slice(0, 5),
        endTime: String(lesson.endTime || '16:30').slice(0, 5),
        title: `${lesson.groupCode || 'Asosiy dars'}`,
        subtitle: lesson.teacherName || 'Asosiy ustoz',
        kind: 'lesson',
        status: 'lesson',
        room: lesson.roomNumber || 'Asosiy xona',
      });
    }
  }
  const support = Array.isArray(legacyRes?.supportSessions) ? legacyRes.supportSessions : [];
  for (const s of support) {
    if (!s.slotDate) continue;
    result.push({
      id: `legacy-sup-${s.id}`,
      date: String(s.slotDate).slice(0, 10),
      startTime: String(s.slotTime || '17:00').slice(0, 5),
      endTime: String(s.slotTime || '17:45').slice(0, 5),
      title: `Support dars: ${s.weakTopic || "Qo'shimcha mashg'ulot"}`,
      subtitle: s.supportTeacherName || 'Support ustoz',
      kind: 'support',
      status: s.status === 'completed' ? 'lesson' : 'pending',
      room: s.roomNumber || 'Support xona',
    });
  }
  return result;
}

export default function StudentScheduleScreen() {
  const { isDark } = useTheme();
  const navigate = useNavigate();

  const todayIso = useMemo(() => toIsoDate(new Date()), []);
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [view, setView] = useState('day'); // 'day' | 'week' | 'month'
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeItem, setActiveItem] = useState(null);

  const weekDates = useMemo(() => {
    const mon = getMondayOfWeek(selectedDate);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(mon);
      d.setDate(mon.getDate() + i);
      return {
        iso: toIsoDate(d),
        short: WEEKDAY_SHORT_UZ[i],
        dayNum: d.getDate(),
      };
    });
  }, [selectedDate]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const mon = getMondayOfWeek(selectedDate);
    const weekForFetch = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(mon);
      d.setDate(mon.getDate() + i);
      return { iso: toIsoDate(d) };
    });
    studentApi
      .getCalendar({ date: selectedDate, view })
      .then((res) => {
        if (!alive) return null;
        if (Array.isArray(res?.items)) {
          setItems(res.items);
          return null;
        }
        return studentApi
          .getSchedule()
          .then((legacy) => {
            if (alive) setItems(mapLegacyScheduleToCalendarItems(legacy, weekForFetch));
          })
          .catch(() => {
            if (alive) setItems([]);
          });
      })
      .catch(() => {
        return studentApi
          .getSchedule()
          .then((legacy) => {
            if (alive) setItems(mapLegacyScheduleToCalendarItems(legacy, weekForFetch));
          })
          .catch(() => {
            if (alive) setItems([]);
          });
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [selectedDate, view]);

  const dayItems = useMemo(
    () => items.filter((item) => item.date === selectedDate),
    [items, selectedDate]
  );

  const monthCells = useMemo(() => {
    const base = parseIsoDate(selectedDate);
    const first = new Date(base.getFullYear(), base.getMonth(), 1);
    const startDow = first.getDay() === 0 ? 6 : first.getDay() - 1; // 0=Mon..6=Sun
    const gridStart = new Date(first);
    gridStart.setDate(first.getDate() - startDow);
    return Array.from({ length: 35 }, (_, i) => {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      const iso = toIsoDate(d);
      return {
        iso,
        dayNum: d.getDate(),
        inMonth: d.getMonth() === base.getMonth(),
        count: items.filter((it) => it.date === iso).length,
      };
    });
  }, [selectedDate, items]);

  const handleStep = (dir) => {
    const delta = view === 'month' ? dir * 28 : view === 'week' ? dir * 7 : dir;
    setSelectedDate((prev) => addDaysIso(prev, delta));
  };

  const cardClass = isDark
    ? 'bg-[#0E1525] border-white/[0.08] text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const softBg = isDark
    ? 'bg-[#0B1220] border-white/[0.08]'
    : 'bg-slate-50 border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  const statusTone = (status) => {
    if (status === 'starting_soon') {
      return isDark
        ? 'border-emerald-500/45 bg-emerald-500/14 text-emerald-300'
        : 'border-emerald-300 bg-emerald-50 text-emerald-800';
    }
    if (status === 'pending') {
      return isDark
        ? 'border-amber-500/45 bg-amber-500/14 text-amber-300'
        : 'border-amber-300 bg-amber-50 text-amber-800';
    }
    return isDark
      ? 'border-[#2563EB]/45 bg-[#2563EB]/16 text-blue-200'
      : 'border-blue-200 bg-blue-50 text-blue-900';
  };

  return (
    <div className="space-y-5" data-testid="student-schedule-screen">
      {/* Header Row: Kalendar + < Bugun > + Date + Kun | Hafta | Oy */}
      <div className="flex flex-col gap-3">
        <h1
          className="text-xl sm:text-2xl font-extrabold tracking-[-0.025em]"
          style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
        >
          Kalendar
        </h1>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <div className={`inline-flex items-center rounded-xl border p-0.5 ${cardClass}`}>
              <button
                type="button"
                onClick={() => handleStep(-1)}
                aria-label="Oldingi"
                className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-current/5"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(todayIso)}
                className="h-8 px-3 rounded-lg text-xs font-bold hover:bg-current/5"
              >
                Bugun
              </button>
              <button
                type="button"
                onClick={() => handleStep(1)}
                aria-label="Keyingi"
                className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-current/5"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            <div className="text-sm sm:text-base font-bold tracking-tight pl-1">
              {formatUzbekHeading(selectedDate)}
            </div>
          </div>

          {/* Kun | Hafta | Oy Segmented Control */}
          <div
            role="tablist"
            aria-label="Kalendar ko'rinishi"
            className={`inline-flex items-center rounded-xl border p-1 ${cardClass}`}
          >
            {[
              { id: 'day', label: 'Kun' },
              { id: 'week', label: 'Hafta' },
              { id: 'month', label: 'Oy' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={view === tab.id}
                onClick={() => setView(tab.id)}
                className={`h-8 px-3.5 rounded-lg text-xs font-bold transition-colors ${
                  view === tab.id ? 'bg-[#2563EB] text-white' : muted
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 7-Day Horizontal Strip (DU .. YA) */}
      <div className="grid grid-cols-7 gap-1.5 sm:gap-2" data-testid="calendar-week-strip">
        {weekDates.map((d) => {
          const isSelected = d.iso === selectedDate;
          const isToday = d.iso === todayIso;
          const count = items.filter((it) => it.date === d.iso).length;
          return (
            <button
              key={d.iso}
              type="button"
              onClick={() => setSelectedDate(d.iso)}
              className={`rounded-2xl py-2.5 sm:py-3 px-1 flex flex-col items-center justify-center gap-1 border transition-all ${
                isSelected
                  ? 'bg-[#2563EB] border-[#1D4ED8] border-b-[3px] text-white'
                  : `${cardClass} hover:border-[#2563EB]/40`
              }`}
            >
              <span
                className={`text-[10px] font-bold tracking-wider ${
                  isSelected ? 'text-blue-100' : muted
                }`}
              >
                {d.short}
              </span>
              <span className="text-sm sm:text-base font-extrabold tabular-nums">{d.dayNum}</span>
              <div className="h-1.5 flex items-center gap-1">
                {count > 0 && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isSelected ? 'bg-white' : 'bg-[#2563EB]'
                    }`}
                  />
                )}
                {isToday && count === 0 && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isSelected ? 'bg-white/70' : 'bg-emerald-500'
                    }`}
                  />
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Empty-Day Support Booking Callout Banner */}
      {!loading && view === 'day' && dayItems.length === 0 && (
        <section
          className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${cardClass}`}
          data-testid="calendar-empty-banner"
        >
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#2563EB]/12 text-[#2563EB] flex items-center justify-center shrink-0">
              <Headphones size={18} strokeWidth={1.75} />
            </div>
            <p className={`text-xs sm:text-sm font-medium ${muted}`}>
              Bu kunda darsingiz yo&apos;q. Support dars band qiling, u shu yerda paydo bo&apos;ladi.
            </p>
          </div>
          <TactileButton
            variant="primary"
            size="sm"
            onClick={() => navigate('/student/support')}
            data-testid="calendar-book-support-btn"
          >
            Support dars band qilish
          </TactileButton>
        </section>
      )}

      {/* Main Calendar Canvas */}
      {loading ? (
        <div className={`rounded-2xl border p-10 text-center text-sm ${cardClass} ${muted}`}>
          Kalendar yuklanmoqda...
        </div>
      ) : view === 'day' ? (
        <section className={`rounded-2xl border overflow-hidden ${cardClass}`}>
          <div className="max-h-[520px] overflow-y-auto divide-y divide-current/8">
            {HOURS.map((hour) => {
              const hourLabel = `${String(hour).padStart(2, '0')}:00`;
              const slotItems = dayItems.filter((it) => {
                const parsedH = parseInt(String(it.startTime || '08:00').slice(0, 2), 10);
                return parsedH === hour;
              });
              return (
                <div key={hour} className="grid grid-cols-[64px_1fr] min-h-[54px]">
                  <div
                    className={`px-3 py-2.5 text-[11px] font-semibold tabular-nums border-r border-current/8 ${muted}`}
                  >
                    {hourLabel}
                  </div>
                  <div className="p-2 flex flex-col gap-1.5">
                    {slotItems.map((it) => (
                      <button
                        key={it.id}
                        type="button"
                        onClick={() => setActiveItem(it)}
                        className={`w-full text-left rounded-xl border px-3.5 py-2.5 transition-all hover:opacity-95 ${statusTone(
                          it.status
                        )}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs sm:text-sm font-bold truncate">{it.title}</span>
                          <span className="text-[11px] font-bold tabular-nums shrink-0 inline-flex items-center gap-1">
                            <Clock size={11} />
                            {it.startTime}
                            {it.endTime && it.endTime !== it.startTime ? `–${it.endTime}` : ''}
                          </span>
                        </div>
                        <div className="text-[11px] opacity-85 mt-0.5 flex items-center gap-2">
                          <span>{it.subtitle}</span>
                          {it.room && (
                            <span className="inline-flex items-center gap-0.5">
                              · <MapPin size={10} /> {it.room}
                            </span>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : view === 'week' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {weekDates.map((d) => {
            const list = items.filter((it) => it.date === d.iso);
            return (
              <section key={d.iso} className={`rounded-2xl border p-4 space-y-2.5 ${cardClass}`}>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold">
                    {d.short} · {d.dayNum}
                  </span>
                  {d.iso === todayIso && (
                    <span className="px-2 py-0.5 rounded-md bg-[#2563EB]/15 text-[#2563EB] text-[10px] font-bold">
                      Bugun
                    </span>
                  )}
                </div>
                {list.length === 0 ? (
                  <div className={`rounded-xl border p-3 text-center text-xs ${softBg} ${muted}`}>
                    Dars yo&apos;q
                  </div>
                ) : (
                  list.map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => setActiveItem(it)}
                      className={`w-full text-left rounded-xl border p-2.5 ${statusTone(it.status)}`}
                    >
                      <div className="text-xs font-bold truncate">{it.title}</div>
                      <div className="text-[11px] tabular-nums opacity-85 mt-0.5">
                        {it.startTime} · {it.room}
                      </div>
                    </button>
                  ))
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <section className={`rounded-2xl border p-3 sm:p-4 ${cardClass}`}>
          <div className="grid grid-cols-7 gap-1 mb-2">
            {WEEKDAY_SHORT_UZ.map((lbl) => (
              <div key={lbl} className={`text-center text-[10px] font-bold py-1 ${muted}`}>
                {lbl}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {monthCells.map((cell) => {
              const isSelected = cell.iso === selectedDate;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => {
                    setSelectedDate(cell.iso);
                    setView('day');
                  }}
                  className={`min-h-[52px] rounded-xl border p-1.5 flex flex-col items-center justify-between transition-colors ${
                    isSelected
                      ? 'bg-[#2563EB] border-[#2563EB] text-white'
                      : cell.inMonth
                        ? `${softBg} hover:border-[#2563EB]/50`
                        : 'border-transparent opacity-40'
                  }`}
                >
                  <span className="text-xs font-bold tabular-nums">{cell.dayNum}</span>
                  {cell.count > 0 && (
                    <span
                      className={`text-[10px] font-extrabold px-1.5 rounded-full ${
                        isSelected
                          ? 'bg-white/20 text-white'
                          : 'bg-[#2563EB]/15 text-[#2563EB]'
                      }`}
                    >
                      {cell.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Active Event Detail Card */}
      {activeItem && (
        <section className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${cardClass}`}>
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-bold text-[#2563EB]">
              <CalendarDays size={14} />
              <span>{activeItem.date}</span>
              <span>·</span>
              <span>
                {activeItem.startTime}
                {activeItem.endTime && activeItem.endTime !== activeItem.startTime
                  ? `–${activeItem.endTime}`
                  : ''}
              </span>
            </div>
            <div className="text-sm font-bold">{activeItem.title}</div>
            <div className={`text-xs ${muted}`}>
              {activeItem.subtitle} · {activeItem.room}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveItem(null)}
            className={`h-8 px-3 rounded-lg border text-xs font-semibold ${softBg}`}
          >
            Yopish
          </button>
        </section>
      )}

      {/* Bottom Status Legend */}
      <footer className={`flex flex-wrap items-center justify-between gap-3 pt-1 text-xs ${muted}`}>
        <div className="flex items-center gap-4 flex-wrap">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-[#2563EB]" />
            <span>Dars</span>
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
            <span>Hozir boshlanadi</span>
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
            <span>Kutilmoqda</span>
          </span>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px]">
          <Sparkles size={12} className="text-[#2563EB]" />
          <span>Tafsilotlar uchun darsni bosing</span>
        </span>
      </footer>
    </div>
  );
}
