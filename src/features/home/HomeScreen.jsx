import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { usePlatform } from '../platform/PlatformContext';
import { STATUS_CARDS_META } from '../platform/mockData';
import TeacherTrialsCard from './TeacherTrialsCard';
import {
  computeHomeKpiCounts,
  evaluateLessonStartEligibility,
  evaluateAttendanceEligibility,
  getUnmarkedAttendanceReminder,
  formatStudentParentLabel,
} from '../finance/financeUtils';
import {
  fetchBookUnitKits,
  fetchGroupLibraryBooks,
} from '../../services/nvidiaAiService';
import {
  buildAdaptivePacingSchedule,
  buildJournalCalendarFromSchedule,
  normalizeGroupBook,
  resolveFirstEffectiveLessonDate,
} from '../lessons/curriculumPlanner';
import {
  readCachedBookUnitKits,
  readCachedGroupLessons,
  writeCachedBookUnitKits,
  writeCachedGroupLessons,
} from '../lessons/MyLessonsScreen';
import { readGroupPacingMode } from '../lessons/GroupScheduleAndBooksModal';
import {
  Users,
  UserPlus,
  Award,
  UserX,
  ShieldAlert,
  Wallet,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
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
  BookOpen,
  Clock,
} from 'lucide-react';
import {
  resolveNearestLessonFocus,
  matchesLiveSessionGroup,
  filterGroupsByScheduleTab,
} from './homeScheduleUtils';

const UZ_MONTH_NAMES = [
  'Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun',
  'Iyul', 'Avgust', 'Sentyabr', 'Oktyabr', 'Noyabr', 'Dekabr',
];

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

const KPI_CARD_STYLES = {
  total: {
    icon: Users,
    iconColor: '#3730A3',
    badgeBg: 'rgba(79, 70, 229, 0.12)',
    caption: (n) => (n > 0 ? 'Barcha faol guruhlar' : "O'quvchilar ro'yxati"),
  },
  new_trial: {
    icon: UserPlus,
    iconColor: '#D97706',
    badgeBg: 'rgba(217, 119, 6, 0.13)',
    caption: (n) => (n > 0 ? 'Sinov jarayonida' : 'Yangi sinov yo‘q'),
  },
  green_list: {
    icon: Award,
    iconColor: '#059669',
    badgeBg: 'rgba(5, 150, 105, 0.12)',
    caption: (n) => (n > 0 ? 'Yuqori natijali' : 'Maqsad sari'),
  },
  potential_fail: {
    icon: AlertCircle,
    iconColor: '#EA580C',
    badgeBg: 'rgba(234, 88, 12, 0.12)',
    caption: (n) => (n > 0 ? 'Alohida e’tibor' : 'Xavf kuzatilmadi'),
  },
  absent: {
    icon: UserX,
    iconColor: '#E11D48',
    badgeBg: 'rgba(225, 29, 72, 0.12)',
    caption: (n) => (n > 0 ? 'Bugungi yo‘qlama' : 'Barchasi darsda'),
  },
  red_list: {
    icon: ShieldAlert,
    iconColor: '#BE123C',
    badgeBg: 'rgba(190, 18, 60, 0.12)',
    caption: (n) => (n > 0 ? 'Ko‘mak darsi kerak' : 'Nazorat tinch'),
  },
  black_list: {
    icon: Wallet,
    iconColor: '#4338CA',
    badgeBg: 'rgba(67, 56, 202, 0.12)',
    caption: (n) => (n > 0 ? 'To‘lov kutilmoqda' : 'Qarzdorlik yo‘q'),
  },
};

