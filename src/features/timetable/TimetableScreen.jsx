import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Clock, Plus, Users, X, ArrowUpRight, BookOpen, Lock, AlertCircle } from 'lucide-react';
import { usePlatform } from '../platform/PlatformContext';
import { WEEKDAYS_UZ } from '../../shared/utils/constants';
import { findGroupTimeConflict } from '../finance/financeUtils';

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
  const { groups, students, lessonPlans, jumpToJournalGroup, createGroup, openCurriculumEditorModal } = usePlatform();

  const todayReal = WEEKDAYS_UZ[new Date().getDay()];
  const todayDayObj =
    DAYS_ROWS.find((d) => d.name === todayReal) || DAYS_ROWS[0];

  // Teacher's fixed room assigned by Reception
  const assignedTeacherRoom = useMemo(() => {
    const found = (groups || []).find((g) => String(g.room || '').trim());
    return found?.room || '1-xona';
  }, [groups]);

  // Create-group modal state
  const [createModal, setCreateModal] = useState(null); // { source: 'button' | 'slot', dayName, timeSlot }
  const [newCode, setNewCode] = useState('');
  const [newLevel, setNewLevel] = useState('Pre-Intermediate');
  const [newTime, setNewTime] = useState('08:00 – 09:30');
  const [isCustomTime, setIsCustomTime] = useState(false);
  const [customStart, setCustomStart] = useState('08:00');
  const [customEnd, setCustomEnd] = useState('09:30');
  const [newScheduleMode, setNewScheduleMode] = useState('odd');
  const [newSelectedDay, setNewSelectedDay] = useState('Dushanba');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  // Build sorted time columns starting from 08:00
  const timeColumns = useMemo(() => {
    const set = new Set(BASE_TIME_SLOTS.map(normalizeTimeKey));
    (groups || []).forEach((g) => {
      if (g.time) set.add(normalizeTimeKey(g.time));
    });
    return Array.from(set).sort((a, b) => parseStartMin(a) - parseStartMin(b));
  }, [groups]);

  // Resolve candidate days list for conflict checks
  const candidateDaysList = useMemo(() => {
    if (newScheduleMode === 'even') return ['Seshanba', 'Payshanba', 'Shanba'];
    if (newScheduleMode === 'daily') {
      return ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];
    }
    if (newScheduleMode === 'single') return [newSelectedDay];
    return ['Dushanba', 'Chorshanba', 'Juma'];
  }, [newScheduleMode, newSelectedDay]);

  const availableTimeSlots = useMemo(
    () => timeColumns.filter((slot) => !findGroupTimeConflict(groups, candidateDaysList, slot)),
    [timeColumns, groups, candidateDaysList]
  );

  // When schedule mode / day changes while modal is open, keep dropdown strictly on a free slot
  useEffect(() => {
    if (!createModal || isCustomTime) return;
    if (availableTimeSlots.length === 0) {
      setIsCustomTime(true);
      return;
    }
    if (!availableTimeSlots.includes(normalizeTimeKey(newTime))) {
      setNewTime(availableTimeSlots[0]);
    }
  }, [createModal, isCustomTime, availableTimeSlots, newTime]);

  const activeCandidateTime = isCustomTime
    ? normalizeTimeKey(`${customStart || '08:00'} – ${customEnd || '09:30'}`)
    : normalizeTimeKey(newTime || availableTimeSlots[0] || '08:00 – 09:30');

  const activeConflict = useMemo(
    () => findGroupTimeConflict(groups, candidateDaysList, activeCandidateTime),
    [groups, candidateDaysList, activeCandidateTime]
  );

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
    const defaultSched = targetDay.schedDefault || 'odd';
    const defaultDays =
      defaultSched === 'even'
        ? ['Seshanba', 'Payshanba', 'Shanba']
        : ['Dushanba', 'Chorshanba', 'Juma'];

    let targetTime = slotStr ? normalizeTimeKey(slotStr) : BASE_TIME_SLOTS[0];
    // If opening from the top button, auto-pick the first free slot so it doesn't start on a conflict
    if (source === 'button' && findGroupTimeConflict(groups, defaultDays, targetTime)) {
      const freeSlot = timeColumns.find((s) => !findGroupTimeConflict(groups, defaultDays, s));
      if (freeSlot) targetTime = freeSlot;
    }
    const parts = targetTime.split('–').map((s) => s.trim());

    setNewCode(`ENG-${randomNum}`);
    setNewLevel('Pre-Intermediate');
    setNewTime(targetTime);
    setIsCustomTime(false);
    setCustomStart(parts[0] || '08:00');
    setCustomEnd(parts[1] || '09:30');
    setNewSelectedDay(targetDay.name);
    setNewScheduleMode(defaultSched);
    setSubmitError('');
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

    if (findGroupTimeConflict(groups, daysList, resolvedTime)) {
      return;
    }

    setIsSubmitting(true);
    setSubmitError('');
    try {
      const result = await createGroup({
        id: cleanCode,
        name: cleanCode,
        level: newLevel,
        time: resolvedTime,
        sortMin: parseStartMin(resolvedTime),
        daysUz,
        daysList,
        sched,
        room: assignedTeacherRoom,
        price: 500000,
      });
      if (result && result.ok === true) {
        setCreateModal(null);
      } else {
        setSubmitError(result?.error || 'Qaytadan urining');
      }
    } catch {
      setSubmitError('Qaytadan urining');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="screen-view active" id="screen-timetable">
      <div className="section-header-bar tt-header-bar">
        <div className="tt-header-copy">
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
                                const plannedCount = Array.isArray(lessonPlans)
                                  ? lessonPlans.filter((lp) => lp.groupId === g.id).length
                                  : 0;
                                return (
                                  <div
                                    key={g.id}
                                    role="button"
                                    tabIndex={0}
                                    onClick={() => jumpToJournalGroup(g.id)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        jumpToJournalGroup(g.id);
                                      }
                                    }}
                                    className={`tt-lesson-card tone-${dayObj.tone}`}
                                    title={`${g.name} (${g.level}) — Jurnalga o'tish`}
                                    style={{ textAlign: 'left', cursor: 'pointer' }}
                                  >
                                    <div className="tt-lesson-top">
                                      <span className="tt-lesson-code">{g.name}</span>
                                      <ArrowUpRight size={13} className="tt-lesson-arrow" />
                                    </div>
                                    <div className="tt-lesson-level">{g.level}</div>
                                    <div className="tt-lesson-footer" style={{ justifyContent: 'space-between' }}>
                                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                        <Users size={11} />
                                        <span>{stCount} nafar</span>
                                        {g.room && <span className="tt-lesson-room">• {g.room}</span>}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          openCurriculumEditorModal(g.id);
                                        }}
                                        title="Dars rejasi va mavzuni tahrirlash"
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 3,
                                          padding: '2px 6px',
                                          borderRadius: 6,
                                          border: '1px solid var(--border)',
                                          background: 'var(--bg-card)',
                                          color: 'var(--text-main)',
                                          fontSize: 10.5,
                                          fontWeight: 700,
                                          cursor: 'pointer',
                                        }}
                                      >
                                        <BookOpen size={10} />
                                        <span>{plannedCount > 0 ? `Reja (${plannedCount})` : 'Reja'}</span>
                                      </button>
                                    </div>
                                  </div>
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
                  ) : availableTimeSlots.length === 0 ? (
                    <div style={{ fontSize: 12.5, color: '#DC2626', fontWeight: 700, padding: '8px 0' }}>
                      Tanlangan kunlarda standart bo&apos;sh vaqt qolmadi — «Boshqa vaqt» ni bosing.
                    </div>
                  ) : (
                    <select value={newTime} onChange={(e) => setNewTime(e.target.value)}>
                      {availableTimeSlots.map((slot) => (
                        <option key={slot} value={slot}>
                          {slot}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <label className="tt-field">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <Lock size={12} />
                    <span>Biriktirilgan xona</span>
                  </span>
                  <input
                    type="text"
                    value={`${assignedTeacherRoom} (Qabulxona belgilagan)`}
                    readOnly
                    style={{
                      background: 'var(--bg-subtle)',
                      color: 'var(--text-secondary)',
                      cursor: 'not-allowed',
                      fontWeight: 700,
                    }}
                  />
                </label>
              </div>

              {activeConflict && (
                <div
                  id="ttConflictWarning"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: 'rgba(220, 38, 38, 0.08)',
                    border: '1px solid rgba(220, 38, 38, 0.28)',
                    color: '#DC2626',
                    fontSize: 12.5,
                    fontWeight: 700,
                  }}
                >
                  <AlertCircle size={15} style={{ flexShrink: 0 }} />
                  <span>
                    {activeConflict.day ? `${activeConflict.day} kuni bu vaqtda ` : 'Bu vaqtda '}
                    sizning <strong>{activeConflict.group?.name || activeConflict.group?.id}</strong> guruhingiz bor
                    {activeConflict.group?.time ? ` (${activeConflict.group.time})` : ''}. Boshqa bo&apos;sh vaqt tanlang.
                  </span>
                </div>
              )}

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

              {submitError && (
                <div
                  style={{
                    color: '#DC2626',
                    fontSize: 12.5,
                    fontWeight: 700,
                    padding: '8px 12px',
                    borderRadius: 10,
                    background: 'rgba(220, 38, 38, 0.08)',
                    border: '1px solid rgba(220, 38, 38, 0.25)',
                  }}
                >
                  {submitError}
                </div>
              )}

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
                  disabled={isSubmitting || Boolean(activeConflict)}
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
