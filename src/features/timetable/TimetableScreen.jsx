import React, { useMemo, useState } from 'react';
import { Calendar, Clock, Plus, Users, X, ArrowUpRight } from 'lucide-react';
import { usePlatform } from '../platform/PlatformContext';
import { WEEKDAYS_UZ } from '../../shared/utils/constants';

const DAYS_ROWS = [
  {
    name: 'Dushanba',
    short: 'Dush',
    schedDefault: 'odd',
    tone: 'indigo',
  },
  {
    name: 'Seshanba',
    short: 'Sesh',
    schedDefault: 'even',
    tone: 'emerald',
  },
  {
    name: 'Chorshanba',
    short: 'Chor',
    schedDefault: 'odd',
    tone: 'sky',
  },
  {
    name: 'Payshanba',
    short: 'Pay',
    schedDefault: 'even',
    tone: 'violet',
  },
  {
    name: 'Juma',
    short: 'Jum',
    schedDefault: 'odd',
    tone: 'amber',
  },
  {
    name: 'Shanba',
    short: 'Shan',
    schedDefault: 'even',
    tone: 'rose',
  },
];

const BASE_TIME_SLOTS = [
  '08:00 – 09:30',
  '09:00 – 10:30',
  '10:30 – 12:00',
  '14:00 – 15:30',
  '15:30 – 17:00',
  '16:00 – 17:00',
  '17:00 – 18:30',
  '18:30 – 20:00',
];

const LEVEL_OPTIONS = [
  'Beginner',
  'Elementary',
  'Pre-Intermediate',
  'Intermediate',
  'Upper-Intermediate',
  'IELTS Foundation',
  'IELTS Academic',
  'Kids English',
];

const ROOM_OPTIONS = ['1-xona', '2-xona', '3-xona', '4-xona'];

function parseStartMin(timeStr) {
  const m = String(timeStr || '').match(/(\d{1,2}):(\d{2})/);
  if (!m) return 480;
  return Number(m[1]) * 60 + Number(m[2]);
}

function normalizeTimeKey(timeStr) {
  return String(timeStr || '')
    .replace(/\s*[-–—]\s*/g, ' – ')
    .trim();
}