export default function HomeScreen() {
  const {
    groups,
    students,
    curriculumUnits,
    calendarColsByMonth,
    isPlatformLoading,
    platformLoadError,
    refreshPlatformState,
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
    openClassroomReader,
    jumpToFinanceTab,
    showToast,
    activeLiveSession,
    formattedLiveCountdown,
    serverTimeMeta,
    getSyncedNow,
  } = usePlatform();

  const [homeBentoSched, setHomeBentoSched] = useState('today');
  const [monthOffset, setMonthOffset] = useState(0);
  const [clockTick, setClockTick] = useState(0);
  const [groupBooksList, setGroupBooksList] = useState([]);
  const [unitKitsByBookId, setUnitKitsByBookId] = useState({});
  const [bookPopoverOpen, setBookPopoverOpen] = useState(false);
  const [bookPopoverPos, setBookPopoverPos] = useState(null);
  const bookPopoverRef = useRef(null);
  const bookPopoverMenuRef = useRef(null);
  const userManuallySelectedRef = useRef(false);

  // Keep synced clock fresh every 60s and whenever the teacher returns to the app tab/window
  useEffect(() => {
    const bump = () => setClockTick((t) => t + 1);
    const intervalId = setInterval(bump, 60_000);
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        bump();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    return () => {
      clearInterval(intervalId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, []);

  const syncedNow = useMemo(
    () => (typeof getSyncedNow === 'function' ? getSyncedNow() : new Date()),
    // Re-evaluate when serverTimeMeta synchronizes or clockTick advances
    [getSyncedNow, serverTimeMeta?.serverTimeMs, clockTick]
  );

  const nearestFocus = useMemo(
    () => resolveNearestLessonFocus(groups, syncedNow, activeLiveSession),
    [groups, syncedNow, activeLiveSession]
  );

  // Automatically open the currently LIVE or nearest upcoming lesson (and its schedule tab)
  // until the teacher manually clicks a different tab or group card.
  useEffect(() => {
    if (userManuallySelectedRef.current || groups.length === 0) return;
    if (nearestFocus.recommendedTab) {
      setHomeBentoSched(nearestFocus.recommendedTab);
    }
    if (nearestFocus.group?.id) {
      setActiveGroupId(nearestFocus.group.id);
    }
  }, [
    groups.length,
    nearestFocus.group?.id,
    nearestFocus.recommendedTab,
    setActiveGroupId,
  ]);

  // Strictly chronological by lesson start time so new & live groups always appear in exact time order
  const filteredGroups = useMemo(
    () => filterGroupsByScheduleTab(groups, homeBentoSched, syncedNow, activeLiveSession),
    [groups, homeBentoSched, syncedNow, activeLiveSession]
  );

  const homeGroupId = filteredGroups.some((g) => g.id === activeGroupId)
    ? activeGroupId
    : filteredGroups[0]?.id || activeGroupId;

  const currGroup = groups.find((g) => g.id === homeGroupId) || groups[0] || null;
  const displayUnitTitle = currGroup?.unitCode || 'Unit 1';
  const isLessonLive = matchesLiveSessionGroup(currGroup, activeLiveSession);
  const lessonEligibility = evaluateLessonStartEligibility(currGroup);
  const attendanceEligibility = evaluateAttendanceEligibility(currGroup);

  useEffect(() => {
    setBookPopoverOpen(false);
  }, [currGroup?.id]);

  useEffect(() => {
    if (!bookPopoverOpen) {
      setBookPopoverPos(null);
      return undefined;
    }
    const updatePosition = () => {
      const el = bookPopoverRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const width = Math.max(rect.width, 260);
      const maxLeft = Math.max(12, window.innerWidth - width - 12);
      const left = Math.min(Math.max(12, rect.left), maxLeft);
      setBookPopoverPos({
        top: rect.bottom + 8,
        left,
        width,
      });
    };
    updatePosition();
    const onOutside = (ev) => {
      const inTrigger = bookPopoverRef.current && bookPopoverRef.current.contains(ev.target);
      const inMenu = bookPopoverMenuRef.current && bookPopoverMenuRef.current.contains(ev.target);
      if (!inTrigger && !inMenu) {
        setBookPopoverOpen(false);
      }
    };
    const onKey = (ev) => {
      if (ev.key === 'Escape') setBookPopoverOpen(false);
    };
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [bookPopoverOpen]);

  // Hydrate active group's books & ALL attached books' unit kits from shared 0ms cache
  useEffect(() => {
    const gid = currGroup?.id;
    if (!gid) {
      setGroupBooksList([]);
      setUnitKitsByBookId({});
      return undefined;
    }
    let active = true;
    const cached = readCachedGroupLessons(gid);
    const loadBooksAndKits = async () => {
      let books = Array.isArray(cached?.books) ? cached.books : null;
      if (!books) {
        const fetched = await fetchGroupLibraryBooks(gid, 'group').catch(() => []);
        books = Array.isArray(fetched) ? fetched.map(normalizeGroupBook) : [];
        writeCachedGroupLessons(gid, { books, progress: cached?.progress || null });
      }
      if (!active) return;
      const ownBooks = books.filter((b) => b?.id && b.isCenterBook !== true);
      setGroupBooksList(ownBooks);
      if (ownBooks.length === 0) {
        setUnitKitsByBookId({});
        return;
      }
      const nextKitsMap = {};
      const missingIds = [];
      for (const bk of ownBooks) {
        const ck = readCachedBookUnitKits(bk.id);
        if (Array.isArray(ck) && ck.length > 0) {
          nextKitsMap[bk.id] = ck;
        } else {
          missingIds.push(bk.id);
        }
      }
      setUnitKitsByBookId((prev) => ({ ...prev, ...nextKitsMap }));
      if (missingIds.length === 0) return;

      const fetchedEntries = await Promise.all(
        missingIds.map(async (bookId) => {
          const res = await fetchBookUnitKits(bookId).catch(() => ({ kits: [] }));
          const list = Array.isArray(res?.kits) ? res.kits : [];
          if (list.length > 0) writeCachedBookUnitKits(bookId, list);
          return [bookId, list];
        })
      );
      if (!active) return;
      setUnitKitsByBookId((prev) => {
        const updated = { ...prev };
        for (const [bid, list] of fetchedEntries) {
          if (list.length > 0 || !updated[bid]) {
            updated[bid] = list;
          }
        }
        return updated;
      });
    };
    void loadBooksAndKits();
    return () => {
      active = false;
    };
  }, [currGroup?.id]);

  // Live countdown now comes directly from PlatformContext single source of truth (never resets on tab switch)

  const primaryBook = useMemo(() => {
    return (
      groupBooksList.find((b) => (b.bookType || b.book_type) === 'main_textbook') ||
      groupBooksList.find((b) => b.isPrimary) ||
      groupBooksList[0] ||
      null
    );
  }, [groupBooksList]);

  const primaryKits = useMemo(
    () => (primaryBook?.id ? unitKitsByBookId[primaryBook.id] || [] : []),
    [primaryBook?.id, unitKitsByBookId]
  );

  const activeUnitNum = Math.max(
    1,
    Number(currGroup?.currentUnit || String(currGroup?.unitCode || '').match(/(\d+)/)?.[1] || 1)
  );

  const activeUnitKit = useMemo(() => {
    return (
      primaryKits.find((k) => Number(k?.unit_number) === activeUnitNum) ||
      primaryKits[0] ||
      null
    );
  }, [primaryKits, activeUnitNum]);

  const handleOpenBookAtUnit = (targetPage, targetUnitNum, targetTitle, targetBook = primaryBook) => {
    const bookToOpen = targetBook || primaryBook;
    if (!bookToOpen || typeof openClassroomReader !== 'function') return;
    openClassroomReader(bookToOpen, {
      groupBooks: groupBooksList,
      initialPage: Math.max(1, Number(targetPage) || 1),
      unitNumber: Number(targetUnitNum) || activeUnitNum,
      unitTitle: targetTitle || activeUnitKit?.unit_title || displayUnitTitle,
    });
  };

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

  const selectedMonthDate = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  }, [monthOffset]);

  const selectedMonthLabel = `${UZ_MONTH_NAMES[selectedMonthDate.getMonth()]} ${selectedMonthDate.getFullYear()}`;
  const selectedMonthStartIso = `${selectedMonthDate.getFullYear()}-${String(
    selectedMonthDate.getMonth() + 1
  ).padStart(2, '0')}-01`;

  // Build real weekly-schedule calendar columns synced with selected month & group's real schedule days
  const adaptiveBookCalendarCols = useMemo(() => {
    if (!currGroup) return null;
    const pacingMode = readGroupPacingMode(currGroup?.id);
    const maxKitUnit = primaryKits.reduce((mx, k) => Math.max(mx, Number(k?.unit_number) || 0), 0);
    const rawTargetStartUnit = Math.max(1, activeUnitNum + monthOffset * 4);
    const startingUnitForMonth =
      primaryKits.length > 0 && maxKitUnit > 0
        ? Math.max(1, Math.min(maxKitUnit, rawTargetStartUnit))
        : rawTargetStartUnit;

    const effectiveUnits =
      primaryKits.length > 0
        ? primaryKits
        : Array.from({ length: 12 }, (_, idx) => {
            const uNum = startingUnitForMonth + idx;
            return {
              unit_number: uNum,
              unit_title: `Unit ${uNum}`,
              page_start: 1,
              page_end: 6,
              page_range: '',
            };
          });

    const schedInput =
      Array.isArray(currGroup?.daysList) && currGroup.daysList.length > 0
        ? currGroup.daysList
        : currGroup?.sched || currGroup?.daysUz || 'odd';
    const cleanGroupStart = String(currGroup?.startDate || currGroup?.start_date || '').slice(0, 10);
    const effectiveStartIso =
      monthOffset === 0
        ? resolveFirstEffectiveLessonDate({
            scheduleDays: schedInput,
            groupStartDateIso: cleanGroupStart || null,
            bookStartDateIso: primaryBook?.startDateIso || null,
            lessonTime: currGroup?.time || currGroup?.startTime || null,
            lessonDurationMin: currGroup?.durationMin || null,
            isLive: Boolean(currGroup?.isLive || isLessonLive),
          }).dateIso
        : cleanGroupStart &&
            cleanGroupStart.slice(0, 7) === selectedMonthStartIso.slice(0, 7) &&
            cleanGroupStart > selectedMonthStartIso
          ? cleanGroupStart
          : selectedMonthStartIso;

    const schedule = buildAdaptivePacingSchedule({
      units: effectiveUnits,
      scheduleDays: Array.isArray(schedInput) ? schedInput.join(',') : schedInput,
      startDateIso: effectiveStartIso,
      startingUnit: startingUnitForMonth,
      pacingMode,
      includeWeeklyTests: true,
    });
    const cols = buildJournalCalendarFromSchedule(
      schedule,
      monthOffset === 0 ? activeUnitNum : startingUnitForMonth
    );
    return cols.length > 0 ? cols : null;
  }, [currGroup, primaryBook?.startDateIso, isLessonLive, primaryKits, activeUnitNum, monthOffset, selectedMonthStartIso]);

  const fallbackMonthIdx = ((monthOffset + 1) % 3 + 3) % 3;
  const calendarCols =
    adaptiveBookCalendarCols ||
    calendarColsByMonth?.[fallbackMonthIdx] ||
    MONTH_CALENDAR_COLS[fallbackMonthIdx] ||
    MONTH_CALENDAR_COLS[1];
  const isMergedActive = Boolean(
    mergedUnitsText || (Array.isArray(currGroup?.mergedUnitCodes) && currGroup.mergedUnitCodes.length > 1)
  );
  const todayIso = (() => {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(new Date());
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  })();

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
      {/* 7 Hand-Crafted KPI Cards with Distinct Soft-Tinted Icon Badges */}
      <div className="status-cards-grid" id="home8StatusCards">
        {STATUS_CARDS_META.map((c) => {
          const liveCount = dynamicStatusCounts[c.key] ?? 0;
          const styleMeta = KPI_CARD_STYLES[c.key] || KPI_CARD_STYLES.total;
          const KpiIcon = styleMeta.icon;
          const captionText = styleMeta.caption(liveCount);
          return (
            <button
              key={c.key}
              type="button"
              id={`home-status-card-${c.key}`}
              className="status-card"
              onClick={() => handleStatusCardClick(c.key)}
            >
              <div className="sc-kpi-top">
                <span className="sc-num-compact">{liveCount}</span>
                <span
                  className="sc-icon-badge"
                  style={{
                    backgroundColor: styleMeta.badgeBg,
                    color: styleMeta.iconColor,
                  }}
                  aria-hidden="true"
                >
                  <KpiIcon size={18} strokeWidth={2.2} />
                </span>
              </div>
              <div className="sc-kpi-body">
                <span className="sc-label-compact" title={c.label}>
                  {c.label}
                </span>
                <span className="sc-caption-compact" title={captionText}>
                  {captionText}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      <TeacherTrialsCard />

      {platformLoadError && (
        <div
          role="alert"
          className="card-box"
          style={{
            padding: '16px 20px',
            marginTop: 14,
            border: '1px solid rgba(225, 29, 72, 0.35)',
            background: 'rgba(225, 29, 72, 0.06)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <AlertCircle size={18} style={{ color: '#E11D48', flexShrink: 0 }} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-main)' }}>
                Ma&apos;lumotlarni yuklashda xatolik
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
                {platformLoadError}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => refreshPlatformState()}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-rose-600 text-white text-[13px] font-semibold hover:bg-rose-700 transition cursor-pointer"
          >
            Qayta yuklash
          </button>
        </div>
      )}

      {!currGroup ? (
        <div className="card-box" style={{ padding: '32px 24px', textAlign: 'center', marginTop: 16 }}>
          <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--text-main)' }}>
            {isPlatformLoading
              ? "Guruhlar yuklanmoqda..."
              : platformLoadError
              ? "Guruhlar yuklanmadi"
              : "Hozircha biriktirilgan guruhlar yo'q"}
          </div>
          <div className="page-subtitle" style={{ marginTop: 6 }}>
            {isPlatformLoading
              ? "Ma'lumotlar tayyorlanmoqda, biroz kuting."
              : platformLoadError
              ? platformLoadError
              : "Qabulxona yoki Admin sizga guruh biriktirishi bilan bu yerda paydo bo'ladi."}
          </div>
        </div>
      ) : (
      <div id="homeInterNationWorkspace">
        {/* Centered Schedule Capsule + Full-Width Adaptive Chronological Group Bar */}
        {groups.length > 0 && (
          <div
            data-testid="home-group-switcher"
            className="mb-4 flex flex-col items-center gap-3.5 w-full"
          >
            {/* Large Centered Capsule Schedule Filter */}
            <div className="flex items-center justify-center w-full">
              <div
                role="tablist"
                aria-label="Guruhlar jadvali filtri"
                className="inline-flex items-center justify-center flex-nowrap overflow-x-auto gap-1 rounded-full border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0F1420] p-1.5 shadow-[0_6px_22px_rgba(15,23,42,0.06)] dark:shadow-none max-w-full"
              >
                {[
                  { id: 'today', label: 'Bugungi darslarim' },
                  { id: 'odd', label: 'Du · Chor · Ju' },
                  { id: 'even', label: 'Se · Pay · Sha' },
                  { id: 'daily', label: 'Har kuni' },
                ].map((tab) => {
                  const isActive = homeBentoSched === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      data-testid={`home-sched-filter-${tab.id}`}
                      onClick={() => {
                        userManuallySelectedRef.current = true;
                        setHomeBentoSched(tab.id);
                      }}
                      className={`h-9 sm:h-11 px-3.5 sm:px-6 rounded-full text-[12px] sm:text-[14px] font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'bg-[#4F46E5] text-white shadow-[0_4px_14px_rgba(79,70,229,0.35)]'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/70 dark:hover:bg-white/[0.05]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Full-Width Adaptive Segmented Group Strip (fewer groups = wider, more groups = compact) */}
            {filteredGroups.length === 0 ? (
              <div className="w-full text-center rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-slate-100/80 dark:bg-[#0F1420] px-5 py-4 text-[13.5px] font-semibold text-slate-500 dark:text-slate-400">
                Ushbu kunlar uchun dars rejalashtirilmagan.
              </div>
            ) : (
              <div
                data-testid="home-group-segmented-bar"
                className="w-full rounded-2xl border border-slate-200/90 dark:border-white/[0.08] bg-[#EEF2F7]/90 dark:bg-[#0F1420] p-1.5 sm:p-2 overflow-x-auto"
              >
                <div className="flex items-stretch w-full gap-1.5 sm:gap-2">
                  {filteredGroups.map((g) => {
                    const isSelected = g.id === currGroup?.id;
                    const gLive = matchesLiveSessionGroup(g, activeLiveSession);
                    const isNearestTarget = nearestFocus.group?.id === g.id;
                    const focusMicroTag = gLive
                      ? 'Jonli'
                      : isNearestTarget && nearestFocus.reason === 'in_progress'
                        ? 'Hozir'
                        : isNearestTarget &&
                            (nearestFocus.reason === 'upcoming_today' ||
                              nearestFocus.reason === 'upcoming_next')
                          ? 'Eng yaqin'
                          : '';
                    const count = filteredGroups.length;
                    const isDense = count >= 5;
                    const isCompact = count >= 7;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        data-testid={`home-group-card-${g.id}`}
                        data-selected={isSelected ? 'true' : 'false'}
                        data-nearest={isNearestTarget ? 'true' : 'false'}
                        onClick={() => {
                          userManuallySelectedRef.current = true;
                          setActiveGroupId(g.id);
                        }}
                        className={`flex-1 flex items-center justify-center rounded-xl border transition-all cursor-pointer ${
                          isCompact
                            ? 'min-w-[132px] gap-2 px-2.5 py-2.5'
                            : isDense
                              ? 'min-w-[148px] gap-2 px-3 py-3'
                              : 'min-w-[175px] gap-2.5 px-4 sm:px-6 py-3 sm:py-3.5'
                        } ${
                          isSelected
                            ? 'bg-white text-slate-900 border-slate-200/80 shadow-[0_4px_16px_rgba(15,23,42,0.08)] dark:bg-[#5B52F6] dark:text-white dark:border-indigo-400/30'
                            : 'bg-transparent border-transparent text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-white/[0.05]'
                        }`}
                      >
                        <Users
                          size={isCompact ? 16 : isDense ? 17 : 19}
                          strokeWidth={2}
                          className={`shrink-0 ${
                            isSelected
                              ? 'text-slate-800 dark:text-white/95'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        />
                        <div className="min-w-0 text-left">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`font-extrabold truncate leading-tight ${
                                isCompact
                                  ? 'text-[13px]'
                                  : isDense
                                    ? 'text-[13.5px]'
                                    : 'text-[14.5px] sm:text-[15.5px]'
                              } ${
                                isSelected
                                  ? 'text-slate-950 dark:text-white'
                                  : 'text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              {g.name}
                            </span>
                            {gLive && (
                              <span
                                className="h-2 w-2 rounded-full bg-emerald-500 shrink-0"
                                title="Dars jonli ketmoqda"
                              />
                            )}
                            {focusMicroTag && (
                              <span
                                data-testid={`home-group-badge-${g.id}`}
                                className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                                  gLive
                                    ? isSelected
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:bg-white/20 dark:text-emerald-100'
                                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : isSelected
                                      ? 'bg-indigo-50 text-indigo-700 dark:bg-white/15 dark:text-indigo-100'
                                      : 'bg-slate-200/80 text-slate-700 dark:bg-white/10 dark:text-slate-200'
                                }`}
                              >
                                {focusMicroTag}
                              </span>
                            )}
                          </div>
                          <div
                            className={`mt-0.5 font-semibold truncate tabular-nums leading-tight ${
                              isCompact ? 'text-[11px]' : 'text-[12px] sm:text-[12.5px]'
                            } ${
                              isSelected
                                ? 'text-slate-500 dark:text-indigo-100/90'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {g.time || '—'}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 4 BENTO CARDS */}
        <div className="in-bento-4-grid">
          <div
            ref={bookPopoverRef}
            className="in-bento-card"
            data-testid="home-unit-reader-card"
            role={primaryBook ? 'button' : undefined}
            tabIndex={primaryBook ? 0 : undefined}
            title={
              groupBooksList.length >= 2
                ? `${groupBooksList.length} ta kitobni ko'rish va ochish`
                : primaryBook
                ? `${primaryBook.title} · ${activeUnitKit?.page_start || 1}-betni ochish`
                : undefined
            }
            onClick={() => {
              if (groupBooksList.length >= 2) {
                setBookPopoverOpen((prev) => !prev);
                return;
              }
              if (primaryBook) {
                handleOpenBookAtUnit(
                  activeUnitKit?.page_start || 1,
                  activeUnitNum,
                  activeUnitKit?.unit_title || displayUnitTitle
                );
              }
            }}
            onKeyDown={(e) => {
              if (primaryBook && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                if (groupBooksList.length >= 2) {
                  setBookPopoverOpen((prev) => !prev);
                } else {
                  handleOpenBookAtUnit(
                    activeUnitKit?.page_start || 1,
                    activeUnitNum,
                    activeUnitKit?.unit_title || displayUnitTitle
                  );
                }
              }
            }}
            style={{
              position: 'relative',
              overflow: 'visible',
              justifyContent: 'center',
              alignItems: 'center',
              gap: 6,
              cursor: primaryBook ? 'pointer' : 'default',
            }}
          >
            <div
              style={{
                textAlign: 'center',
                flex: 1,
                minWidth: 0,
                padding: '2px 4px',
              }}
            >
              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--text-secondary)',
                  fontWeight: 700,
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
              </div>

              {/* < Unit X > Interactive Switcher Row */}
              <div
                style={{
                  marginTop: 5,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <button
                  type="button"
                  data-testid="home-prev-unit-btn"
                  aria-label="Oldingi unit"
                  title="Oldingi unitga o'tish"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    prevUnit();
                  }}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-300 transition cursor-pointer shrink-0"
                >
                  <ChevronLeft size={14} strokeWidth={2.4} />
                </button>
                <div
                  data-testid="home-active-unit-title"
                  style={{
                    fontSize: 15,
                    fontWeight: 800,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    color: 'var(--text-main)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 5,
                    minWidth: 74,
                  }}
                >
                  {primaryBook && (
                    <BookOpen size={13} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
                  )}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {displayUnitTitle}
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="home-next-unit-btn"
                  aria-label="Keyingi unit"
                  title="Keyingi unitga o'tish"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    nextUnit();
                  }}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-300 transition cursor-pointer shrink-0"
                >
                  <ChevronRight size={14} strokeWidth={2.4} />
                </button>
              </div>

              {/* Compact Multi-Book Trigger (expands popover ONLY on click) */}
              {groupBooksList.length >= 2 ? (
                <div className="mt-1.5 flex justify-center">
                  <button
                    type="button"
                    data-testid="home-multi-book-trigger"
                    aria-expanded={bookPopoverOpen}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setBookPopoverOpen((prev) => !prev);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-950/70 px-2.5 py-1 text-[11.5px] font-bold text-indigo-700 dark:text-indigo-200 hover:border-indigo-400 transition cursor-pointer"
                  >
                    <BookOpen size={12} />
                    <span>{groupBooksList.length} ta kitob · Ochish</span>
                    <ChevronDown
                      size={12}
                      className={`transition-transform ${bookPopoverOpen ? 'rotate-180' : ''}`}
                    />
                  </button>
                </div>
              ) : (
                <div
                  style={{
                    fontSize: 11,
                    color: 'var(--text-secondary)',
                    fontWeight: 700,
                    marginTop: 4,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {primaryBook
                    ? `${primaryBook.title} · ${activeUnitKit?.page_start || 1}-bet`
                    : `${currGroup.time || ''} • ${currGroup.room || '1-xona'}`}
                </div>
              )}
            </div>

            {groupBooksList.length >= 2 &&
              bookPopoverOpen &&
              bookPopoverPos &&
              typeof document !== 'undefined' &&
              createPortal(
                <div
                  ref={bookPopoverMenuRef}
                  data-testid="home-multi-book-popover"
                  onClick={(ev) => ev.stopPropagation()}
                  style={{
                    position: 'fixed',
                    top: bookPopoverPos.top,
                    left: bookPopoverPos.left,
                    width: bookPopoverPos.width,
                    zIndex: 1400,
                  }}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#151C2C] p-2.5 shadow-2xl space-y-1.5"
                >
                  <div className="px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-400 text-left">
                    Kitobni tanlang ({displayUnitTitle})
                  </div>
                  {groupBooksList.map((bk) => {
                    const bkKits = unitKitsByBookId[bk.id] || [];
                    const bkUnitNum = Math.max(1, Number(bk.startingUnit || activeUnitNum));
                    const bkKit =
                      bkKits.find((k) => Number(k?.unit_number) === activeUnitNum) ||
                      bkKits.find((k) => Number(k?.unit_number) === bkUnitNum) ||
                      bkKits[0] ||
                      null;
                    const bkPage = Math.max(1, Number(bkKit?.page_start) || 1);
                    const bkU = Number(bkKit?.unit_number) || activeUnitNum;
                    return (
                      <button
                        key={bk.id}
                        type="button"
                        data-testid={`home-book-chip-${bk.id}`}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setBookPopoverOpen(false);
                          handleOpenBookAtUnit(
                            bkPage,
                            bkU,
                            bkKit?.unit_title || `Unit ${bkU}`,
                            bk
                          );
                        }}
                        className="flex items-center justify-between gap-2 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-2.5 py-2 text-left text-[12px] font-bold text-slate-800 dark:text-slate-100 hover:border-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 transition cursor-pointer"
                        title={`${bk.title} · Unit ${bkU} · ${bkPage}-betni ochish`}
                      >
                        <span className="truncate flex-1">{bk.title}</span>
                        <span className="shrink-0 text-[11px] font-bold text-indigo-600 dark:text-indigo-300 tabular-nums">
                          U{bkU} · {bkPage}-bet
                        </span>
                      </button>
                    );
                  })}
                </div>,
                document.body
              )}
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
                onClick={() => setMonthOffset((prev) => prev - 1)}
              >
                <ChevronLeft size={14} strokeWidth={2.4} />
              </button>
              <span className="matrix-month-label" data-testid="home-month-label">
                {selectedMonthLabel}
              </span>
              <button
                type="button"
                id="btnNextMonth"
                className="matrix-month-arrow"
                aria-label="Keyingi oy"
                onClick={() => setMonthOffset((prev) => prev + 1)}
              >
                <ChevronRight size={14} strokeWidth={2.4} />
              </button>
            </div>

            <div className="matrix-toolbar-right">
              {isLessonLive && (
                <span
                  data-testid="home-toolbar-live-countdown"
                  className="matrix-sched-badge is-live"
                  title="Jonli dars vaqti"
                >
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    <Clock size={12} />
                    <span>{formattedLiveCountdown || '01:30:00'}</span>
                  </span>
                </span>
              )}
              <button
                type="button"
                id="btnMergeUnits"
                className={`matrix-merge-btn ${isMergedActive ? 'is-active' : ''}`}
                onClick={openMergeUnitsModal}
              >
                <Layers size={14} strokeWidth={2.1} />
                <span>{isMergedActive ? 'Mavzuni birlashtirish (faol)' : 'Mavzuni birlashtirish'}</span>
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

                    const canJumpCol = Boolean(primaryBook && col.pageStart);
                    return (
                      <th
                        key={`${col.date}-${idx}`}
                        className={thCls}
                        onClick={
                          canJumpCol
                            ? () =>
                                handleOpenBookAtUnit(
                                  col.pageStart,
                                  col.unitNumber || activeUnitNum,
                                  col.unitTitle || col.label || col.rightLabel || displayUnitTitle
                                )
                            : undefined
                        }
                        title={
                          canJumpCol
                            ? `${primaryBook.title} · ${col.pageStart}-betni ochish`
                            : col.unitTitle || undefined
                        }
                        style={{
                          textAlign: 'center',
                          ...(canJumpCol ? { cursor: 'pointer' } : {}),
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
                      Hozircha o&apos;quvchilar qo&apos;shilmagan · 0 ta o&apos;quvchi
                    </td>
                  </tr>
                ) : null}
                {matrixStudents.map((s, idx) => {
                  const realScoresArr = Array.isArray(s.scores) && s.scores.length === 5
                    ? s.scores
                    : null;
                  const scoreObj = s.scores && typeof s.scores === 'object' && !Array.isArray(s.scores)
                    ? s.scores
                    : null;
                  const attByDate = new Map(
                    Array.isArray(s.attendanceHistory)
                      ? s.attendanceHistory.map((h) => [String(h.lessonDate || '').slice(0, 10), h])
                      : []
                  );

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
                                background: 'rgba(29, 78, 216, 0.10)',
                                color: '#1D4ED8',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontWeight: 800,
                                fontSize: 12.5,
                                border: '1px solid rgba(29, 78, 216, 0.22)',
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
                              {formatStudentParentLabel(s) || s.parentName || s.phone || "Aloqa kiritilmagan"}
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
                          aria-pressed={Boolean(s.isPotentialFail || s.isXavfFlagged)}
                          className={`matrix-risk-btn ${s.isPotentialFail || s.isXavfFlagged ? 'is-xavf-on' : ''}`}
                          onClick={() => toggleStudentRiskFlag(s.id, 'xavf')}
                          title={
                            Array.isArray(s.xavfReasons) && s.xavfReasons.length > 0
                              ? `Xavf guruhi: ${s.xavfReasons.join(' • ')}`
                              : "Xavf guruhi qoidasi: 3+ ketma-ket dars qoldirish, 5+ kun to'lov kechikishi, <60% reyting yoki qo'lda belgilash"
                          }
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
                          aria-pressed={Boolean(s.isWatchlist || s.isNazoratFlagged)}
                          className={`matrix-risk-btn ${s.isWatchlist || s.isNazoratFlagged ? 'is-nazorat-on' : ''}`}
                          onClick={() => toggleStudentRiskFlag(s.id, 'nazorat')}
                          title={
                            Array.isArray(s.nazoratReasons) && s.nazoratReasons.length > 0
                              ? `Nazorat: ${s.nazoratReasons.join(' • ')}`
                              : "Nazorat qoidasi: 14 kunda 2+ sababsiz qoldirish, uy vazifasi <60%, 60–74% reyting yoki qo'lda belgilash"
                          }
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
                              <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                                Dam
                              </span>
                            </td>
                          );
                        }

                        const colDateIso = String(col.date || '').slice(0, 10);
                        const isFutureCol = Boolean(
                          colDateIso && /^\d{4}-\d{2}-\d{2}$/.test(colDateIso) && colDateIso > todayIso
                        );
                        if (isFutureCol) {
                          return (
                            <td
                              key={col.date}
                              style={{ textAlign: 'center' }}
                              title="Rejalashtirilgan dars"
                            >
                              <span
                                className="text-[11px] font-semibold"
                                style={{ color: 'var(--text-tertiary)' }}
                              >
                                —
                              </span>
                            </td>
                          );
                        }

                        const colRec = attByDate.get(colDateIso);
                        const rawSc = realScoresArr
                          ? (realScoresArr[col.scoreIdx ?? 0] ?? 0)
                          : col.type === 'active'
                            ? Number(s.rating || scoreObj?.hwPct || 0)
                            : Number(colRec ? (s.rating || 0) : 0);
                        const sc = getScoreForMonth(rawSc);

                        if (col.type === 'pair') {
                          const testSc = scoreObj ? Number(scoreObj.quiz || 0) : (sc > 0 ? Math.max(40, Math.min(100, sc - 4)) : 0);
                          return (
                            <td key={col.date} style={{ textAlign: 'center' }}>
                              {sc === 0 && testSc === 0 ? (
                                <span className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>—</span>
                              ) : (
                                <div className="matrix-pair-bubbles">
                                  <span
                                    className={`score-bubble ${getBubbleCls(testSc)}`}
                                    onClick={() => openScoreXrayModal(s.id, testSc)}
                                  >
                                    {testSc || '—'}
                                  </span>
                                  <span
                                    className={`score-bubble ${getBubbleCls(sc)}`}
                                    onClick={() => openScoreXrayModal(s.id, sc)}
                                  >
                                    {sc || '—'}
                                  </span>
                                </div>
                              )}
                            </td>
                          );
                        }

                        if (col.type === 'mergeable' && isMergedActive) {
                          return (
                            <td key={col.date} style={{ textAlign: 'center' }}>
                              {sc === 0 ? (
                                <span className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>—</span>
                              ) : (
                                <div className="matrix-pair-bubbles is-merged-ring">
                                  <span
                                    className={`score-bubble ${getBubbleCls(sc)}`}
                                    onClick={() => openScoreXrayModal(s.id, sc)}
                                  >
                                    {sc}
                                  </span>
                                </div>
                              )}
                            </td>
                          );
                        }

                        if (col.type === 'active') {
                          const hasRiskRing = Boolean(s.isWatchlist || s.isPotentialFail);
                          return (
                            <td key={col.date} style={{ textAlign: 'center' }}>
                              <div className="matrix-active-cell">
                                {sc === 0 ? (
                                  <span className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>—</span>
                                ) : (
                                  <span
                                    className={`score-bubble ${getBubbleCls(sc)} ${
                                      hasRiskRing ? 'sb-ring-warn' : ''
                                    }`}
                                    onClick={() => openScoreXrayModal(s.id, sc)}
                                  >
                                    {sc}
                                  </span>
                                )}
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
                            {sc === 0 ? (
                              <span className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>—</span>
                            ) : (
                              <span
                                className={`score-bubble ${getBubbleCls(sc)}`}
                                onClick={() => openScoreXrayModal(s.id, sc)}
                              >
                                {sc}
                              </span>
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
                  Hozircha o&apos;quvchilar qo&apos;shilmagan · 0 ta o&apos;quvchi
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
                          className={`matrix-risk-btn ${s.isPotentialFail || s.isXavfFlagged ? 'is-xavf-on' : ''}`}
                          onClick={() => toggleStudentRiskFlag(s.id, 'xavf')}
                          title={
                            Array.isArray(s.xavfReasons) && s.xavfReasons.length > 0
                              ? `Xavf guruhi: ${s.xavfReasons.join(' • ')}`
                              : "Xavf guruhi: 3+ ketma-ket dars qoldirish, 5+ kun to'lov kechikishi yoki <60% reyting"
                          }
                        >
                          <AlertCircle size={14} />
                        </button>
                        <button
                          type="button"
                          aria-label={`${s.name} Nazorat`}
                          className={`matrix-risk-btn ${s.isWatchlist || s.isNazoratFlagged ? 'is-nazorat-on' : ''}`}
                          onClick={() => toggleStudentRiskFlag(s.id, 'nazorat')}
                          title={
                            Array.isArray(s.nazoratReasons) && s.nazoratReasons.length > 0
                              ? `Nazorat: ${s.nazoratReasons.join(' • ')}`
                              : "Nazorat: 14 kunda 2+ sababsiz qoldirish, uy vazifasi <60% yoki 60–74% reyting"
                          }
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
