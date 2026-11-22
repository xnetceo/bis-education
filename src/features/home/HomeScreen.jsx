import React, { useState } from 'react';
import { usePlatform } from '../platform/PlatformContext';
import { STATUS_CARDS_META } from '../platform/mockData';
import { WEEKDAYS_UZ } from '../../shared/utils/constants';
import {
  computeHomeKpiCounts,
  evaluateLessonStartEligibility,
  evaluateAttendanceEligibility,
  getUnmarkedAttendanceReminder,
  formatStudentParentLabel,
} from '../finance/financeUtils';
import {
  Users,
  ChevronLeft,
  ChevronRight,
  Coins,
  Layers,
  Play,
  Square,
  Check,
  Lock,
  AlertCircle,
  AlertTriangle,
  Home,
  Pencil,
  Bell,
} from 'lucide-react';

const MONTHS_UZ = ['Sentyabr 2026', 'Oktyabr 2026', 'Noyabr 2026'];

const MONTH_CALENDAR_COLS = [
  [
    { date: '04 Sen', label: '8.1', type: 'single', scoreIdx: 0 },
    { date: '11 Sen', leftLabel: 'Test', rightLabel: '9.1', type: 'pair', scoreIdx: 1 },
    { date: '14 Sen', label: '9.2', mergedLabel: '9.3', type: 'mergeable', scoreIdx: 2 },
    { date: '16 Sen', label: 'Bayram', type: 'holiday' },
    { date: '19 Sen', label: '9.4', type: 'active', scoreIdx: 3 },
    { date: '22 Sen', label: 'Mock', type: 'mock', scoreIdx: 4 },
    { date: '25 Sen', label: 'Main', type: 'main', scoreIdx: 4 },
  ],
  [
    { date: '03 Okt', label: '10.1', type: 'single', scoreIdx: 0 },
    { date: '10 Okt', leftLabel: 'Test', rightLabel: '11.1', type: 'pair', scoreIdx: 1 },
    { date: '14 Okt', label: '11.2', mergedLabel: '11.3', type: 'mergeable', scoreIdx: 2 },
    { date: '17 Okt', label: 'Bayram', type: 'holiday' },
    { date: '19 Okt', label: '12.1', type: 'active', scoreIdx: 3 },
    { date: '21 Okt', label: 'Mock', type: 'mock', scoreIdx: 4 },
    { date: '24 Okt', label: 'Main', type: 'main', scoreIdx: 4 },
  ],
  [
    { date: '04 Noy', label: '12.3', type: 'single', scoreIdx: 0 },
    { date: '09 Noy', leftLabel: 'Test', rightLabel: '13.1', type: 'pair', scoreIdx: 1 },
    { date: '13 Noy', label: '13.2', mergedLabel: '13.3', type: 'mergeable', scoreIdx: 2 },
    { date: '18 Noy', label: 'Bayram', type: 'holiday' },
    { date: '21 Noy', label: '14.1', type: 'active', scoreIdx: 3 },
    { date: '24 Noy', label: 'Mock', type: 'mock', scoreIdx: 4 },
    { date: '28 Noy', label: 'Main', type: 'main', scoreIdx: 4 },
  ],
];

