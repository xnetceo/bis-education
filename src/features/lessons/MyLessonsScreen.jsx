import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileText,
  Layers,
  Loader2,
  Maximize2,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { usePlatform } from '../platform/PlatformContext';
import {
  fetchGroupLibraryBooks,
  fetchGroupUnitProgress,
  saveGroupUnitProgress,
} from '../../services/nvidiaAiService';
import { getTodaysUnitForGroup, normalizeGroupBook } from './curriculumPlanner';
import AiStudioModal from './AiStudioModal';

export default function MyLessonsScreen() {
  const {
    groups,
    activeGroupId,
    libraryMaterials,
    openClassroomReader,
    showToast,
  } = usePlatform();

  const activeGroup = useMemo(
    () =>
      Array.isArray(groups)
        ? groups.find((g) => g.id === activeGroupId) || groups[0] || null
        : null,
    [groups, activeGroupId]
  );

  const [groupBooksApi, setGroupBooksApi] = useState([]);
  const [unitProgress, setUnitProgress] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Extra unit modal state
  const [extraModalOpen, setExtraModalOpen] = useState(false);
  const [extraTitle, setExtraTitle] = useState('');
  const [extraPages, setExtraPages] = useState('');
  const [extraBookId, setExtraBookId] = useState('');

  // Studio modal state (lesson plan / homework / test)
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioInitialMode, setStudioInitialMode] = useState('lesson_plan');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [booksRes, progressRes] = await Promise.all([
        fetchGroupLibraryBooks(activeGroup?.id || '').catch(() => []),
        activeGroup?.id ? fetchGroupUnitProgress(activeGroup.id).catch(() => null) : Promise.resolve(null),
      ]);
      setGroupBooksApi(Array.isArray(booksRes) ? booksRes.map(normalizeGroupBook) : []);
      setUnitProgress(progressRes);
    } finally {
      setLoading(false);
    }
  }, [activeGroup?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const allBooks = useMemo(() => {
    const merged = new Map();
    const base = Array.isArray(libraryMaterials) ? libraryMaterials : [];
    base
      .filter((m) => m?.kind === 'book')
      .forEach((b) => {
        if (b?.id) merged.set(b.id, normalizeGroupBook(b));
      });
    groupBooksApi.forEach((b) => {
      if (!b?.id) return;
      merged.set(b.id, { ...(merged.get(b.id) || {}), ...b });
    });
    return Array.from(merged.values());
  }, [libraryMaterials, groupBooksApi]);

  const primaryBook = useMemo(() => {
    if (unitProgress?.book_id) {
      const found = allBooks.find((b) => b.id === unitProgress.book_id);
      if (found) return found;
    }
    const todays = getTodaysUnitForGroup({
      books: allBooks,
      groupId: activeGroup?.id || '',
      scheduleDays: activeGroup?.sched || '',
    });
    if (todays?.book) return todays.book;
    return allBooks.find((b) => b.isPrimary) || allBooks[0] || null;
  }, [allBooks, unitProgress?.book_id, activeGroup?.id, activeGroup?.sched]);

  const totalUnits = Math.max(
    1,
    Number(unitProgress?.total_units) || Number(primaryBook?.totalUnits) || 12
  );
  const currentUnit = Math.min(
    totalUnits,
    Math.max(1, Number(unitProgress?.current_unit) || 1)
  );
  const completedUnits = useMemo(
    () =>
      Array.isArray(unitProgress?.completed_units)
        ? unitProgress.completed_units.map((u) => Number(u)).filter((n) => Number.isFinite(n))
        : [],
    [unitProgress?.completed_units]
  );
  const extraUnits = useMemo(
    () => (Array.isArray(unitProgress?.extra_units) ? unitProgress.extra_units : []),
    [unitProgress?.extra_units]
  );

  const rawUnitTitle = String(primaryBook?.unitTitles?.[currentUnit - 1] || '').trim();
  const unitHeadingDisplay =
    !rawUnitTitle ||
    rawUnitTitle.toLowerCase() === `unit ${currentUnit}` ||
    rawUnitTitle.toLowerCase() === `mavzu ${currentUnit}`
      ? `Unit ${currentUnit}`
      : rawUnitTitle.toLowerCase().startsWith(`unit ${currentUnit}`)
      ? rawUnitTitle
      : `Unit ${currentUnit} — ${rawUnitTitle}`;
  const completionPct = Math.round((completedUnits.length / totalUnits) * 100);

  const persistProgress = async (nextState, successMsg = '') => {
    if (!activeGroup?.id || saving) return;
    setSaving(true);
    try {
      const saved = await saveGroupUnitProgress(activeGroup.id, {
        bookId: nextState.book_id ?? primaryBook?.id ?? '',
        bookTitle: nextState.book_title ?? primaryBook?.title ?? '',
        currentUnit: nextState.current_unit ?? currentUnit,
        totalUnits: nextState.total_units ?? totalUnits,
        completedUnits: nextState.completed_units ?? completedUnits,
        extraUnits: nextState.extra_units ?? extraUnits,
      });
      if (saved) setUnitProgress(saved);
      if (successMsg) showToast(successMsg, 'success');
    } catch (err) {
      showToast(err?.message || "Unit holatini saqlab bo'lmadi", 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSelectCourseBook = async (bookId) => {
    const chosen = allBooks.find((b) => b.id === bookId);
    if (!chosen) return;
    await persistProgress(
      {
        book_id: chosen.id,
        book_title: chosen.title,
        total_units: Math.max(1, Number(chosen.totalUnits) || 12),
        current_unit: 1,
      },
      `Asosiy darslik yangilandi: ${chosen.title}`
    );
  };

  const handleAdvanceNextUnit = async () => {
    const nextCompleted = Array.from(new Set([...completedUnits, currentUnit])).sort((a, b) => a - b);
    const nextUnitNum = Math.min(totalUnits, currentUnit + 1);
    await persistProgress(
      {
        current_unit: nextUnitNum,
        completed_units: nextCompleted,
      },
      currentUnit < totalUnits
        ? `Unit ${currentUnit} yakunlandi, Unit ${nextUnitNum} faollashtirildi`
        : `Barcha ${totalUnits} ta Unit yakunlandi`
    );
  };

  const handleSelectUnit = async (unitNum) => {
    await persistProgress(
      { current_unit: unitNum },
      `Joriy mavzu: Unit ${unitNum}`
    );
  };

  const handleToggleUnitDone = async (e, unitNum) => {
    e.stopPropagation();
    const exists = completedUnits.includes(unitNum);
    const nextCompleted = exists
      ? completedUnits.filter((n) => n !== unitNum)
      : [...completedUnits, unitNum].sort((a, b) => a - b);
    await persistProgress({ completed_units: nextCompleted });
  };

  const handleAddExtraUnit = async (e) => {
    e.preventDefault();
    const titleClean = extraTitle.trim();
    if (!titleClean) {
      showToast("Qo'shimcha mavzu nomini kiriting", 'error');
      return;
    }
    const linkedBook = allBooks.find((b) => b.id === extraBookId) || primaryBook;
    const newItem = {
      id: `extra-${Date.now()}`,
      title: titleClean,
      pageRange: extraPages.trim(),
      bookId: linkedBook?.id || '',
      bookTitle: linkedBook?.title || '',
      createdAt: new Date().toISOString(),
    };
    const nextExtras = [...extraUnits, newItem];
    await persistProgress(
      { extra_units: nextExtras },
      "Qo'shimcha Unit guruh dasturiga qo'shildi"
    );
    setExtraTitle('');
    setExtraPages('');
    setExtraBookId('');
    setExtraModalOpen(false);
  };

  const handleRemoveExtraUnit = async (extraId) => {
    const nextExtras = extraUnits.filter((ex) => ex.id !== extraId);
    await persistProgress({ extra_units: nextExtras }, "Qo'shimcha Unit olib tashlandi");
  };

  return (
    <section className="screen-view active" id="screen-my-lessons" data-testid="my-lessons-screen">
      {/* Course Hero Card */}
      <div className="card-box p-5 sm:p-6 mb-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start gap-4 min-w-0">
            <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-500/25">
              <BookMarked size={24} strokeWidth={2.1} />
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="flex items-center flex-wrap gap-2 text-[13px] font-semibold text-indigo-700 dark:text-indigo-300">
                <span>{activeGroup?.name || 'Guruh tanlanmagan'}</span>
                {activeGroup?.level && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{activeGroup.level}</span>
                  </>
                )}
                {activeGroup?.time && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                      <Clock size={12} />
                      {activeGroup.time}
                    </span>
                  </>
                )}
              </div>

              <h2 className="text-[20px] sm:text-[22px] font-extrabold text-slate-900 dark:text-white tracking-tight leading-snug">
                {unitHeadingDisplay}
              </h2>

              <div className="flex items-center flex-wrap gap-2.5 text-[13px] text-slate-600 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                  <BookOpen size={14} className="text-indigo-600 dark:text-indigo-400" />
                  {primaryBook?.title || 'Asosiy darslik tanlanmagan'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {completedUnits.length} / {totalUnits} Unit o&apos;tilgan ({completionPct}%)
                </span>
              </div>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex items-center flex-wrap gap-2.5 shrink-0">
            {primaryBook && (
              <button
                type="button"
                id="btnOpenTodayLessonFullscreen"
                onClick={() => openClassroomReader(primaryBook)}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[13.5px] font-semibold shadow-sm transition cursor-pointer"
              >
                <Maximize2 size={15} />
                <span>Bugungi darsni ochish</span>
              </button>
            )}

            <button
              type="button"
              id="btnOpenLessonPlanStudio"
              onClick={() => {
                setStudioInitialMode('lesson_plan');
                setStudioOpen(true);
              }}
              disabled={!primaryBook}
              className="btn-outline inline-flex items-center gap-2 h-10 px-4 rounded-xl text-[13.5px] font-semibold disabled:opacity-50 transition cursor-pointer"
            >
              <SlidersHorizontal size={15} />
              <span>Sinf dars rejasi</span>
            </button>

            <button
              type="button"
              id="btnAdvanceNextUnit"
              onClick={handleAdvanceNextUnit}
              disabled={saving || !activeGroup}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[13.5px] font-semibold disabled:opacity-50 transition cursor-pointer"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <ChevronRight size={15} />}
              <span>Keyingi Unitga o&apos;tish</span>
            </button>
          </div>
        </div>

        {/* Course Progress Bar + Primary Book Selector */}
        <div className="mt-5 pt-4 border-t border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="flex items-center justify-between text-[12.5px] font-semibold text-slate-600 dark:text-slate-400">
              <span>Kurs o&apos;zlashtirish ko&apos;rsatkichi</span>
              <span className="tabular-nums text-indigo-700 dark:text-indigo-300 font-bold">
                {completionPct}%
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-[#4F46E5] transition-[width] duration-300"
                style={{ width: `${Math.max(4, completionPct)}%` }}
              />
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {allBooks.length > 0 && (
              <select
                aria-label="Guruhning asosiy darsligini tanlash"
                value={primaryBook?.id || ''}
                onChange={(e) => handleSelectCourseBook(e.target.value)}
                className="h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-[13px] font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500 max-w-[260px]"
              >
                {allBooks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              id="btnAddExtraUnit"
              onClick={() => setExtraModalOpen(true)}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[13px] font-semibold hover:bg-indigo-100 dark:hover:bg-indigo-500/25 transition cursor-pointer"
            >
              <Plus size={14} />
              <span>Qo&apos;shimcha Unit qo&apos;shish</span>
            </button>
          </div>
        </div>
      </div>

      {/* Unit Roadmap Grid */}
      {loading ? (
        <div className="card-box p-10 flex items-center justify-center gap-2 text-[14px] text-slate-500">
          <Loader2 size={18} className="animate-spin text-indigo-600" />
          <span>Guruh dars dasturi yuklanmoqda...</span>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="card-box p-5">
            <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
              <div>
                <h3 className="text-[16px] font-bold text-slate-900 dark:text-white">
                  Asosiy darslik bosqichlari ({totalUnits} ta Unit)
                </h3>
                <p className="text-[13px] text-slate-500 dark:text-slate-400">
                  Joriy dars mavzusini almashtirish uchun istalgan Unit ustiga bosing
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 dark:bg-indigo-500/15 px-3 py-1 text-[12.5px] font-semibold text-indigo-700 dark:text-indigo-300">
                <Layers size={13} />
                Hozir: Unit {currentUnit}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
              {Array.from({ length: totalUnits }).map((_, idx) => {
                const uNum = idx + 1;
                const isActive = uNum === currentUnit;
                const isDone = completedUnits.includes(uNum);
                const uTitle = primaryBook?.unitTitles?.[idx] || `Mavzu ${uNum}`;
                return (
                  <div
                    key={uNum}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleSelectUnit(uNum)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelectUnit(uNum);
                      }
                    }}
                    className={`rounded-2xl border p-3.5 text-left transition cursor-pointer flex flex-col justify-between gap-2.5 ${
                      isActive
                        ? 'border-indigo-600 bg-indigo-50/80 dark:bg-indigo-500/15 shadow-sm'
                        : isDone
                          ? 'border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-500/10'
                          : 'border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/50 hover:border-indigo-400'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[12px] font-extrabold tabular-nums ${
                          isActive
                            ? 'text-indigo-700 dark:text-indigo-300'
                            : isDone
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        Unit {uNum}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => handleToggleUnitDone(e, uNum)}
                        title={isDone ? 'O‘tilgan deb belgilangan' : 'O‘tilgan deb belgilash'}
                        aria-label={`Unit ${uNum} holatini o'zgartirish`}
                        className={`h-5 w-5 rounded-full inline-flex items-center justify-center transition cursor-pointer ${
                          isDone
                            ? 'bg-emerald-600 text-white'
                            : 'border border-slate-300 dark:border-slate-600 text-transparent hover:border-emerald-500'
                        }`}
                      >
                        <CheckCircle2 size={12} />
                      </button>
                    </div>
                    <div className="text-[13px] font-bold text-slate-900 dark:text-white line-clamp-2 leading-snug">
                      {uTitle}
                    </div>
                    <div className="text-[11.5px] font-semibold text-slate-500 dark:text-slate-400">
                      {isActive ? 'Faol dars' : isDone ? 'Yakunlangan' : 'Rejada'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Extra Units Section */}
          <div className="card-box p-5">
            <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
              <div>
                <h3 className="text-[16px] font-bold text-slate-900 dark:text-white">
                  Qo&apos;shimcha Unit va mustahkamlash mavzulari
                </h3>
                <p className="text-[13px] text-slate-500 dark:text-slate-400">
                  Guruh ehtiyojiga qarab qo&apos;shilgan maxsus grammatika, speaking yoki imtihon darslari
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExtraModalOpen(true)}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-[13px] font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-500 transition cursor-pointer"
              >
                <Plus size={14} />
                <span>Yangi mavzu</span>
              </button>
            </div>

            {extraUnits.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 p-6 text-center text-[13.5px] text-slate-500 dark:text-slate-400">
                Hozircha qo&apos;shimcha Unit kiritilmagan. Zarurat bo&apos;lganda qo&apos;shimcha mavzu yoki
                takrorlash darsini qo&apos;shing.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {extraUnits.map((ex) => (
                  <div
                    key={ex.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-amber-700 dark:text-amber-400">
                        <FileText size={13} />
                        <span>Qo&apos;shimcha mavzu</span>
                        {ex.pageRange && <span>· {ex.pageRange}-betlar</span>}
                      </div>
                      <div className="text-[14.5px] font-bold text-slate-900 dark:text-white leading-snug">
                        {ex.title}
                      </div>
                      {ex.bookTitle && (
                        <div className="text-[12px] text-slate-500 dark:text-slate-400 truncate">
                          {ex.bookTitle}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveExtraUnit(ex.id)}
                      aria-label="O'chirish"
                      className="h-7 w-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 hover:text-rose-600 transition cursor-pointer shrink-0"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add Extra Unit Modal */}
      {extraModalOpen && (
        <div
          className="fixed inset-0 z-[1475] flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setExtraModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-[16px] font-bold text-slate-900 dark:text-white">
                Qo&apos;shimcha Unit qo&apos;shish
              </h3>
              <button
                type="button"
                onClick={() => setExtraModalOpen(false)}
                aria-label="Yopish"
                className="h-8 w-8 rounded-xl inline-flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X size={17} />
              </button>
            </div>
            <form onSubmit={handleAddExtraUnit} className="p-5 space-y-4">
              <div>
                <label className="block text-[12.5px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Mavzu nomi *
                </label>
                <input
                  type="text"
                  required
                  value={extraTitle}
                  onChange={(e) => setExtraTitle(e.target.value)}
                  placeholder="Masalan: IELTS Speaking Part 2 mustahkamlash"
                  className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-[12.5px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Qaysi kitobdan (ixtiyoriy)
                </label>
                <select
                  value={extraBookId}
                  onChange={(e) => setExtraBookId(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                >
                  <option value="">Asosiy darslik ({primaryBook?.title || 'Tanlanmagan'})</option>
                  {allBooks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[12.5px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Betlar oralig&apos;i (ixtiyoriy)
                </label>
                <input
                  type="text"
                  value={extraPages}
                  onChange={(e) => setExtraPages(e.target.value)}
                  placeholder="Masalan: 44-48"
                  className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setExtraModalOpen(false)}
                  className="h-9 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-[13px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[13px] font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {saving && <Loader2 size={14} className="animate-spin" />}
                  <span>Qo&apos;shish</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Lesson Plan / Test Studio Modal */}
      <AiStudioModal
        open={studioOpen}
        book={primaryBook}
        books={allBooks}
        activeGroup={activeGroup}
        defaultUnitNumber={currentUnit}
        initialMode={studioInitialMode}
        onClose={() => setStudioOpen(false)}
        onHomeworkAssigned={() => {
          showToast('Topshiriq guruhga uyga vazifa sifatida biriktirildi', 'success');
        }}
      />
    </section>
  );
}
