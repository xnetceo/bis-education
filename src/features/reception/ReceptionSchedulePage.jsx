import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import {
  Calendar,
  DoorOpen,
  Users,
  BookOpen,
  AlertTriangle,
  RefreshCw,
  MessageSquare,
  X,
  Loader2,
} from 'lucide-react';
import receptionApi from '../../services/receptionApi';
import { useToast } from '../../shared/hooks/useToast';

function todayIsoLocal() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const ATTENDANCE_LABELS = {
  present: { label: 'Keldi', color: 'var(--success)', bg: 'var(--success-soft)' },
  late: { label: 'Kechikdi', color: 'var(--warning)', bg: 'var(--warning-soft)' },
  excused: { label: 'Sababli', color: 'var(--accent-primary)', bg: 'var(--accent-soft)' },
  absent: { label: 'Kelmadi', color: 'var(--danger)', bg: 'var(--danger-soft)' },
};

const STATUS_LABELS = {
  live: { label: 'Hozir darsda', color: 'var(--success)', bg: 'var(--success-soft)' },
  upcoming: { label: 'Kutilmoqda', color: 'var(--text-secondary)', bg: 'var(--bg-secondary)' },
  finished: { label: 'Yakunlangan', color: 'var(--text-tertiary)', bg: 'var(--bg-secondary)' },
};