function StatusCardStudentIcon({ statusKey }) {
  const shirtMap = {
    total: '#2563EB',
    active: '#059669',
    new_trial: '#FACC15',
    green_list: '#3B82F6',
    potential_fail: '#0284C7',
    absent: '#EF4444',
    red_list: '#64748B',
    black_list: '#334155',
  };
  const hairMap = {
    total: '#3B2F2F',
    active: '#1F2937',
    new_trial: '#4B3621',
    green_list: '#292524',
    potential_fail: '#3F2E26',
    absent: '#6B3E26',
    red_list: '#1E293B',
    black_list: '#111827',
  };

  const shirt = shirtMap[statusKey] || '#2563EB';
  const hair = hairMap[statusKey] || '#3B2F2F';
  const hasHalo = statusKey === 'red_list' || statusKey === 'black_list';
  const hasGradCap = statusKey === 'total' || statusKey === 'green_list';

  return (
    <div className={`sc-avatar-badge sc-avatar-${statusKey}`} aria-hidden="true">
      <svg width="34" height="34" viewBox="0 0 36 36" fill="none">
        {hasHalo && (
          <circle
            cx="18"
            cy="18"
            r="14.5"
            fill={statusKey === 'red_list' ? '#FFE4E6' : '#CBD5E1'}
            stroke={statusKey === 'red_list' ? '#F43F5E' : '#0F172A'}
            strokeWidth="2"
          />
        )}
        <path
          d="M8.5 30.5C8.5 25.5 12.6 22.8 18 22.8C23.4 22.8 27.5 25.5 27.5 30.5H8.5Z"
          fill={shirt}
        />
        <path d="M15.2 22.9L18 26.8L20.8 22.9H15.2Z" fill="#FFFFFF" />
        <rect x="16" y="19.6" width="4" height="3.8" rx="1.5" fill="#F6C8A8" />
        <ellipse cx="18" cy="14.8" rx="5.2" ry="5.8" fill="#FAD4B8" />
        <path
          d="M12.6 14.3C12.6 10.6 14.9 8.4 18 8.4C21.1 8.4 23.4 10.6 23.4 14.3C22.4 12.2 20.5 11.4 18 11.4C15.5 11.4 13.6 12.2 12.6 14.3Z"
          fill={hair}
        />
        {hasGradCap && (
          <g>
            <path d="M10.5 9.2L18 6L25.5 9.2L18 12.4L10.5 9.2Z" fill="#1E293B" />
            <path d="M13.5 10.7V13.2C13.5 14 15.5 14.8 18 14.8C20.5 14.8 22.5 14 22.5 13.2V10.7" fill="#334155" />
            <path d="M11.6 9.8V14.2" stroke="#FACC15" strokeWidth="1.3" strokeLinecap="round" />
            <circle cx="11.6" cy="14.6" r="1" fill="#FACC15" />
          </g>
        )}
        {statusKey === 'active' && (
          <g>
            <circle cx="27" cy="27" r="5" fill="#10B981" stroke="#FFFFFF" strokeWidth="1.5" />
            <path d="M24.8 27L26.3 28.5L29.3 25.5" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        )}
        {statusKey === 'green_list' && (
          <g>
            <circle cx="27" cy="27" r="5" fill="#F59E0B" stroke="#FFFFFF" strokeWidth="1.5" />
            <path d="M27 24.3L27.7 25.9L29.4 26.1L28.1 27.2L28.5 28.9L27 28L25.5 28.9L25.9 27.2L24.6 26.1L26.3 25.9L27 24.3Z" fill="#FFFFFF" />
          </g>
        )}
        {statusKey === 'potential_fail' && (
          <g>
            <circle cx="26.5" cy="25.5" r="5" fill="#F43F5E" stroke="#FFFFFF" strokeWidth="1.5" />
            <path d="M26.5 23.2V26" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
            <circle cx="26.5" cy="27.8" r="0.9" fill="#FFFFFF" />
          </g>
        )}
        {statusKey === 'red_list' && (
          <g>
            <circle cx="27" cy="9" r="4.6" fill="#F43F5E" stroke="#FFFFFF" strokeWidth="1.5" />
            <path d="M27 6.8V9.5" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" />
            <circle cx="27" cy="11.2" r="0.8" fill="#FFFFFF" />
          </g>
        )}
      </svg>
    </div>
  );
}

