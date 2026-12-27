import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { usePlatform } from '../platform/PlatformContext';
import {
  evaluateLessonStartEligibility,
  evaluateAttendanceEligibility,
  getUnmarkedAttendanceReminder,
} from '../finance/financeUtils';
import {
  fetchBookUnitKits,
  fetchGroupLibraryBooks,
} from '../../services/nvidiaAiService';
import { normalizeGroupBook } from '../lessons/curriculumPlanner';
import {
  readCachedBookUnitKits,
  readCachedGroupLessons,
  writeCachedBookUnitKits,
  writeCachedGroupLessons,
} from '../lessons/MyLessonsScreen';
import {
  Play,
  Square,
  Lock,
  Check,
  Bell,
  BookOpen,
  Clock,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
} from 'lucide-react';
import OfflineAttendanceBanner from '../../shared/components/OfflineAttendanceBanner';

export default function JournalScreen() {
  const {
    groups,
    students,
    curriculumUnits,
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
    setStudentActivity,
    openMergeUnitsModal,
    openStatusListModal,
    openStudentProfileDrawer,
    openMiniChatDrawer,
    openCoinRewardModal,
    openSupportBookingModal,
    openScoreXrayModal,
    openChatInMessenger,
    openClassroomReader,
    activeLiveSession,
    formattedLiveCountdown,
  } = usePlatform();

  const [schedFilter] = useState('all');
  const [showAllStudentsInJournal, setShowAllStudentsInJournal] = useState(false);
  const [journalGroupBooks, setJournalGroupBooks] = useState([]);
  const [unitKitsByBookId, setUnitKitsByBookId] = useState({});
  const [bookPopoverOpen, setBookPopoverOpen] = useState(false);
  const [bookPopoverPos, setBookPopoverPos] = useState(null);
  const bookPopoverRef = useRef(null);
  const bookPopoverMenuRef = useRef(null);

  const sortedGroups = [...groups].sort(
    (a, b) => (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0) || (a.sortMin || 0) - (b.sortMin || 0)
  );
  const visibleGroups = sortedGroups.filter(
    (g) => schedFilter === 'all' || g.sched === schedFilter || g.id === activeGroupId
  );

  const currGroup = groups.find((g) => g.id === activeGroupId) || groups[0] || null;
  const displayUnitTitle = currGroup?.unitCode || 'Unit 1';
  const isActiveLiveForGroup =
    activeLiveSession?.status === 'live' &&
    Boolean(currGroup) &&
    (activeLiveSession.groupId === currGroup.id ||
      String(activeLiveSession.groupName || '').toLowerCase() ===
        String(currGroup.name || '').toLowerCase());
  const isLessonLive = Boolean(currGroup?.isLive) || isActiveLiveForGroup;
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

  useEffect(() => {
    const gid = currGroup?.id;
    if (!gid) {
      setJournalGroupBooks([]);
      setUnitKitsByBookId({});
      return undefined;
    }
    let active = true;
    const cached = readCachedGroupLessons(gid);
    const hydrate = async () => {
      let books = Array.isArray(cached?.books) ? cached.books : null;
      if (!books) {
        const fetched = await fetchGroupLibraryBooks(gid, 'group').catch(() => []);
        books = Array.isArray(fetched) ? fetched.map(normalizeGroupBook) : [];
        writeCachedGroupLessons(gid, { books, progress: cached?.progress || null });
      }
      if (!active) return;
      const ownBooks = books.filter((b) => b?.id && b.isCenterBook !== true);
      setJournalGroupBooks(ownBooks);
      if (ownBooks.length === 0) {
        setUnitKitsByBookId({});
        return;
      }
      const nextMap = {};
      const missingIds = [];
      for (const bk of ownBooks) {
        const ck = readCachedBookUnitKits(bk.id);
        if (Array.isArray(ck) && ck.length > 0) {
          nextMap[bk.id] = ck;
        } else {
          missingIds.push(bk.id);
        }
      }
      setUnitKitsByBookId((prev) => ({ ...prev, ...nextMap }));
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
    void hydrate();
    return () => {
      active = false;
    };
  }, [currGroup?.id]);

  // Live countdown comes directly from PlatformContext single source of truth (100% synced with Home)

  const primaryBook = useMemo(
    () =>
      journalGroupBooks.find((b) => (b.bookType || b.book_type) === 'main_textbook') ||
      journalGroupBooks.find((b) => b.isPrimary) ||
      journalGroupBooks[0] ||
      null,
    [journalGroupBooks]
  );

  const journalPrimaryKits = useMemo(
    () => (primaryBook?.id ? unitKitsByBookId[primaryBook.id] || [] : []),
    [primaryBook?.id, unitKitsByBookId]
  );

  const activeUnitNum = Math.max(
    1,
    Number(currGroup?.currentUnit || String(currGroup?.unitCode || '').match(/(\d+)/)?.[1] || 1)
  );
  const activeUnitKit = useMemo(
    () =>
      journalPrimaryKits.find((k) => Number(k?.unit_number) === activeUnitNum) ||
      journalPrimaryKits[0] ||
      null,
    [journalPrimaryKits, activeUnitNum]
  );

  const displayUnitTopic =
    (primaryBook
      ? `${primaryBook.title} · ${activeUnitKit?.page_start || 1}-bet`
      : currGroup?.activeBookTitle) || `${currGroup?.time || ''} • ${currGroup?.room || '1-xona'}`;

  if (!currGroup) {
    return (
      <section className="screen-view active" id="screen-marks">
        <div className="card-box" style={{ padding: '32px 24px', textAlign: 'center' }}>
          <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--text-main)' }}>
            Jurnal uchun guruhlar yuklanmoqda...
          </div>
        </div>
      </section>
    );
  }

  const currGroupStudents = students.filter((s) => s.group === currGroup.id);
  const unmarkedReminder = getUnmarkedAttendanceReminder(currGroupStudents, currGroup.id);

  let rows = showAllStudentsInJournal ? students : currGroupStudents;
  if (journalOnlyNotDone) rows = rows.filter((s) => !s.hwDone);

  const totalGrp = currGroupStudents.length;
  const hwDoneCount = currGroupStudents.filter((s) => s.hwDone).length;
  const hwNotDoneCount = Math.max(0, totalGrp - hwDoneCount);

  return (
    <section className="screen-view active" id="screen-marks">
      {/* Scope toggle synced with central header Group Selector */}
      <div className="group-tabs-strip" id="marksGroupTabsStrip">
        <button
          type="button"
          onClick={() => setShowAllStudentsInJournal(false)}
          className={`group-tab-btn ${!showAllStudentsInJournal ? 'active' : ''}`}
        >
          <span>{currGroup.name}</span>
        </button>
        <button
          type="button"
          onClick={() => setShowAllStudentsInJournal(true)}
          className={`group-tab-btn ${showAllStudentsInJournal ? 'active' : ''}`}
        >
          <span>Barcha {students.length} o&apos;quvchi</span>
        </button>
      </div>

      <OfflineAttendanceBanner compact className="mb-3" />

      {/* 4 Summary Widgets */}
      <div className="xray-widgets-grid">
        <div
          ref={bookPopoverRef}
          className={`xray-card ${primaryBook ? 'clickable-xray' : ''}`}
          data-testid="journal-unit-reader-card"
          style={{ position: 'relative', overflow: 'visible' }}
          onClick={() => {
            if (journalGroupBooks.length >= 2) {
              setBookPopoverOpen((prev) => !prev);
              return;
            }
            if (primaryBook && typeof openClassroomReader === 'function') {
              openClassroomReader(primaryBook, {
                groupBooks: journalGroupBooks,
                initialPage: Math.max(1, Number(activeUnitKit?.page_start) || 1),
                unitNumber: activeUnitNum,
                unitTitle: activeUnitKit?.unit_title || displayUnitTitle,
              });
            }
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 6 }}>
            <span className="page-subtitle">
              {currGroup.level} • {currGroup.daysUz}
            </span>
            {isLessonLive && (
              <span
                data-testid="journal-live-badge"
                className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 dark:bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 border border-emerald-500/30"
              >
                JONLI
              </span>
            )}
          </div>

          <div
            style={{
              marginTop: 6,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
            }}
          >
            <button
              type="button"
              data-testid="journal-prev-unit-btn"
              aria-label="Oldingi unit"
              onClick={(ev) => {
                ev.stopPropagation();
                prevUnit();
              }}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-300 transition cursor-pointer shrink-0"
            >
              <ChevronLeft size={14} strokeWidth={2.4} />
            </button>
            <div
              data-testid="journal-active-unit-title"
              style={{
                fontWeight: 800,
                fontSize: 15,
                color: 'var(--text-main)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                minWidth: 74,
              }}
            >
              {primaryBook && <BookOpen size={14} style={{ color: 'var(--accent-primary)' }} />}
              <span>{displayUnitTitle}</span>
            </div>
            <button
              type="button"
              data-testid="journal-next-unit-btn"
              aria-label="Keyingi unit"
              onClick={(ev) => {
                ev.stopPropagation();
                nextUnit();
              }}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-300 transition cursor-pointer shrink-0"
            >
              <ChevronRight size={14} strokeWidth={2.4} />
            </button>
          </div>

          {journalGroupBooks.length >= 2 ? (
            <div className="mt-1.5 flex justify-center">
              <button
                type="button"
                data-testid="journal-multi-book-trigger"
                aria-expanded={bookPopoverOpen}
                onClick={(ev) => {
                  ev.stopPropagation();
                  setBookPopoverOpen((prev) => !prev);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-950/70 px-2.5 py-1 text-[11.5px] font-bold text-indigo-700 dark:text-indigo-200 hover:border-indigo-400 transition cursor-pointer"
              >
                <BookOpen size={12} />
                <span>{journalGroupBooks.length} ta kitob · Ochish</span>
                <ChevronDown
                  size={12}
                  className={`transition-transform ${bookPopoverOpen ? 'rotate-180' : ''}`}
                />
              </button>
            </div>
          ) : (
            <div className="page-subtitle" style={{ textAlign: 'center', marginTop: 4 }}>
              {displayUnitTopic}
            </div>
          )}

          {journalGroupBooks.length >= 2 &&
            bookPopoverOpen &&
            bookPopoverPos &&
            typeof document !== 'undefined' &&
            createPortal(
              <div
                ref={bookPopoverMenuRef}
                data-testid="journal-multi-book-popover"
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
                <div className="px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-400 text-left">
                  Kitobni tanlang ({displayUnitTitle})
                </div>
                {journalGroupBooks.map((bk) => {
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
                      data-testid={`journal-book-chip-${bk.id}`}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setBookPopoverOpen(false);
                        if (typeof openClassroomReader === 'function') {
                          openClassroomReader(bk, {
                            groupBooks: journalGroupBooks,
                            initialPage: bkPage,
                            unitNumber: bkU,
                            unitTitle: bkKit?.unit_title || `Unit ${bkU}`,
                          });
                        }
                      }}
                      className="flex items-center justify-between gap-2 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-2.5 py-2 text-left text-[12px] font-bold text-slate-800 dark:text-slate-100 hover:border-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 transition cursor-pointer"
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
          className="xray-card clickable-xray"
          onClick={() => openStatusListModal('green_list')}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 800, color: 'var(--text-main)' }}>Vazifa bajarganlar</span>
            <span className="fin-capsule fin-shield">{currGroup.hwPct}%</span>
          </div>
          <div style={{ fontSize: 24, fontWeight: 800 }}>
            {hwDoneCount} / {totalGrp} o&apos;quvchi
          </div>
          <div className="page-subtitle">Ro&apos;yxatni ko&apos;rish</div>
        </div>

        <div
          className="xray-card clickable-xray"
          onClick={() => setJournalOnlyNotDone((p) => !p)}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 800, color: 'var(--text-main)' }}>Vazifa bajarmaganlar</span>
            <span className="fin-capsule fin-shield">{hwNotDoneCount} nafar</span>
          </div>
          <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-main)' }}>
            {currGroup.unitTopic || displayUnitTitle}
          </div>
          <div style={{ fontSize: 12, color: 'var(--accent-primary)', fontWeight: 700 }}>
            {journalOnlyNotDone ? "Barchasini ko'rsatish ➔" : 'Bajarmaganlarni ajratish ➔'}
          </div>
        </div>

        <div className="xray-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 800, color: 'var(--text-main)' }}>Guruh o&apos;zlashtirishi</span>
            <span className="fin-capsule fin-shield">Davomat: {currGroup.attPct}%</span>
          </div>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-main)' }}>
            O&apos;rtacha: {currGroup.rating}%
          </div>
          <div className="page-subtitle">
            {currGroup.level} • {totalGrp} nafar o&apos;quvchi
          </div>
        </div>
      </div>

      {/* Gradebook Table */}
      <div className="gradebook-card">
        <div className="gradebook-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 15 }}>
              {showAllStudentsInJournal
                ? `Barcha guruhlar (${students.length} nafar o'quvchi)`
                : `${currGroup.name} • ${currGroup.time}`}
            </strong>
            {journalOnlyNotDone && (
              <span className="fin-capsule fin-shield">
                Faqat vazifa bajarmaganlar{' '}
                <button
                  type="button"
                  onClick={() => setJournalOnlyNotDone(false)}
                  style={{ marginLeft: 6, color: 'inherit', fontWeight: 800 }}
                >
                  ✕
                </button>
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {isLessonLive && (
              <span
                data-testid="journal-toolbar-live-countdown"
                className="matrix-sched-badge is-live"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  fontVariantNumeric: 'tabular-nums',
                  padding: '5px 10px',
                }}
              >
                <Clock size={12} />
                <span>{formattedLiveCountdown || '01:30:00'}</span>
              </span>
            )}
            <button
              type="button"
              id="btnToggleLessonJournal"
              className={`btn btn-sm ${isLessonLive ? 'btn-red' : 'btn-indigo'}`}
              onClick={() => toggleGroupLiveMode(currGroup.id)}
              title={lessonEligibility.message}
            >
              {isLessonLive ? (
                <Square size={12} fill="currentColor" />
              ) : (
                <Play size={13} fill="currentColor" />
              )}
              <span>{isLessonLive ? 'Darsni yakunlash' : 'Darsni boshlash'}</span>
            </button>
            <button
              type="button"
              id="btnMarkAllPresentJournal"
              disabled={!isLessonLive}
              className={`btn btn-sm ${isLessonLive ? 'btn-green' : 'btn-outline opacity-50 cursor-not-allowed'}`}
              onClick={() => markAllPresentInGroup(showAllStudentsInJournal ? 'all' : currGroup.id)}
              title={isLessonLive ? 'Barchasi keldi deb belgilash' : attendanceEligibility.message}
            >
              <Check size={14} />
              <span>Barchasi keldi</span>
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => openChatInMessenger(currGroup.id, 'channels')}
            >
              Guruh kanaliga yozish
            </button>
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
              margin: '0 16px 12px',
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

        <div className="journal-desktop-table">
        <div className="gradebook-scroll-wrap">
          <table className="gradebook-table">
            <thead>
              <tr>
                <th># • O&apos;quvchi</th>
                <th>Bugungi davomat</th>
                <th>Faollik 1–5</th>
                <th>Uy vazifasi</th>
                <th>O&apos;zlashtirish</th>
                <th>Amallar</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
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
              {rows.map((s, idx) => {
                const isBlack = s.finance === 'black';
                return (
                  <tr key={s.id}>
                    <td>
                      <div
                        onClick={() => openStudentProfileDrawer(s.id)}
                        style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}
                      >
                        <span style={{ fontWeight: 800, width: 20, color: 'var(--text-muted)' }}>
                          {idx + 1}
                        </span>
                        {s.avatar ? (
                          <img
                            src={s.avatar}
                            alt={s.name}
                            style={{
                              width: 40,
                              height: 40,
                              borderRadius: 10,
                              objectFit: 'cover',
                              border: '1.5px solid var(--border)',
                            }}
                          />
                        ) : (
                          <div
                            aria-hidden="true"
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-slate-200 dark:border-slate-700 bg-indigo-50 dark:bg-indigo-500/20 text-[13px] font-extrabold text-indigo-700 dark:text-indigo-200"
                          >
                            {String(s.name || '?')
                              .split(/\s+/)
                              .filter(Boolean)
                              .slice(0, 2)
                              .map((p) => p[0]?.toUpperCase() || '')
                              .join('') || '?'}
                          </div>
                        )}
                        <div>
                          <div style={{ fontWeight: 800, fontSize: 13.5, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span>{s.name}</span>
                            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                              ({s.group})
                            </span>
                            {(s.isPotentialFail || s.isXavfFlagged) && (
                              <span
                                title={
                                  s.riskExplanation ||
                                  (Array.isArray(s.xavfReasons) && s.xavfReasons.length > 0
                                    ? `Xavf: ${s.xavfReasons.join(' • ')}`
                                    : "Xavf guruhi: 3+ ketma-ket dars qoldirish, 5+ kun to'lov kechikishi yoki <60% reyting")
                                }
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: 700,
                                  padding: '1px 6px',
                                  borderRadius: 6,
                                  background: 'rgba(220, 38, 38, 0.12)',
                                  color: '#DC2626',
                                  border: '1px solid rgba(220, 38, 38, 0.25)',
                                }}
                              >
                                Xavf
                              </span>
                            )}
                            {(s.isWatchlist || s.isNazoratFlagged) && !(s.isPotentialFail || s.isXavfFlagged) && (
                              <span
                                title={
                                  s.riskExplanation ||
                                  (Array.isArray(s.nazoratReasons) && s.nazoratReasons.length > 0
                                    ? `Nazorat: ${s.nazoratReasons.join(' • ')}`
                                    : "Nazorat: 14 kunda 2+ sababsiz qoldirish, uy vazifasi <60% yoki 60–74% reyting")
                                }
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: 700,
                                  padding: '1px 6px',
                                  borderRadius: 6,
                                  background: 'rgba(217, 119, 6, 0.12)',
                                  color: '#B45309',
                                  border: '1px solid rgba(217, 119, 6, 0.25)',
                                }}
                              >
                                Nazorat
                              </span>
                            )}
                          </div>
                          <div
                            style={{
                              fontSize: 11.5,
                              color: 'var(--text-secondary)',
                              fontWeight: 600,
                            }}
                          >
                            {s.phone || '—'}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td>
                      <div className={`att-segment-group ${!isLessonLive ? 'is-locked' : ''}`}>
                        {[
                          { key: 'present', label: 'Keldi', cls: 'seg-present' },
                          { key: 'late', label: 'Kechikdi', cls: 'seg-late' },
                          { key: 'absent', label: 'Kelmadi', cls: 'seg-absent' },
                        ].map((seg) => (
                          <button
                            key={seg.key}
                            type="button"
                            onClick={() => setStudentAttendance(s.id, seg.key)}
                            className={`att-seg-btn ${seg.cls} ${s.att === seg.key ? 'active' : ''}`}
                          >
                            {seg.label}
                          </button>
                        ))}
                      </div>
                    </td>

                    <td>
                      {isBlack ? (
                        '—'
                      ) : (
                        <div className="act-pills-wrap">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => setStudentActivity(s.id, n)}
                              className={`act-pill ${s.act === n ? 'active' : ''}`}
                            >
                              {n}
                            </button>
                          ))}
                        </div>
                      )}
                    </td>

                    <td>
                      <button
                        type="button"
                        onClick={() => openScoreXrayModal(s.id, s.rating)}
                        className="fin-capsule fin-shield"
                      >
                        {s.hwDone ? 'Bajarilgan' : 'Topshirmagan'}
                      </button>
                    </td>

                    <td>
                      <span
                        className={`score-bubble ${
                          s.rating >= 80 ? 'sb-green' : s.rating >= 60 ? 'sb-yellow' : 'sb-red'
                        }`}
                        onClick={() => openScoreXrayModal(s.id, s.rating)}
                        title="Batafsil ko'rsatkichlar"
                      >
                        {s.rating}%
                      </span>
                    </td>

                    <td>
                      <div className="action-svg-group">
                        <button
                          type="button"
                          className="act-svg-btn"
                          onClick={() => openMiniChatDrawer(s.id)}
                          title="O'quvchiga xabar yozish"
                        >
                          <span>Xabar</span>
                        </button>
                        <button
                          type="button"
                          className="act-svg-btn"
                          onClick={() => openCoinRewardModal(s.id)}
                          title="Rag'batlantirish tangasi berish"
                        >
                          <span>+{s.coins}</span>
                        </button>
                        <button
                          type="button"
                          className="act-svg-btn"
                          onClick={() => openSupportBookingModal(s.id)}
                          title="Yordamchi ustozga biriktirish"
                        >
                          <span>Ko'mak</span>
                        </button>
                        <button
                          type="button"
                          className="act-svg-btn"
                          onClick={() => openStudentProfileDrawer(s.id)}
                          title="O'quvchi profili"
                        >
                          <span>Profil</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </div>

        <div className="journal-mobile-roster">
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
            {rows.length === 0 && (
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
            {rows.map((s) => {
              const isBlack = s.finance === 'black';
              return (
                <div key={`mob-journal-${s.id}`} className="mob-home-student-card">
                  <div className="mob-home-card-top">
                    <button
                      type="button"
                      className="mob-home-student-trigger"
                      onClick={() => openStudentProfileDrawer(s.id)}
                    >
                      {s.avatar ? (
                        <img src={s.avatar} alt={s.name} className="mob-home-avatar" />
                      ) : (
                        <div
                          aria-hidden="true"
                          className="mob-home-avatar flex items-center justify-center bg-indigo-50 dark:bg-indigo-500/20 text-[12px] font-extrabold text-indigo-700 dark:text-indigo-200"
                        >
                          {String(s.name || '?')
                            .split(/\s+/)
                            .filter(Boolean)
                            .slice(0, 2)
                            .map((p) => p[0]?.toUpperCase() || '')
                            .join('') || '?'}
                        </div>
                      )}
                      <div className="mob-home-student-info">
                        <div className="mob-home-student-name">
                          {s.name}{' '}
                          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)' }}>
                            ({s.group})
                          </span>
                        </div>
                        <div className="mob-home-student-sub">
                          {s.hwDone ? 'Vazifa bajarilgan' : 'Topshirmagan'} • +{s.coins || 0} tanga
                        </div>
                      </div>
                    </button>

                    <div className="mob-home-card-actions">
                      <button
                        type="button"
                        className="fin-capsule fin-shield"
                        style={{ padding: '4px 8px', fontSize: 11.5 }}
                        onClick={() => openScoreXrayModal(s.id, s.rating)}
                        title="Vazifa va reyting"
                      >
                        {s.rating}%
                      </button>
                    </div>
                  </div>

                  <div className={`mob-home-att-bar ${!isLessonLive ? 'is-locked' : ''}`}>
                    {[
                      { key: 'present', label: 'Keldi', cls: 'seg-present' },
                      { key: 'late', label: 'Kechikdi', cls: 'seg-late' },
                      { key: 'absent', label: 'Kelmadi', cls: 'seg-absent' },
                    ].map((seg) => (
                      <button
                        key={seg.key}
                        type="button"
                        onClick={() => setStudentAttendance(s.id, seg.key)}
                        className={`mob-home-att-btn ${seg.cls} ${s.att === seg.key ? 'active' : ''}`}
                      >
                        {seg.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="mob-home-coin-btn"
                      onClick={() => openCoinRewardModal(s.id)}
                      aria-label={`${s.name} ga tanga berish`}
                    >
                      <span>+{s.coins || 0}</span>
                    </button>
                  </div>

                  <div className="mob-journal-act-row">
                    {!isBlack ? (
                      <div className="act-pills-wrap">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setStudentActivity(s.id, n)}
                            className={`act-pill ${s.act === n ? 'active' : ''}`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <span className="page-subtitle">Faollik yopilgan</span>
                    )}
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="act-svg-btn"
                        onClick={() => openMiniChatDrawer(s.id)}
                      >
                        <span>Xabar</span>
                      </button>
                      <button
                        type="button"
                        className="act-svg-btn"
                        onClick={() => openSupportBookingModal(s.id)}
                      >
                        <span>Ko&apos;mak</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