export default function ReceptionSchedulePage() {
  const navigate = useNavigate();
  const outlet = useOutletContext() || {};
  const { refreshTick = 0 } = outlet;
  const { toast } = useToast();

  const [selectedDate, setSelectedDate] = useState(todayIsoLocal);
  const [activeTab, setActiveTab] = useState('today');
  const [loading, setLoading] = useState(true);
  const [schedule, setSchedule] = useState({
    date: todayIsoLocal(),
    lessons: [],
    rooms: [],
    weeklyGrid: [],
  });
  const [selectedLesson, setSelectedLesson] = useState(null);

  const loadSchedule = useCallback(async () => {
    setLoading(true);
    try {
      const res = await receptionApi.getSchedule(selectedDate);
      setSchedule({
        date: res?.date || selectedDate,
        lessons: Array.isArray(res?.lessons) ? res.lessons : [],
        rooms: Array.isArray(res?.rooms) ? res.rooms : [],
        weeklyGrid: Array.isArray(res?.weeklyGrid) ? res.weeklyGrid : [],
      });
    } catch (err) {
      toast.error(err?.message || "Jadvalni yuklab bo'lmadi");
    } finally {
      setLoading(false);
    }
  }, [selectedDate, toast]);

  useEffect(() => {
    loadSchedule();
  }, [loadSchedule, refreshTick]);

  const liveCount = schedule.lessons.filter((l) => l.status === 'live').length;
  const freeRoomsCount = schedule.rooms.filter((r) => !r.isOccupiedNow).length;

  return (
    <div className="space-y-5" data-testid="reception-schedule-page">
      {/* Top toolbar */}
      <div
        className="rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-primary)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="inline-flex items-center gap-2 h-9 px-3 rounded-lg text-xs"
            style={{
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-primary)',
            }}
          >
            <Calendar size={14} strokeWidth={1.65} style={{ color: 'var(--text-tertiary)' }} />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value || todayIsoLocal())}
              className="bg-transparent outline-none text-xs tabular-nums"
              style={{ color: 'var(--text-primary)' }}
            />
          </div>

          {selectedDate !== todayIsoLocal() && (
            <button
              type="button"
              onClick={() => setSelectedDate(todayIsoLocal())}
              className="h-9 px-3 rounded-lg text-xs font-medium"
              style={{
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-primary)',
                color: 'var(--text-primary)',
              }}
            >
              Bugun
            </button>
          )}

          <span className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            Darslar: <strong style={{ color: 'var(--text-primary)' }}>{schedule.lessons.length}</strong> · Jonli:{' '}
            <strong style={{ color: 'var(--text-primary)' }}>{liveCount}</strong> · Bo&apos;sh xonalar:{' '}
            <strong style={{ color: 'var(--text-primary)' }}>{freeRoomsCount}</strong>
          </span>
        </div>

        <button
          type="button"
          onClick={loadSchedule}
          disabled={loading}
          className="h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5"
          style={{
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-primary)',
            color: 'var(--text-primary)',
          }}
        >
          <RefreshCw size={13.5} className={loading ? 'animate-spin' : ''} />
          <span>Yangilash</span>
        </button>
      </div>

      {/* Section 1: Rooms occupancy cards */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-tertiary)' }}>
            Xonalar holati ({schedule.rooms.length})
          </h2>
        </div>

        {loading && schedule.rooms.length === 0 ? (
          <div
            className="rounded-2xl p-8 flex items-center justify-center gap-2 text-xs"
            style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-secondary)',
            }}
          >
            <Loader2 size={15} className="animate-spin" />
            <span>Xonalar yuklanmoqda...</span>
          </div>
        ) : schedule.rooms.length === 0 ? (
          <div
            className="rounded-2xl p-6 text-xs"
            style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-primary)',
              color: 'var(--text-secondary)',
            }}
          >
            Faol guruh va xonalar hali kiritilmagan.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {schedule.rooms.map((room) => {
              const cur = room.currentLesson;
              return (
                <div
                  key={room.roomNumber}
                  onClick={() => cur && setSelectedLesson(cur)}
                  className={`rounded-2xl p-4 space-y-2.5 transition-colors ${cur ? 'cursor-pointer' : ''}`}
                  style={{
                    background: 'var(--bg-card)',
                    border: '1px solid var(--border-primary)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <DoorOpen size={15} strokeWidth={1.65} style={{ color: 'var(--text-secondary)' }} />
                      <span className="text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                        {room.roomNumber}
                      </span>
                    </div>
                    <span
                      className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-md shrink-0"
                      style={
                        room.isOccupiedNow
                          ? { background: 'var(--success-soft)', color: 'var(--success)' }
                          : { background: 'var(--bg-secondary)', color: 'var(--text-secondary)' }
                      }
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{
                          background: room.isOccupiedNow ? 'var(--success)' : 'var(--text-tertiary)',
                        }}
                      />
                      <span>{room.isOccupiedNow ? 'Hozir darsda' : "Bo'sh"}</span>
                    </span>
                  </div>

                  {cur ? (
                    <div className="space-y-1">
                      <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {cur.groupCode} · {cur.startTime}–{cur.endTime}
                      </div>
                      <div className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                        Ustoz: {cur.teacherName}
                      </div>
                      <div className="text-xs tabular-nums pt-1" style={{ color: 'var(--text-secondary)' }}>
                        {cur.seatedNowCount !== null ? (
                          <span>
                            Xonada: <strong style={{ color: 'var(--text-primary)' }}>{cur.seatedNowCount} / {cur.maxCapacity}</strong> · Bo&apos;sh o&apos;rin: {cur.freeSeats}
                          </span>
                        ) : (
                          <span>
                            Ro&apos;yxatda: <strong style={{ color: 'var(--text-primary)' }}>{cur.enrolledCount} / {cur.maxCapacity}</strong> · Davomat kutilmoqda
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {room.nextLessonToday ? (
                        <div>
                          Keyingi dars: <strong style={{ color: 'var(--text-primary)' }}>{room.nextLessonToday.groupCode}</strong> ({room.nextLessonToday.startTime})
                        </div>
                      ) : (
                        <div>Bugun boshqa dars yo&apos;q</div>
                      )}
                      <div className="tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
                        Sig&apos;im: {room.maxCapacity} kishi
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Today's Lessons / Weekly Grid */}
      <section
        className="rounded-2xl overflow-hidden"
        style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-primary)',
        }}
      >
        <div
          className="px-4 py-3 flex items-center gap-1.5"
          style={{ borderBottom: '1px solid var(--border-primary)' }}
        >
          <button
            type="button"
            onClick={() => setActiveTab('today')}
            className="px-3 py-1.5 rounded-lg text-xs font-medium transition-colors"
            style={{
              background: activeTab === 'today' ? 'var(--accent-soft)' : 'transparent',
              color: activeTab === 'today' ? 'var(--accent-primary)' : 'var(--text-secondary)',
            }}
          >
            Bugungi darslar ({schedule.lessons.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('weekly')}
            className="px-3 py-1.5 rounded-lg text-xs font-medium transition-colors"
            style={{
              background: activeTab === 'weekly' ? 'var(--accent-soft)' : 'transparent',
              color: activeTab === 'weekly' ? 'var(--accent-primary)' : 'var(--text-secondary)',
            }}
          >
            Haftalik jadval
          </button>
        </div>

        {activeTab === 'today' ? (
          schedule.lessons.length === 0 ? (
            <div className="p-10 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
              Tanlangan sanada rejalashtirilgan dars topilmadi.
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--border-primary)' }}>
              {schedule.lessons.map((lesson) => {
                const stMeta = STATUS_LABELS[lesson.status] || STATUS_LABELS.upcoming;
                return (
                  <button
                    key={lesson.groupId}
                    type="button"
                    onClick={() => setSelectedLesson(lesson)}
                    className="w-full text-left px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors hover:opacity-95"
                    style={{ background: 'transparent' }}
                  >
                    <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                      <div className="w-24 shrink-0 tabular-nums">
                        <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {lesson.startTime}–{lesson.endTime}
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
                          {lesson.roomNumber}
                        </div>
                      </div>

                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {lesson.groupCode}
                          </span>
                          {lesson.level && (
                            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                              {lesson.level}
                            </span>
                          )}
                          <span
                            className="text-[11px] font-medium px-2 py-0.5 rounded-md"
                            style={{ background: stMeta.bg, color: stMeta.color }}
                          >
                            {stMeta.label}
                          </span>
                          {(lesson.hasTeacherConflict || lesson.hasRoomConflict) && (
                            <span
                              className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md"
                              style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
                            >
                              <AlertTriangle size={11} />
                              <span>{lesson.hasTeacherConflict ? 'Ustoz ustma-ust' : 'Xona band'}</span>
                            </span>
                          )}
                        </div>
                        <div className="text-xs flex flex-wrap items-center gap-x-3 gap-y-0.5" style={{ color: 'var(--text-secondary)' }}>
                          <span>Ustoz: {lesson.teacherName}</span>
                          {(lesson.currentBookTitle || lesson.currentUnitCode) && (
                            <span className="inline-flex items-center gap-1">
                              <BookOpen size={11.5} />
                              <span>
                                {[lesson.currentBookTitle, lesson.currentUnitCode].filter(Boolean).join(' · ')}
                              </span>
                            </span>
                          )}
                          {lesson.trialGuestsCount > 0 && (
                            <span style={{ color: 'var(--accent-primary)' }}>
                              +{lesson.trialGuestsCount} sinov mehmoni
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-left sm:text-right shrink-0 tabular-nums text-xs">
                      {lesson.seatedNowCount !== null ? (
                        <div>
                          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                            Xonada: {lesson.seatedNowCount} / {lesson.maxCapacity}
                          </span>
                          <div className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
                            Bo&apos;sh o&apos;rin: {lesson.freeSeats}
                          </div>
                        </div>
                      ) : (
                        <div>
                          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                            Ro&apos;yxatda: {lesson.enrolledCount} / {lesson.maxCapacity}
                          </span>
                          <div className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
                            Davomat kutilmoqda
                          </div>
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )
        ) : (
          <div className="p-4 overflow-x-auto">
            <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-3 min-w-0">
              {schedule.weeklyGrid.map((day) => (
                <div
                  key={day.isoDay}
                  className="rounded-xl p-3 space-y-2"
                  style={{
                    background: 'var(--bg-secondary)',
                    border: day.isToday
                      ? '1px solid var(--accent-primary)'
                      : '1px solid var(--border-primary)',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {day.dayName}
                    </span>
                    <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
                      {day.lessons.length}
                    </span>
                  </div>

                  {day.lessons.length === 0 ? (
                    <div className="text-[11px] py-3" style={{ color: 'var(--text-tertiary)' }}>
                      Dars yo&apos;q
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {day.lessons.map((item) => (
                        <div
                          key={`${day.isoDay}-${item.groupId}`}
                          className="rounded-lg p-2.5 space-y-0.5"
                          style={{
                            background: 'var(--bg-card)',
                            border: '1px solid var(--border-primary)',
                          }}
                        >
                          <div className="flex items-center justify-between gap-1 text-[11px] tabular-nums">
                            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                              {item.startTime}–{item.endTime}
                            </span>
                            <span style={{ color: 'var(--text-tertiary)' }}>{item.roomNumber}</span>
                          </div>
                          <div className="text-xs font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                            {item.groupCode}
                          </div>
                          <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                            {item.teacherName}
                          </div>
                          <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
                            {item.enrolledCount}/{item.maxCapacity} · Bo&apos;sh: {item.freeSeats}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Right Slide-Over Drawer: Lesson Student Attendance & Group Chat */}
      {selectedLesson && (
        <div
          className="fixed inset-0 z-[320] bg-black/50 flex justify-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedLesson(null);
          }}
        >
          <aside
            className="w-full max-w-md h-full flex flex-col overflow-hidden"
            style={{
              background: 'var(--bg-card)',
              borderLeft: '1px solid var(--border-primary)',
              color: 'var(--text-primary)',
            }}
          >
            <div
              className="px-5 py-4 flex items-start justify-between gap-3 shrink-0"
              style={{ borderBottom: '1px solid var(--border-primary)' }}
            >
              <div>
                <h3 className="text-sm font-semibold">
                  {selectedLesson.groupCode} · {selectedLesson.roomNumber}
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  {selectedLesson.startTime}–{selectedLesson.endTime} · Ustoz: {selectedLesson.teacherName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLesson(null)}
                className="w-8 h-8 rounded-lg inline-flex items-center justify-center"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                  color: 'var(--text-secondary)',
                }}
                aria-label="Yopish"
              >
                <X size={15} />
              </button>
            </div>

            <div className="p-5 flex-1 overflow-y-auto space-y-4">
              <div
                className="rounded-xl p-3.5 flex items-center justify-between text-xs"
                style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                }}
              >
                <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                  <Users size={14} />
                  <span>
                    {selectedLesson.seatedNowCount !== null
                      ? `Xonada: ${selectedLesson.seatedNowCount} / ${selectedLesson.maxCapacity}`
                      : `Ro'yxatda: ${selectedLesson.enrolledCount} / ${selectedLesson.maxCapacity}`}
                  </span>
                </span>
                <span style={{ color: 'var(--text-tertiary)' }}>
                  {selectedLesson.attendanceMarked ? 'Davomat belgilangan' : 'Davomat kutilmoqda'}
                </span>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Guruh o&apos;quvchilari ({selectedLesson.students?.length || 0})
                </div>
                {!selectedLesson.students || selectedLesson.students.length === 0 ? (
                  <p className="text-xs py-4" style={{ color: 'var(--text-tertiary)' }}>
                    Bu guruhda hali o&apos;quvchi yo&apos;q.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {selectedLesson.students.map((stu) => {
                      const att = stu.attendanceStatus ? ATTENDANCE_LABELS[stu.attendanceStatus] : null;
                      return (
                        <div
                          key={stu.studentId}
                          className="rounded-xl px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
                          style={{
                            background: 'var(--bg-secondary)',
                            border: '1px solid var(--border-primary)',
                          }}
                        >
                          <div className="min-w-0">
                            <div className="font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                              {stu.fullName}
                            </div>
                            <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
                              {stu.displayCode} {stu.phone ? `· ${stu.phone}` : ''}
                            </div>
                          </div>
                          <span
                            className="px-2 py-0.5 rounded-md text-[11px] font-medium shrink-0"
                            style={
                              att
                                ? { background: att.bg, color: att.color }
                                : { background: 'var(--bg-card)', color: 'var(--text-tertiary)' }
                            }
                          >
                            {att ? att.label : 'Belgilanmagan'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div
              className="p-4 shrink-0 flex items-center justify-end gap-2"
              style={{ borderTop: '1px solid var(--border-primary)' }}
            >
              <button
                type="button"
                onClick={() => {
                  setSelectedLesson(null);
                  navigate('/reception/messages');
                }}
                className="h-9 px-4 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5"
                style={{ background: 'var(--accent-primary)' }}
              >
                <MessageSquare size={14} />
                <span>Guruh chatiga o&apos;tish</span>
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