export default function TimetableScreen() {
  const { groups, students, jumpToJournalGroup, createGroup } = usePlatform();

  const todayReal = WEEKDAYS_UZ[new Date().getDay()];
  const todayDayObj =
    DAYS_ROWS.find((d) => d.name === todayReal) || DAYS_ROWS[0];

  // Create-group modal state
  const [createModal, setCreateModal] = useState(null); // { source: 'button' | 'slot', dayName, timeSlot }
  const [newCode, setNewCode] = useState('');
  const [newLevel, setNewLevel] = useState('Pre-Intermediate');
  const [newTime, setNewTime] = useState('08:00 – 09:30');
  const [isCustomTime, setIsCustomTime] = useState(false);
  const [customStart, setCustomStart] = useState('08:00');
  const [customEnd, setCustomEnd] = useState('09:30');
  const [newRoom, setNewRoom] = useState('1-xona');
  const [newScheduleMode, setNewScheduleMode] = useState('odd');
  const [newSelectedDay, setNewSelectedDay] = useState('Dushanba');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Build sorted time columns starting from 08:00
  const timeColumns = useMemo(() => {
    const set = new Set(BASE_TIME_SLOTS.map(normalizeTimeKey));
    (groups || []).forEach((g) => {
      if (g.time) set.add(normalizeTimeKey(g.time));
    });
    return Array.from(set).sort((a, b) => parseStartMin(a) - parseStartMin(b));
  }, [groups]);

  // Count students per group
  const studentCountByGroup = useMemo(() => {
    const map = {};
    (students || []).forEach((s) => {
      if (s.group) {
        map[s.group] = (map[s.group] || 0) + 1;
      }
    });
    return map;
  }, [students]);

  const handleOpenCreateModal = (source, dayObj, slotStr) => {
    const randomNum = Math.floor(200 + Math.random() * 700);
    const targetDay = dayObj || DAYS_ROWS[0];
    const targetTime = slotStr ? normalizeTimeKey(slotStr) : BASE_TIME_SLOTS[0];
    const parts = targetTime.split('–').map((s) => s.trim());

    setNewCode(`ENG-${randomNum}`);
    setNewLevel('Pre-Intermediate');
    setNewTime(targetTime);
    setIsCustomTime(false);
    setCustomStart(parts[0] || '08:00');
    setCustomEnd(parts[1] || '09:30');
    setNewRoom('1-xona');
    setNewSelectedDay(targetDay.name);
    setNewScheduleMode(targetDay.schedDefault || 'odd');
    setCreateModal({
      source,
      dayName: targetDay.name,
      timeSlot: targetTime,
    });
  };

  const handleConfirmCreateGroup = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    const cleanCode =
      newCode.trim().toUpperCase() || `ENG-${Math.floor(100 + Math.random() * 899)}`;
    const resolvedTime = isCustomTime
      ? normalizeTimeKey(`${customStart || '08:00'} – ${customEnd || '09:30'}`)
      : normalizeTimeKey(newTime || '08:00 – 09:30');

    let daysList = ['Dushanba', 'Chorshanba', 'Juma'];
    let daysUz = 'Dush • Chor • Jum';
    let sched = 'odd';

    if (newScheduleMode === 'even') {
      daysList = ['Seshanba', 'Payshanba', 'Shanba'];
      daysUz = 'Sesh • Pay • Shan';
      sched = 'even';
    } else if (newScheduleMode === 'daily') {
      daysList = ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];
      daysUz = 'Har kuni';
      sched = 'daily';
    } else if (newScheduleMode === 'single') {
      daysList = [newSelectedDay];
      daysUz = newSelectedDay;
      sched = ['Seshanba', 'Payshanba', 'Shanba'].includes(newSelectedDay)
        ? 'even'
        : 'odd';
    }

    setIsSubmitting(true);
    try {
      await createGroup({
        id: cleanCode,
        name: cleanCode,
        level: newLevel,
        time: resolvedTime,
        sortMin: parseStartMin(resolvedTime),
        daysUz,
        daysList,
        sched,
        room: newRoom || '1-xona',
        price: 500000,
      });
      setCreateModal(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="screen-view active" id="screen-timetable">
      <div className="section-header-bar tt-header-bar">
        <div className="tt-header-copy">
          <h1 className="page-h1">Dars jadvali</h1>
          <div className="page-subtitle tt-desktop-subtitle">
            Bo&apos;sh katakchani bosib o&apos;sha kun va vaqtga yangi guruh qo&apos;shishingiz mumkin
          </div>
        </div>

        <button
          type="button"
          className="btn btn-indigo tt-new-group-btn"
          onClick={() => handleOpenCreateModal('button', todayDayObj, BASE_TIME_SLOTS[0])}
        >
          <Plus size={16} strokeWidth={2.4} />
          <span>Yangi guruh ochish</span>
        </button>
      </div>

      {/* ==================== UNIFIED SWIPEABLE MATRIX (6 DAYS x TIME SLOTS) ==================== */}
      <div className="timetable-matrix-card">
        <div className="timetable-matrix-scroll">
          <table className="timetable-matrix-table">
            <thead>
              <tr>
                <th className="tt-corner-th">
                  <div className="tt-corner-inner">
                    <Calendar size={14} />
                    <span>Kun / Vaqt</span>
                  </div>
                </th>
                {timeColumns.map((slot) => {
                  const [startPart, endPart] = slot.split('–').map((s) => s.trim());
                  return (
                    <th key={slot} className="tt-time-th">
                      <div className="tt-time-Badge">
                        <Clock size={12} className="opacity-70" />
                        <span>{startPart}</span>
                      </div>
                      {endPart && <div className="tt-time-end">– {endPart}</div>}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {DAYS_ROWS.map((dayObj) => {
                const isToday = todayReal === dayObj.name;
                const dayGroups = (groups || []).filter((g) =>
                  (g.daysList || []).includes(dayObj.name)
                );

                return (
                  <tr
                    key={dayObj.name}
                    className={`tt-day-row tone-${dayObj.tone} ${isToday ? 'is-today-row' : ''}`}
                  >
                    <td className="tt-day-td">
                      <div className="tt-day-cell-inner">
                        <span className={`tt-day-dot tone-${dayObj.tone}`} />
                        <div className="tt-day-meta">
                          <div className="tt-day-name-row">
                            <span className="tt-day-name">{dayObj.name}</span>
                            {isToday && <span className="tt-today-pill">Bugun</span>}
                          </div>
                          <span className="tt-day-count">{dayGroups.length} ta dars</span>
                        </div>
                      </div>
                    </td>

                    {timeColumns.map((slot) => {
                      const matchedGroups = dayGroups.filter(
                        (g) => normalizeTimeKey(g.time) === slot
                      );

                      return (
                        <td key={`${dayObj.name}-${slot}`} className="tt-slot-td">
                          {matchedGroups.length > 0 ? (
                            <div className="tt-slot-groups-stack">
                              {matchedGroups.map((g) => {
                                const stCount =
                                  studentCountByGroup[g.id] ??
                                  (Number(g.paidCount) || 0) + (Number(g.unpaidCount) || 0);
                                return (
                                  <button
                                    key={g.id}
                                    type="button"
                                    onClick={() => jumpToJournalGroup(g.id)}
                                    className={`tt-lesson-card tone-${dayObj.tone}`}
                                    title={`${g.name} (${g.level}) — Jurnalga o'tish`}
                                  >
                                    <div className="tt-lesson-top">
                                      <span className="tt-lesson-code">{g.name}</span>
                                      <ArrowUpRight size={13} className="tt-lesson-arrow" />
                                    </div>
                                    <div className="tt-lesson-level">{g.level}</div>
                                    <div className="tt-lesson-footer">
                                      <Users size={11} />
                                      <span>{stCount} nafar</span>
                                      {g.room && <span className="tt-lesson-room">• {g.room}</span>}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleOpenCreateModal('slot', dayObj, slot)}
                              className="tt-empty-slot-btn"
                              title={`${dayObj.name} (${slot}) uchun yangi guruh qo'shish`}
                            >
                              <Plus size={15} className="tt-empty-plus" />
                              <span className="tt-empty-label">Guruh ochish</span>
                            </button>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ==================== YANGI GURUH OCHISH MODAL ==================== */}
      {createModal && (
        <div
          className="overlay-backdrop open tt-modal-backdrop"
          onClick={() => setCreateModal(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="ttModalTitle"
        >
          <div
            className="modal-window tt-create-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="tt-modal-header">
              <div>
                <h3 className="tt-modal-title" id="ttModalTitle">
                  Yangi guruh ochish
                </h3>
                <p className="tt-modal-sub">
                  {createModal.source === 'slot' ? (
                    <>
                      Tanlangan katak: <strong>{newSelectedDay}</strong> •{' '}
                      <strong>
                        {isCustomTime
                          ? `${customStart || '08:00'} – ${customEnd || '09:30'}`
                          : newTime}
                      </strong>
                    </>
                  ) : (
                    <>Guruh ma&apos;lumotlari va dars vaqtini kiriting</>
                  )}
                </p>
              </div>
              <button
                type="button"
                className="tt-modal-close"
                onClick={() => setCreateModal(null)}
                aria-label="Yopish"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmCreateGroup} className="tt-modal-form">
              <div className="tt-form-grid-2">
                <label className="tt-field">
                  <span>Guruh kodi / nomi</span>
                  <input
                    type="text"
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    placeholder="Masalan: ENG-405"
                    required
                    autoFocus
                  />
                </label>

                <label className="tt-field">
                  <span>Daraja (Level)</span>
                  <select value={newLevel} onChange={(e) => setNewLevel(e.target.value)}>
                    {LEVEL_OPTIONS.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {lvl}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="tt-form-grid-2">
                <div className="tt-field">
                  <div className="tt-field-label-row">
                    <span>Dars vaqti</span>
                    <button
                      type="button"
                      className="tt-time-mode-toggle"
                      onClick={() => setIsCustomTime((prev) => !prev)}
                    >
                      {isCustomTime ? "Ro'yxatdan tanlash" : 'Boshqa vaqt'}
                    </button>
                  </div>

                  {isCustomTime ? (
                    <div className="tt-custom-time-pair">
                      <input
                        type="time"
                        value={customStart}
                        onChange={(e) => setCustomStart(e.target.value)}
                        aria-label="Boshlanish vaqti"
                        required
                      />
                      <span className="tt-time-sep">–</span>
                      <input
                        type="time"
                        value={customEnd}
                        onChange={(e) => setCustomEnd(e.target.value)}
                        aria-label="Tugash vaqti"
                        required
                      />
                    </div>
                  ) : (
                    <select value={newTime} onChange={(e) => setNewTime(e.target.value)}>
                      {timeColumns.map((slot) => (
                        <option key={slot} value={slot}>
                          {slot}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <label className="tt-field">
                  <span>Xona</span>
                  <select value={newRoom} onChange={(e) => setNewRoom(e.target.value)}>
                    {ROOM_OPTIONS.map((rm) => (
                      <option key={rm} value={rm}>
                        {rm}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="tt-field">
                <span>Dars kunlari tartibi</span>
                <div className="tt-sched-pills">
                  {[
                    { id: 'odd', label: 'Toq kunlar (Dush • Chor • Jum)' },
                    { id: 'even', label: 'Juft kunlar (Sesh • Pay • Shan)' },
                    { id: 'single', label: `Faqat ${newSelectedDay}` },
                    { id: 'daily', label: 'Har kuni (Dush – Shan)' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setNewScheduleMode(opt.id)}
                      className={`tt-sched-pill ${newScheduleMode === opt.id ? 'active' : ''}`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="tt-modal-actions">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setCreateModal(null)}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  className="btn btn-indigo"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? "Qo'shilmoqda..." : "Jadvalga qo'shish"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