export default function HomeScreen() {
  const {
    groups,
    students,
    curriculumUnits,
    calendarColsByMonth,
    isPlatformLoading,
    activeGroupId,
    setActiveGroupId,
    unitIndex,
    prevUnit,
    nextUnit,
    mergedUnitsText,
    journalOnlyNotDone,
    setJournalOnlyNotDone,
    toggleGroupLiveMode,
    setStudentAttendance,
    markAllPresentInGroup,
    toggleStudentRiskFlag,
    openCurriculumEditorModal,
    openStatusListModal,
    openStudentProfileDrawer,
    openCoinRewardModal,
    openAttendanceReasonModal,
    openScoreXrayModal,
    openMergeUnitsModal,
    jumpToFinanceTab,
    showToast,
  } = usePlatform();

  const [homeBentoSched, setHomeBentoSched] = useState('all');
  const [monthIdx, setMonthIdx] = useState(1);

  const todayName = WEEKDAYS_UZ[new Date().getDay()];

  const sortedGroups = [...groups].sort(
    (a, b) => (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0) || (a.sortMin || 0) - (b.sortMin || 0)
  );
  const filteredGroups = sortedGroups.filter((g) => {
    if (homeBentoSched === 'today') return (g.daysList || []).includes(todayName) || g.isLive;
    if (homeBentoSched === 'odd') return g.sched === 'odd';
    if (homeBentoSched === 'even') return g.sched === 'even';
    if (homeBentoSched === 'daily') return g.sched === 'daily';
    return true;
  });

  const homeGroupId = filteredGroups.some((g) => g.id === activeGroupId)
    ? activeGroupId
    : filteredGroups[0]?.id || activeGroupId;

  const currGroup = groups.find((g) => g.id === homeGroupId) || groups[0] || null;
  const fallbackDbUnit =
    Array.isArray(curriculumUnits) && curriculumUnits.length > 0
      ? curriculumUnits[unitIndex % curriculumUnits.length]
      : null;
  const displayUnitTitle =
    mergedUnitsText ||
    currGroup?.unit ||
    (currGroup?.unitCode ? `${currGroup.level} • ${currGroup.unitCode}` : '') ||
    fallbackDbUnit?.title ||
    `${currGroup?.level || 'Dars'} • Mavzu kiritilmagan`;
  const isLessonLive = Boolean(currGroup?.isLive);
  const lessonEligibility = evaluateLessonStartEligibility(currGroup);
  const attendanceEligibility = evaluateAttendanceEligibility(currGroup);

  const rankedGroupIds = [...groups]
    .sort((a, b) => (b.rating || 0) - (a.rating || 0))
    .map((g) => g.id);

  const currentGroupOnlyStudents = currGroup
    ? students.filter((s) => s.group === currGroup.id)
    : [];
  const unmarkedReminder = getUnmarkedAttendanceReminder(
    currentGroupOnlyStudents,
    currGroup?.id
  );
  const groupRank =
    currGroup && currentGroupOnlyStudents.length > 0
      ? Math.max(1, rankedGroupIds.indexOf(currGroup.id) + 1)
      : 0;
  const matrixStudents = journalOnlyNotDone
    ? currentGroupOnlyStudents.filter((s) => !s.hwDone)
    : currentGroupOnlyStudents;

  const totalGrpCount = currentGroupOnlyStudents.length;
  const hwDoneCount = currentGroupOnlyStudents.filter((s) => s.hwDone).length;
  const hwNotDoneCount = Math.max(0, totalGrpCount - hwDoneCount);
  const donePct = totalGrpCount > 0 ? Math.round((hwDoneCount / totalGrpCount) * 100) : 0;
  const notDonePct = totalGrpCount > 0 ? 100 - donePct : 0;

  const dynamicStatusCounts = computeHomeKpiCounts(students);
  const calendarCols =
    calendarColsByMonth?.[monthIdx] ||
    MONTH_CALENDAR_COLS[monthIdx] ||
    MONTH_CALENDAR_COLS[1];
  const isMergedActive = Boolean(
    mergedUnitsText || (Array.isArray(currGroup?.mergedUnitCodes) && currGroup.mergedUnitCodes.length > 0)
  );

  const getScoreForMonth = (baseVal) => Number(baseVal) || 0;

  const getBubbleCls = (sc) => (sc >= 80 ? 'sb-green' : sc >= 60 ? 'sb-yellow' : 'sb-red');

  const handleStatusCardClick = (statusKey) => {
    if (statusKey === 'total' || statusKey === 'active') {
      jumpToFinanceTab('list');
      return;
    }
    if (statusKey === 'green_list') {
      jumpToFinanceTab('top');
      return;
    }
    if (statusKey === 'black_list') {
      jumpToFinanceTab('debtors');
      return;
    }
    openStatusListModal(statusKey);
  };

  return (
    <section className="screen-view active" id="screen-home">
      {/* KPI STATUS CARDS IN ONE COMPACT ROW */}
      <div className="status-cards-grid" id="home8StatusCards">
        {STATUS_CARDS_META.map((c) => {
          const liveCount = dynamicStatusCounts[c.key] ?? 0;
          return (
            <button
              key={c.key}
              type="button"
              id={`home-status-card-${c.key}`}
              className="status-card"
              onClick={() => handleStatusCardClick(c.key)}
            >
              <StatusCardStudentIcon statusKey={c.key} />
              <div className="sc-bottom-row">
                <span className="sc-label-compact" title={c.label}>
                  {c.label}
                </span>
                <span className="sc-num-compact">{liveCount}</span>
              </div>
            </button>
          );
        })}
      </div>

      {!currGroup ? (
        <div className="card-box" style={{ padding: '32px 24px', textAlign: 'center', marginTop: 16 }}>
          <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--text-main)' }}>
            {isPlatformLoading ? "Guruhlar yuklanmoqda..." : "Hozircha biriktirilgan guruhlar yo'q"}
          </div>
          <div className="page-subtitle" style={{ marginTop: 6 }}>
            {isPlatformLoading
              ? "Ma'lumotlar tayyorlanmoqda, biroz kuting."
              : "Qabulxona yoki Admin sizga guruh biriktirishi bilan bu yerda paydo bo'ladi."}
          </div>
        </div>
      ) : (
      <div id="homeInterNationWorkspace">
        {/* TIER 2: Day Filter Pills */}
        <div className="in-day-switcher-row">
          <div className="in-day-pills-box">
            {[
              { id: 'today', label: `Bugun • ${todayName}` },
              { id: 'odd', label: 'Dush • Chor • Jum' },
              { id: 'even', label: 'Sesh • Pay • Shan' },
              { id: 'daily', label: 'Har kuni' },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                className={`in-day-pill ${homeBentoSched === pill.id ? 'active' : ''}`}
                onClick={() =>
                  setHomeBentoSched((prev) => (prev === pill.id ? 'all' : pill.id))
                }
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        {/* TIER 2: Group Selection Tabs (Group name + start time only) */}
        <div className="in-group-tabs-bar">
          {filteredGroups.length === 0 ? (
            <div className="in-group-empty-pill">
              Bugun ({todayName}) ushbu filtrda dars yo'q
            </div>
          ) : (
            filteredGroups.map((g) => {
              const startTime = (g.time || '').split(/[–-]/)[0].trim();
              return (
                <button
                  key={g.id}
                  type="button"
                  className={`in-group-tab ${g.id === currGroup.id ? 'active' : ''}`}
                  onClick={() => setActiveGroupId(g.id)}
                >
                  <Users size={16} strokeWidth={2.2} />
                  <div style={{ textAlign: 'left', lineHeight: 1.25 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span>{g.name}</span>
                      {g.isLive && <span className="in-group-tab-live-dot" title="Jonli dars faol" />}
                    </div>
                    <div
                      style={{
                        fontSize: 11.5,
                        color: 'var(--text-secondary)',
                        fontWeight: 700,
                        marginTop: 2,
                      }}
                    >
                      {startTime}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* 4 BENTO CARDS */}
        <div className="in-bento-4-grid">
          <div
            className="in-bento-card"
            style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
          >
            <button
              type="button"
              className="in-unit-nav-btn"
              onClick={prevUnit}
              title="Oldingi mavzu"
              aria-label="Oldingi mavzu"
            >
              <ChevronLeft size={16} strokeWidth={2.4} />
            </button>
            <button
              type="button"
              id="btnEditCurriculumHome"
              onClick={() => openCurriculumEditorModal(currGroup.id)}
              title="Dars jadvali va mavzuni tahrirlash"
              aria-label="Dars jadvali va mavzuni tahrirlash"
              style={{
                textAlign: 'center',
                flex: 1,
                minWidth: 0,
                background: 'transparent',
                border: 'none',
                padding: '2px 4px',
                cursor: 'pointer',
                color: 'inherit',
              }}
            >
              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--text-secondary)',
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                }}
              >
                <span
                  style={{
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {currGroup.level} • {currGroup.daysUz}
                </span>
                <Pencil size={11} style={{ flexShrink: 0, color: 'var(--accent-primary)' }} />
              </div>
              <div
                style={{
                  fontSize: 15,
                  fontWeight: 800,
                  marginTop: 4,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  color: 'var(--text-main)',
                }}
              >
                {displayUnitTitle}
              </div>
              {currGroup.time && (
                <div
                  style={{
                    fontSize: 11,
                    color: 'var(--text-secondary)',
                    fontWeight: 700,
                    marginTop: 2,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {currGroup.time} • {currGroup.room || '1-xona'}
                </div>
              )}
            </button>
            <button
              type="button"
              className="in-unit-nav-btn"
              onClick={nextUnit}
              title="Keyingi mavzu"
              aria-label="Keyingi mavzu"
            >
              <ChevronRight size={16} strokeWidth={2.4} />
            </button>
          </div>

          <div
            className="in-bento-card"
            id="bentoCardDone"
            style={{
              cursor: 'pointer',
              flexDirection: 'column',
              alignItems: 'stretch',
              justifyContent: 'space-between',
              gap: 8,
              ...(!journalOnlyNotDone ? { borderColor: '#10B981' } : {}),
            }}
            onClick={() => setJournalOnlyNotDone(false)}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, width: '100%' }}>
              <span
                style={{
                  fontSize: 12.5,
                  color: 'var(--text-secondary)',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                Bajarganlar
              </span>
              <span
                className="fin-capsule fin-shield"
                style={{ padding: '2px 8px', fontSize: 11, flexShrink: 0 }}
              >
                {donePct}%
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%' }}>
              <div style={{ fontSize: 22, fontWeight: 800, lineHeight: 1.1 }}>
                {hwDoneCount}{' '}
                <span
                  style={{
                    fontSize: 12.5,
                    fontWeight: 700,
                    color: 'var(--text-secondary)',
                  }}
                >
                  / {totalGrpCount} ta
                </span>
              </div>
              <div className="in-house-badge in-house-badge-green" aria-hidden="true">
                <Home size={20} strokeWidth={2.2} />
              </div>
            </div>

            <div
              style={{
                height: 6,
                background: 'var(--border)',
                borderRadius: 99,
                overflow: 'hidden',
                width: '100%',
              }}
            >
              <div
                style={{
                  width: `${donePct}%`,
                  height: '100%',
                  background: '#10B981',
                  borderRadius: 99,
                }}
              />
            </div>
          </div>

          <div
            className="in-bento-card"
            id="bentoCardNotDone"
            style={{
              cursor: 'pointer',
              flexDirection: 'column',
              alignItems: 'stretch',
              justifyContent: 'space-between',
              gap: 8,
              ...(journalOnlyNotDone ? { borderColor: '#E11D48' } : {}),
            }}
            onClick={() => setJournalOnlyNotDone((p) => !p)}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, width: '100%' }}>
              <span
                style={{
                  fontSize: 12.5,
                  color: 'var(--text-secondary)',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                Bajarmaganlar
              </span>
              <span
                className="fin-capsule fin-shield"
                style={{ padding: '2px 8px', fontSize: 11, flexShrink: 0 }}
              >
                {notDonePct}%
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%' }}>
              <div style={{ fontSize: 22, fontWeight: 800, lineHeight: 1.1 }}>
                {hwNotDoneCount}{' '}
                <span
                  style={{
                    fontSize: 12.5,
                    fontWeight: 700,
                    color: 'var(--text-secondary)',
                  }}
                >
                  ta
                </span>
              </div>
              <div className="in-house-badge in-house-badge-red" aria-hidden="true">
                <Home size={20} strokeWidth={2.2} />
              </div>
            </div>

            <div
              style={{
                height: 6,
                background: 'var(--border)',
                borderRadius: 99,
                overflow: 'hidden',
                width: '100%',
              }}
            >
              <div
                style={{
                  width: `${notDonePct}%`,
                  height: '100%',
                  background: '#E11D48',
                  borderRadius: 99,
                }}
              />
            </div>
          </div>

          <div className="in-bento-card">
            <div>
              <div
                style={{
                  fontSize: 12.5,
                  color: 'var(--text-secondary)',
                  fontWeight: 700,
                }}
              >
                Guruh natijasi
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  marginTop: 3,
                }}
              >
                <span style={{ fontSize: 23, fontWeight: 800 }}>{currGroup.rating}%</span>
                <span className="group-rank-pill" title="Guruhlar reytingidagi o'rni">
                  {groupRank} R
                </span>
              </div>
              <div
                style={{
                  fontSize: 12,
                  color: 'var(--text-secondary)',
                  marginTop: 3,
                  fontWeight: 700,
                }}
              >
                Davomat: <strong>{currGroup.attPct}%</strong>
              </div>
            </div>
            <svg width="52" height="52" viewBox="0 0 42 42" style={{ flexShrink: 0 }}>
              <circle
                cx="21"
                cy="21"
                r="15.915"
                fill="transparent"
                stroke="var(--border)"
                strokeWidth="4"
              />
              <circle
                cx="21"
                cy="21"
                r="15.915"
                fill="transparent"
                stroke="#10B981"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={`${currGroup.rating} ${100 - currGroup.rating}`}
                strokeDashoffset="25"
              />
              <text
                x="21"
                y="23.5"
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="800"
                fill="currentColor"
              >
                {currGroup.rating}%
              </text>
            </svg>
          </div>
        </div>

        {/* FULL MATRIX TABLE */}
        <div className="card-box" style={{ padding: '16px 18px' }}>
          <div className="matrix-toolbar-row">
            <div className="matrix-month-pill">
              <button
                type="button"
                id="btnPrevMonth"
                className="matrix-month-arrow"
                aria-label="Oldingi oy"
                onClick={() =>
                  setMonthIdx((prev) => (prev - 1 + MONTHS_UZ.length) % MONTHS_UZ.length)
                }
              >
                <ChevronLeft size={14} strokeWidth={2.4} />
              </button>
              <span className="matrix-month-label">{MONTHS_UZ[monthIdx]}</span>
              <button
                type="button"
                id="btnNextMonth"
                className="matrix-month-arrow"
                aria-label="Keyingi oy"
                onClick={() => setMonthIdx((prev) => (prev + 1) % MONTHS_UZ.length)}
              >
                <ChevronRight size={14} strokeWidth={2.4} />
              </button>
            </div>

            <div className="matrix-toolbar-right">
              <span
                className={`matrix-sched-badge ${isLessonLive ? 'is-live' : 'is-ready'}`}
                title={lessonEligibility.message}
              >
                {isLessonLive ? 'Jonli dars faol' : lessonEligibility.autoStartLabel || lessonEligibility.shortHint}
              </span>
              <button
                type="button"
                id="btnMergeUnits"
                className={`matrix-merge-btn ${isMergedActive ? 'is-active' : ''}`}
                onClick={openMergeUnitsModal}
              >
                <Layers size={14} strokeWidth={2.1} />
                <span>{isMergedActive ? 'Mavzu birlashgan' : 'Mavzu biriktirish'}</span>
              </button>

              <div className="matrix-quick-actions">
                <button
                  type="button"
                  id="btnToggleLessonHome"
                  className={`matrix-circle-btn ${isLessonLive ? 'is-live' : 'is-start'}`}
                  onClick={() => toggleGroupLiveMode(currGroup.id)}
                  title={isLessonLive ? 'Darsni yakunlash' : "Darsni qo'lda boshlash"}
                  aria-label={isLessonLive ? 'Darsni yakunlash' : 'Darsni boshlash'}
                >
                  {isLessonLive ? (
                    <Square size={12} strokeWidth={2.5} fill="currentColor" />
                  ) : (
                    <Play size={13} strokeWidth={2.4} fill="currentColor" />
                  )}
                </button>
                <button
                  type="button"
                  id="btnMarkAllPresentHome"
                  className={`matrix-circle-btn is-check ${!isLessonLive ? 'is-locked' : ''}`}
                  onClick={() => markAllPresentInGroup(currGroup.id)}
                  title={
                    isLessonLive
                      ? 'Barchasi keldi'
                      : attendanceEligibility.message
                  }
                  aria-label="Barchasi keldi"
                >
                  <Check size={14} strokeWidth={2.6} />
                </button>
              </div>
            </div>
          </div>

          {isLessonLive && unmarkedReminder.unmarkedCount > 0 && (
            <div
              role="status"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
                padding: '10px 14px',
                marginBottom: 12,
                borderRadius: 12,
                border: '1px solid var(--border)',
                background: 'var(--bg-secondary)',
                color: 'var(--text-primary)',
                fontSize: 13,
                fontWeight: 700,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Bell size={16} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
                <span>{unmarkedReminder.reminderText}</span>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-green"
                onClick={() => markAllPresentInGroup(currGroup.id)}
              >
                Barchasini belgilash
              </button>
            </div>
          )}

          <div className="home-desktop-matrix">
          <div className="gradebook-scroll-wrap">
            <table className="gradebook-table" style={{ minWidth: isLessonLive ? 980 : 820 }}>
              <thead>
                <tr>
                  <th style={{ width: 215 }}>O'quvchi ({matrixStudents.length})</th>
                  <th className="matrix-flag-th" style={{ width: 54, textAlign: 'center' }}>
                    <div className="matrix-flag-th-inner">
                      <span className="matrix-flag-badge flag-xavf">
                        <AlertCircle size={13} strokeWidth={2.5} />
                      </span>
                      <span>Xavf</span>
                    </div>
                  </th>
                  <th className="matrix-flag-th" style={{ width: 58, textAlign: 'center' }}>
                    <div className="matrix-flag-th-inner">
                      <span className="matrix-flag-badge flag-nazorat">
                        <AlertTriangle size={13} strokeWidth={2.5} />
                      </span>
                      <span>Nazorat</span>
                    </div>
                  </th>
                  {isLessonLive && (
                    <>
                      <th style={{ width: 210 }}>Davomat</th>
                      <th style={{ width: 76 }}>Tanga</th>
                    </>
                  )}
                  {calendarCols.map((col, idx) => {
                    const isFirst = idx === 0;
                    const isLast = idx === calendarCols.length - 1;
                    const thCls =
                      col.type === 'holiday'
                        ? 'matrix-date-th matrix-holiday-th'
                        : col.type === 'active'
                        ? 'matrix-date-th matrix-active-th'
                        : col.type === 'main'
                        ? 'matrix-date-th matrix-main-th'
                        : col.type === 'mock'
                        ? 'matrix-date-th matrix-mock-th'
                        : 'matrix-date-th';

                    return (
                      <th
                        key={col.date}
                        className={thCls}
                        style={{
                          textAlign: 'center',
                          ...(isFirst ? { borderRadius: '8px 0 0 0' } : {}),
                          ...(isLast ? { borderRadius: '0 8px 0 0' } : {}),
                        }}
                      >
                        <div style={{ fontSize: 10.5, fontWeight: 800, whiteSpace: 'nowrap' }}>
                          {col.date}
                        </div>
                        {col.type === 'pair' ? (
                          <div className="matrix-subcol-labels">
                            <span>{col.leftLabel}</span>
                            <span>{col.rightLabel}</span>
                          </div>
                        ) : col.type === 'mergeable' && isMergedActive ? (
                          <div className="matrix-subcol-labels">
                            <span>{col.label}</span>
                            <span>{col.mergedLabel}</span>
                          </div>
                        ) : (
                          <div style={{ fontSize: 10, opacity: 0.88, marginTop: 2 }}>
                            {col.label}
                          </div>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {matrixStudents.length === 0 ? (
                  <tr>
                    <td
                      colSpan={3 + (isLessonLive ? 2 : 0) + calendarCols.length}
                      style={{
                        textAlign: 'center',
                        padding: '32px 16px',
                        color: 'var(--text-secondary)',
                        fontWeight: 700,
                        fontSize: 13.5,
                      }}
                    >
                      Hozircha o&apos;quvchilar qo&apos;shilmagan — 0 ta o&apos;quvchi
                    </td>
                  </tr>
                ) : null}
                {matrixStudents.map((s, idx) => {
                  const rowScores =
                    Array.isArray(s.scores) && s.scores.length === 5
                      ? s.scores
                      : [
                          Math.min(100, Math.max(40, s.rating - 6)),
                          Math.min(100, Math.max(45, s.rating - 3)),
                          Math.min(100, Math.max(38, s.rating - 4)),
                          Math.min(100, Math.max(42, s.rating - 2)),
                          s.hwDone ? s.rating : 0,
                        ];

                  return (
                    <tr key={s.id}>
                      <td>
                        <div
                          onClick={() => openStudentProfileDrawer(s.id)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            cursor: 'pointer',
                          }}
                        >
                          <span
                            style={{
                              fontWeight: 800,
                              color: 'var(--text-secondary)',
                              width: 16,
                              fontSize: 12,
                            }}
                          >
                            {idx + 1}
                          </span>
                          {(s.avatar || '').trim() ? (
                            <img
                              src={s.avatar}
                              alt={s.name}
                              style={{
                                width: 34,
                                height: 34,
                                borderRadius: 10,
                                objectFit: 'cover',
                                border: '1.5px solid var(--border)',
                                flexShrink: 0,
                              }}
                            />
                          ) : (
                            <div
                              aria-hidden="true"
                              style={{
                                width: 34,
                                height: 34,
                                borderRadius: 10,
                                background: 'rgba(79, 70, 229, 0.12)',
                                color: '#4F46E5',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontWeight: 800,
                                fontSize: 12.5,
                                border: '1.5px solid rgba(79, 70, 229, 0.18)',
                                flexShrink: 0,
                              }}
                            >
                              {(s.name || 'O')
                                .trim()
                                .split(/\s+/)
                                .slice(0, 2)
                                .map((p) => p[0]?.toUpperCase() || '')
                                .join('')}
                            </div>
                          )}
                          <div style={{ minWidth: 0 }}>
                            <div
                              style={{
                                fontWeight: 800,
                                fontSize: 13,
                                color: 'var(--text-main)',
                                whiteSpace: 'nowrap',
                                display: 'flex',
                                alignItems: 'center',
                                gap: 6,
                              }}
                            >
                              <span>{s.name}</span>
                              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                                {s.id}
                              </span>
                            </div>
                            <div
                              style={{
                                fontSize: 11,
                                color: 'var(--text-secondary)',
                                fontWeight: 600,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {formatStudentParentLabel(s) || s.parentName || s.phone || '—'}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Xavf (!) column */}
                      <td style={{ textAlign: 'center' }}>
                        <button
                          type="button"
                          id={`btn-xavf-${s.id}`}
                          aria-label={`${s.name} Xavf guruhi`}
                          aria-pressed={Boolean(s.isPotentialFail)}
                          className={`matrix-risk-btn ${s.isPotentialFail ? 'is-xavf-on' : ''}`}
                          onClick={() => toggleStudentRiskFlag(s.id, 'xavf')}
                          title="Xavf guruhiga belgilash"
                        >
                          <AlertCircle size={15} strokeWidth={2.2} />
                        </button>
                      </td>

                      {/* Nazorat (⚠) column */}
                      <td style={{ textAlign: 'center' }}>
                        <button
                          type="button"
                          id={`btn-nazorat-${s.id}`}
                          aria-label={`${s.name} Nazorat`}
                          aria-pressed={Boolean(s.isWatchlist)}
                          className={`matrix-risk-btn ${s.isWatchlist ? 'is-nazorat-on' : ''}`}
                          onClick={() => toggleStudentRiskFlag(s.id, 'nazorat')}
                          title="Nazorat ostiga olish"
                        >
                          <AlertTriangle size={15} strokeWidth={2.2} />
                        </button>
                      </td>

                      {isLessonLive && (
                        <>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                              <div className="att-segment-group">
                                <button
                                  type="button"
                                  className={`att-seg-btn seg-present ${
                                    s.att === 'present' ? 'active' : ''
                                  }`}
                                  onClick={() => setStudentAttendance(s.id, 'present', '')}
                                >
                                  Keldi
                                </button>
                                <button
                                  type="button"
                                  className={`att-seg-btn seg-late ${
                                    s.att === 'late' ? 'active' : ''
                                  }`}
                                  onClick={() => {
                                    if (!isLessonLive) {
                                      showToast(attendanceEligibility.message, 'warning');
                                      return;
                                    }
                                    openAttendanceReasonModal(s.id, 'late');
                                  }}
                                >
                                  Kech
                                </button>
                                <button
                                  type="button"
                                  className={`att-seg-btn ${
                                    s.att === 'excused' ? 'active' : ''
                                  }`}
                                  style={
                                    s.att === 'excused'
                                      ? { background: '#4338CA', color: '#FFF' }
                                      : {}
                                  }
                                  onClick={() => {
                                    if (!isLessonLive) {
                                      showToast(attendanceEligibility.message, 'warning');
                                      return;
                                    }
                                    openAttendanceReasonModal(s.id, 'excused');
                                  }}
                                >
                                  Sabab
                                </button>
                                <button
                                  type="button"
                                  className={`att-seg-btn seg-absent ${
                                    s.att === 'absent' ? 'active' : ''
                                  }`}
                                  onClick={() =>
                                    setStudentAttendance(
                                      s.id,
                                      'absent',
                                      'Kelmadi — Qabulxonaga yuborildi'
                                    )
                                  }
                                >
                                  Yo'q
                                </button>
                              </div>
                              {s.attReason && (
                                <div
                                  style={{
                                    fontSize: 11,
                                    fontWeight: 700,
                                    color: 'var(--text-secondary)',
                                  }}
                                >
                                  {s.attReason}
                                </div>
                              )}
                            </div>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="act-svg-btn"
                              onClick={() => openCoinRewardModal(s.id)}
                              title="Tanga berish"
                            >
                              <Coins size={12} strokeWidth={2.2} />
                              <span>+{s.coins}</span>
                            </button>
                          </td>
                        </>
                      )}

                      {calendarCols.map((col) => {
                        if (col.type === 'holiday') {
                          return (
                            <td
                              key={col.date}
                              className="matrix-holiday-td"
                              style={{ textAlign: 'center' }}
                              title="Bayram / dam olish kuni"
                            >
                              <span className="matrix-holiday-dash">—</span>
                            </td>
                          );
                        }

                        const rawSc = rowScores[col.scoreIdx ?? 0] ?? s.rating;
                        const sc = getScoreForMonth(rawSc);

                        if (col.type === 'pair') {
                          const testSc = sc > 0 ? Math.max(40, Math.min(100, sc - 4)) : 0;
                          return (
                            <td key={col.date} style={{ textAlign: 'center' }}>
                              <div className="matrix-pair-bubbles">
                                <span
                                  className={`score-bubble ${getBubbleCls(testSc)}`}
                                  onClick={() => openScoreXrayModal(s.id, testSc)}
                                >
                                  {testSc}
                                </span>
                                <span
                                  className={`score-bubble ${getBubbleCls(sc)}`}
                                  onClick={() => openScoreXrayModal(s.id, sc)}
                                >
                                  {sc}
                                </span>
                              </div>
                            </td>
                          );
                        }

                        if (col.type === 'mergeable' && isMergedActive) {
                          const secondSc = sc > 0 ? Math.min(100, sc + 3) : 0;
                          return (
                            <td key={col.date} style={{ textAlign: 'center' }}>
                              <div className="matrix-pair-bubbles is-merged-ring">
                                <span
                                  className={`score-bubble ${getBubbleCls(sc)}`}
                                  onClick={() => openScoreXrayModal(s.id, sc)}
                                >
                                  {sc}
                                </span>
                                <span
                                  className={`score-bubble ${getBubbleCls(secondSc)}`}
                                  onClick={() => openScoreXrayModal(s.id, secondSc)}
                                >
                                  {secondSc}
                                </span>
                              </div>
                            </td>
                          );
                        }

                        if (col.type === 'active') {
                          const hasRiskRing = Boolean(s.isWatchlist || s.isPotentialFail);
                          return (
                            <td key={col.date} style={{ textAlign: 'center' }}>
                              <div className="matrix-active-cell">
                                <span
                                  className={`score-bubble ${getBubbleCls(sc)} ${
                                    hasRiskRing ? 'sb-ring-warn' : ''
                                  }`}
                                  onClick={() => openScoreXrayModal(s.id, sc)}
                                >
                                  {sc}
                                </span>
                                {s.appeal && (
                                  <span
                                    className="score-appeal-dot"
                                    title="Qayta tekshirish / izoh mavjud"
                                  />
                                )}
                              </div>
                            </td>
                          );
                        }

                        return (
                          <td key={col.date} style={{ textAlign: 'center' }}>
                            <span
                              className={`score-bubble ${getBubbleCls(sc)}`}
                              onClick={() => openScoreXrayModal(s.id, sc)}
                            >
                              {sc}
                            </span>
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

          <div className="home-mobile-roster">
            {!isLessonLive && (
              <div className="mob-home-sched-banner">
                <Lock size={14} style={{ flexShrink: 0 }} />
                <span>
                  {lessonEligibility.allowed
                    ? `Yo'qlama uchun darsni boshlang (${currGroup.time})`
                    : lessonEligibility.message}
                </span>
              </div>
            )}

            <div className="mob-home-cards-list">
              {matrixStudents.length === 0 && (
                <div
                  className="mob-home-student-card"
                  style={{
                    textAlign: 'center',
                    padding: '24px 16px',
                    color: 'var(--text-secondary)',
                    fontWeight: 700,
                    fontSize: 13,
                  }}
                >
                  Hozircha o&apos;quvchilar qo&apos;shilmagan — 0 ta o&apos;quvchi
                </div>
              )}
              {matrixStudents.map((s) => {
                const bubbleCls = getBubbleCls(s.rating);
                return (
                  <div key={`mob-home-${s.id}`} className="mob-home-student-card">
                    <div className="mob-home-card-top">
                      <button
                        type="button"
                        className="mob-home-student-trigger"
                        onClick={() => openStudentProfileDrawer(s.id)}
                      >
                        {(s.avatar || '').trim() ? (
                          <img src={s.avatar} alt={s.name} className="mob-home-avatar" />
                        ) : (
                          <div
                            aria-hidden="true"
                            className="mob-home-avatar"
                            style={{
                              background: 'rgba(79, 70, 229, 0.12)',
                              color: '#4F46E5',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontWeight: 800,
                              fontSize: 13,
                            }}
                          >
                            {(s.name || 'O')
                              .trim()
                              .split(/\s+/)
                              .slice(0, 2)
                              .map((p) => p[0]?.toUpperCase() || '')
                              .join('')}
                          </div>
                        )}
                        <div className="mob-home-student-info">
                          <div className="mob-home-student-name">{s.name}</div>
                          <div className="mob-home-student-sub">
                            {s.id} • {s.hwDone ? 'Vazifa bor' : 'Topshirmagan'} • {s.coins || 0} tanga
                          </div>
                        </div>
                      </button>

                      <div className="mob-home-card-actions">
                        <button
                          type="button"
                          aria-label={`${s.name} Xavf`}
                          className={`matrix-risk-btn ${s.isPotentialFail ? 'is-xavf-on' : ''}`}
                          onClick={() => toggleStudentRiskFlag(s.id, 'xavf')}
                        >
                          <AlertCircle size={14} />
                        </button>
                        <button
                          type="button"
                          aria-label={`${s.name} Nazorat`}
                          className={`matrix-risk-btn ${s.isWatchlist ? 'is-nazorat-on' : ''}`}
                          onClick={() => toggleStudentRiskFlag(s.id, 'nazorat')}
                        >
                          <AlertTriangle size={14} />
                        </button>
                        <button
                          type="button"
                          className={`score-bubble ${bubbleCls}`}
                          onClick={() => openScoreXrayModal(s.id, s.rating)}
                          title="Natijani ko'rish"
                        >
                          {s.rating}
                        </button>
                      </div>
                    </div>

                    <div className={`mob-home-att-bar ${!isLessonLive ? 'is-locked' : ''}`}>
                      {[
                        { key: 'present', label: 'Keldi', cls: 'seg-present' },
                        { key: 'late', label: 'Kech', cls: 'seg-late' },
                        { key: 'excused', label: 'Sabab', cls: 'seg-excused' },
                        { key: 'absent', label: "Yo'q", cls: 'seg-absent' },
                      ].map((opt) => (
                        <button
                          key={opt.key}
                          type="button"
                          className={`mob-home-att-btn ${opt.cls} ${s.att === opt.key ? 'active' : ''}`}
                          onClick={() => {
                            if (!isLessonLive) {
                              showToast(attendanceEligibility.message, 'warning');
                              return;
                            }
                            if (opt.key === 'present') {
                              setStudentAttendance(s.id, 'present', '');
                            } else if (opt.key === 'absent') {
                              setStudentAttendance(s.id, 'absent', 'Kelmadi — Qabulxonaga yuborildi');
                            } else {
                              openAttendanceReasonModal(s.id, opt.key);
                            }
                          }}
                        >
                          {opt.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="mob-home-coin-btn"
                        onClick={() => openCoinRewardModal(s.id)}
                        aria-label={`${s.name} ga tanga berish`}
                      >
                        <Coins size={13} />
                        <span>+{s.coins || 0}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      )}
    </section>
  );
}
