import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileText,
  Layers,
  Loader2,
  Maximize2,
  Plus,
  Search,
  SlidersHorizontal,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { usePlatform } from '../platform/PlatformContext';
import {
  analyzeLibraryBook,
  deleteMediaObject,
  fetchBookUnitKits,
  fetchGroupLibraryBooks,
  fetchGroupUnitProgress,
  generateBookPacingPlan,
  saveGroupUnitProgress,
  saveLibraryBookPlan,
  uploadLibraryBook,
  uploadPlatformFile,
} from '../../services/nvidiaAiService';
import { getTodaysUnitForGroup, normalizeGroupBook } from './curriculumPlanner';
import AiStudioModal from './AiStudioModal';

// Module-level caches for 0ms unit and group switching
const groupLessonsCache = new Map();
const bookUnitKitsCache = new Map();

function parseUnitNumberFromCode(unitCode) {
  const m = String(unitCode || '').match(/(\d+)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 1 ? n : null;
}

export default function MyLessonsScreen() {
  const {
    groups,
    students,
    activeGroupId,
    setActiveGroupId,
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

  const [groupSearch, setGroupSearch] = useState('');
  const [groupBooksApi, setGroupBooksApi] = useState(() => {
    const cached = activeGroup?.id ? groupLessonsCache.get(activeGroup.id) : null;
    return cached?.books || [];
  });
  const [unitProgress, setUnitProgress] = useState(() => {
    const cached = activeGroup?.id ? groupLessonsCache.get(activeGroup.id) : null;
    return cached?.progress || null;
  });
  const [unitKits, setUnitKits] = useState([]);
  const [loading, setLoading] = useState(() => !(activeGroup?.id && groupLessonsCache.has(activeGroup.id)));
  const [saving, setSaving] = useState(false);

  // Extra unit modal state
  const [extraModalOpen, setExtraModalOpen] = useState(false);
  const [extraTitle, setExtraTitle] = useState('');
  const [extraPages, setExtraPages] = useState('');
  const [extraBookId, setExtraBookId] = useState('');

  // Upload group textbook modal state (strictly per-group, separated from Kutubxona)
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [bookTitle, setBookTitle] = useState('');
  const [bookFile, setBookFile] = useState(null);
  const [uploadingBook, setUploadingBook] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const bookFileInputRef = useRef(null);
  const uploadAbortRef = useRef(null);
  const uploadedOrphanPathRef = useRef('');

  // Smart AI Course Pacing Planner modal state
  const [pacingModalOpen, setPacingModalOpen] = useState(false);
  const [pacingCurrentUnit, setPacingCurrentUnit] = useState(1);
  const [pacingLessonsPerUnit, setPacingLessonsPerUnit] = useState(1);
  const [pacingLoading, setPacingLoading] = useState(false);
  const [pacingPlan, setPacingPlan] = useState(null);
  const [pacingSaving, setPacingSaving] = useState(false);

  // Lesson Plan studio modal state (strictly Sinf dars rejasi)
  const [studioOpen, setStudioOpen] = useState(false);

  const filteredGroups = useMemo(() => {
    const list = Array.isArray(groups) ? groups : [];
    const q = groupSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (g) =>
        String(g.name || '').toLowerCase().includes(q) ||
        String(g.level || '').toLowerCase().includes(q) ||
        String(g.time || '').toLowerCase().includes(q)
    );
  }, [groups, groupSearch]);

  const groupStudentCount = useMemo(() => {
    if (!activeGroup?.id) return 0;
    return (Array.isArray(students) ? students : []).filter(
      (s) => s.group === activeGroup.id
    ).length;
  }, [students, activeGroup?.id]);

  const loadData = useCallback(async ({ force = false } = {}) => {
    if (!activeGroup?.id) {
      setGroupBooksApi([]);
      setUnitProgress(null);
      setLoading(false);
      return;
    }
    const cached = !force ? groupLessonsCache.get(activeGroup.id) : null;
    if (cached) {
      setGroupBooksApi(cached.books);
      setUnitProgress(cached.progress);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const [booksRes, progressRes] = await Promise.all([
        fetchGroupLibraryBooks(activeGroup.id, 'group').catch(() => []),
        fetchGroupUnitProgress(activeGroup.id).catch(() => null),
      ]);
      const normalized = Array.isArray(booksRes) ? booksRes.map(normalizeGroupBook) : [];
      groupLessonsCache.set(activeGroup.id, {
        books: normalized,
        progress: progressRes,
        updatedAt: Date.now(),
      });
      setGroupBooksApi(normalized);
      setUnitProgress(progressRes);
    } finally {
      setLoading(false);
    }
  }, [activeGroup?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Listen for instant Jurnal <-> Darslarim curriculum updates
  useEffect(() => {
    const onCurriculumSynced = (ev) => {
      const targetId = ev?.detail?.groupId;
      if (targetId) groupLessonsCache.delete(targetId);
      else groupLessonsCache.clear();
      if (!targetId || targetId === activeGroup?.id) {
        loadData({ force: true });
      }
    };
    window.addEventListener('bis:curriculum-synced', onCurriculumSynced);
    return () => window.removeEventListener('bis:curriculum-synced', onCurriculumSynced);
  }, [activeGroup?.id, loadData]);

  // Strict separation: ONLY books explicitly uploaded for this group (never mix school-wide Kutubxona)
  const groupBooks = useMemo(() => {
    const merged = new Map();
    groupBooksApi.forEach((b) => {
      if (!b?.id) return;
      if (b.isCenterBook === true) return;
      if (b.groupId && activeGroup?.id && b.groupId !== activeGroup.id) return;
      merged.set(b.id, b);
    });
    return Array.from(merged.values());
  }, [groupBooksApi, activeGroup?.id]);

  const primaryBook = useMemo(() => {
    if (unitProgress?.book_id) {
      const found = groupBooks.find((b) => b.id === unitProgress.book_id);
      if (found) return found;
    }
    const todays = getTodaysUnitForGroup({
      books: groupBooks,
      groupId: activeGroup?.id || '',
      scheduleDays: activeGroup?.sched || '',
    });
    if (todays?.book) return todays.book;
    return groupBooks.find((b) => b.isPrimary) || groupBooks[0] || null;
  }, [groupBooks, unitProgress?.book_id, activeGroup?.id, activeGroup?.sched]);

  // Fetch frozen book_unit_kits ONCE per book and keep cached in memory (0ms unit switching!)
  useEffect(() => {
    const bid = primaryBook?.id;
    if (!bid) {
      setUnitKits([]);
      return;
    }
    const cachedKits = bookUnitKitsCache.get(bid);
    if (Array.isArray(cachedKits) && cachedKits.length > 0) {
      setUnitKits(cachedKits);
      return;
    }
    let cancelled = false;
    fetchBookUnitKits(bid)
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res?.kits) ? res.kits : [];
        if (list.length > 0) {
          bookUnitKitsCache.set(bid, list);
          setUnitKits(list);
        } else {
          setUnitKits([]);
        }
      })
      .catch(() => {
        if (!cancelled) setUnitKits([]);
      });
    return () => {
      cancelled = true;
    };
  }, [primaryBook?.id, primaryBook?.status]);

  // Auto-poll while newly uploaded book is indexing real units in background
  useEffect(() => {
    if (!primaryBook?.id || primaryBook.status !== 'indexing') return;
    const timer = setInterval(() => {
      bookUnitKitsCache.delete(primaryBook.id);
      loadData({ force: true });
    }, 3500);
    return () => clearInterval(timer);
  }, [primaryBook?.id, primaryBook?.status, loadData]);

  const kitsByNumber = useMemo(() => {
    const map = {};
    unitKits.forEach((k) => {
      const n = Number(k?.unit_number);
      if (n >= 1) map[n] = k;
    });
    return map;
  }, [unitKits]);

  const totalUnits = Math.max(
    1,
    unitKits.length ||
      Number(primaryBook?.totalUnits) ||
      Number(unitProgress?.total_units) ||
      12
  );
  const journalUnitNum = parseUnitNumberFromCode(activeGroup?.unitCode);
  const currentUnit = Math.min(
    totalUnits,
    Math.max(1, Number(unitProgress?.current_unit) || journalUnitNum || 1)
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

  const unitScheduleByNumber = useMemo(() => {
    const map = {};
    const slots = Array.isArray(primaryBook?.unitPlan) ? primaryBook.unitPlan : [];
    slots.forEach((slot) => {
      const n = Number(slot?.unitNumber || slot?.unit_number);
      if (n >= 1 && !map[n]) {
        map[n] = slot;
      }
    });
    return map;
  }, [primaryBook?.unitPlan]);

  const activeUnitKit = kitsByNumber[currentUnit] || null;
  const rawUnitTitle = String(
    activeUnitKit?.unit_title ||
      unitScheduleByNumber[currentUnit]?.unitTitle ||
      primaryBook?.unitTitles?.[currentUnit - 1] ||
      ''
  ).trim();
  const unitHeadingDisplay =
    !rawUnitTitle ||
    rawUnitTitle.toLowerCase() === `unit ${currentUnit}` ||
    rawUnitTitle.toLowerCase() === `mavzu ${currentUnit}`
      ? `Unit ${currentUnit}`
      : rawUnitTitle.toLowerCase().startsWith(`unit ${currentUnit}`)
        ? rawUnitTitle
        : `Unit ${currentUnit} — ${rawUnitTitle}`;
  const completionPct = Math.round((completedUnits.length / totalUnits) * 100);

  // Optimistic instant persistence (0ms perceived latency + cache sync)
  const persistProgress = async (nextState, successMsg = '') => {
    if (!activeGroup?.id) return;
    const prevSnapshot = unitProgress;
    const mergedOptimistic = {
      ...(unitProgress || {}),
      group_id: activeGroup.id,
      book_id: nextState.book_id ?? primaryBook?.id ?? '',
      book_title: nextState.book_title ?? primaryBook?.title ?? '',
      current_unit: nextState.current_unit ?? currentUnit,
      total_units: nextState.total_units ?? totalUnits,
      completed_units: nextState.completed_units ?? completedUnits,
      extra_units: nextState.extra_units ?? extraUnits,
    };
    setUnitProgress(mergedOptimistic);
    const cached = groupLessonsCache.get(activeGroup.id);
    if (cached) {
      groupLessonsCache.set(activeGroup.id, { ...cached, progress: mergedOptimistic });
    }
    if (successMsg) showToast(successMsg, 'success');

    setSaving(true);
    try {
      const saved = await saveGroupUnitProgress(activeGroup.id, {
        bookId: mergedOptimistic.book_id,
        bookTitle: mergedOptimistic.book_title,
        currentUnit: mergedOptimistic.current_unit,
        totalUnits: mergedOptimistic.total_units,
        completedUnits: mergedOptimistic.completed_units,
        extraUnits: mergedOptimistic.extra_units,
      });
      if (saved) {
        setUnitProgress(saved);
        const curCache = groupLessonsCache.get(activeGroup.id);
        if (curCache) {
          groupLessonsCache.set(activeGroup.id, { ...curCache, progress: saved });
        }
      }
    } catch (err) {
      setUnitProgress(prevSnapshot);
      showToast(err?.message || "Unit holatini saqlab bo'lmadi", 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSelectCourseBook = async (bookId) => {
    const chosen = groupBooks.find((b) => b.id === bookId);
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

  const handleSelectUnit = (unitNum) => {
    if (unitNum === currentUnit) return;
    persistProgress({ current_unit: unitNum });
  };

  const handleToggleUnitDone = (e, unitNum) => {
    e.stopPropagation();
    const exists = completedUnits.includes(unitNum);
    const nextCompleted = exists
      ? completedUnits.filter((n) => n !== unitNum)
      : [...completedUnits, unitNum].sort((a, b) => a - b);
    persistProgress({ completed_units: nextCompleted });
  };

  const handleAddExtraUnit = async (e) => {
    e.preventDefault();
    const titleClean = extraTitle.trim();
    if (!titleClean) {
      showToast("Qo'shimcha mavzu nomini kiriting", 'error');
      return;
    }
    const linkedBook = groupBooks.find((b) => b.id === extraBookId) || primaryBook;
    const newItem = {
      id: `extra-${Date.now()}`,
      title: titleClean,
      pageRange: extraPages.trim(),
      bookId: linkedBook?.id || '',
      bookTitle: linkedBook?.title || '',
      createdAt: new Date().toISOString(),
    };
    const nextExtras = [...extraUnits, newItem];
    setExtraTitle('');
    setExtraPages('');
    setExtraBookId('');
    setExtraModalOpen(false);
    await persistProgress(
      { extra_units: nextExtras },
      "Qo'shimcha Unit guruh dasturiga qo'shildi"
    );
  };

  const handleRemoveExtraUnit = async (extraId) => {
    const nextExtras = extraUnits.filter((ex) => ex.id !== extraId);
    await persistProgress({ extra_units: nextExtras }, "Qo'shimcha Unit olib tashlandi");
  };

  const clearSelectedBookFile = () => {
    if (uploadAbortRef.current) {
      try {
        uploadAbortRef.current.abort();
      } catch {
        // ignore
      }
      uploadAbortRef.current = null;
    }
    if (uploadedOrphanPathRef.current) {
      const orphan = uploadedOrphanPathRef.current;
      uploadedOrphanPathRef.current = '';
      deleteMediaObject(orphan).catch(() => {});
    }
    setBookFile(null);
    setUploadProgress(0);
    setUploadingBook(false);
    if (bookFileInputRef.current) {
      bookFileInputRef.current.value = '';
    }
  };

  const closeAndResetUploadModal = () => {
    clearSelectedBookFile();
    setBookTitle('');
    setUploadModalOpen(false);
  };

  // Upload textbook strictly for this group (does NOT pollute Kutubxona; AI extracts real unit count & titles)
  const handleUploadGroupBook = async (e) => {
    e.preventDefault();
    if (!activeGroup?.id || uploadingBook) return;
    const cleanTitle = bookTitle.trim() || (bookFile ? bookFile.name.replace(/\.[^.]+$/, '') : '');
    if (!cleanTitle) {
      showToast('Guruh darsligi nomini kiriting', 'error');
      return;
    }
    if (!bookFile) {
      showToast('Darslik yoki hujjat faylini tanlang', 'error');
      return;
    }

    const controller = new AbortController();
    uploadAbortRef.current = controller;
    uploadedOrphanPathRef.current = '';
    setUploadingBook(true);
    setUploadProgress(5);

    try {
      const uploaded = await uploadPlatformFile(bookFile, {
        fileName: bookFile.name,
        mimeType: bookFile.type || 'application/octet-stream',
        bucket: 'bis-library',
        signal: controller.signal,
        onProgress: ({ percent, loaded, total }) => {
          const pct =
            typeof percent === 'number'
              ? Math.max(8, Math.min(90, Math.round(percent * 0.9)))
              : total > 0
                ? Math.max(8, Math.min(90, Math.round((loaded / total) * 90)))
                : 40;
          setUploadProgress(pct);
        },
      });

      if (controller.signal.aborted) {
        if (uploaded?.storagePath) {
          deleteMediaObject(uploaded.storagePath).catch(() => {});
        }
        return;
      }

      if (uploaded?.storagePath) {
        uploadedOrphanPathRef.current = uploaded.storagePath;
      }
      setUploadProgress(94);

      const sizeLabel =
        bookFile.size >= 1024 * 1024
          ? `${(bookFile.size / (1024 * 1024)).toFixed(1)} MB`
          : `${Math.max(1, Math.round(bookFile.size / 1024))} KB`;

      const bookRes = await uploadLibraryBook({
        title: cleanTitle,
        level: activeGroup.level || 'Pre-Intermediate',
        subject: 'Ingliz tili',
        groupId: activeGroup.id,
        sourceType: 'group_course',
        isCenterBook: false,
        fileUrl: uploaded.url || uploaded.signedUrl || '',
        storagePath: uploaded.storagePath || '',
        fileName: bookFile.name,
        mimeType: bookFile.type || 'application/octet-stream',
        fileSize: sizeLabel,
        isPrimary: true,
        lessonsPerMonth: 12,
      });

      if (controller.signal.aborted) return;

      // Saved to DB cleanly -> no longer an orphan
      uploadedOrphanPathRef.current = '';
      setUploadProgress(100);

      const createdBook = bookRes?.book || bookRes?.data || bookRes;
      const newBookId = createdBook?.id || '';
      const resolvedUnitsCount = Math.max(1, Number(createdBook?.total_units || createdBook?.totalUnits) || 12);

      // Freeze book structure ONCE in DB (non-blocking)
      if (newBookId) {
        bookUnitKitsCache.delete(newBookId);
        analyzeLibraryBook(newBookId, {
          title: cleanTitle,
          level: activeGroup.level || 'Pre-Intermediate',
          subject: 'Ingliz tili',
        }).catch(() => {});

        await saveGroupUnitProgress(activeGroup.id, {
          bookId: newBookId,
          bookTitle: cleanTitle,
          currentUnit: 1,
          totalUnits: resolvedUnitsCount,
          completedUnits: [],
          extraUnits,
        }).catch(() => {});
      }

      uploadAbortRef.current = null;
      setUploadModalOpen(false);
      setBookTitle('');
      setBookFile(null);
      setUploadProgress(0);
      groupLessonsCache.delete(activeGroup.id);
      await loadData({ force: true });
      showToast(`${activeGroup.name} guruhi uchun darslik yuklandi, Unitlar avtomatik ajratilmoqda`, 'success');
    } catch (err) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        return;
      }
      if (uploadedOrphanPathRef.current) {
        const orphan = uploadedOrphanPathRef.current;
        uploadedOrphanPathRef.current = '';
        deleteMediaObject(orphan).catch(() => {});
      }
      showToast(err?.message || "Darslikni yuklab bo'lmadi", 'error');
    } finally {
      uploadAbortRef.current = null;
      setUploadingBook(false);
    }
  };

  // Smart AI Course Pacing Planner
  const openPacingPlanner = () => {
    setPacingCurrentUnit(currentUnit);
    setPacingLessonsPerUnit(1);
    setPacingPlan(null);
    setPacingModalOpen(true);
  };

  const handleGeneratePacingPlan = async () => {
    if (!primaryBook?.id || !activeGroup?.id || pacingLoading) return;
    setPacingLoading(true);
    try {
      const res = await generateBookPacingPlan(primaryBook.id, {
        groupId: activeGroup.id,
        groupName: activeGroup.name,
        groupLevel: activeGroup.level || '',
        bookTitle: primaryBook.title,
        scheduleDays: activeGroup.sched || activeGroup.daysUz || 'Toq',
        currentUnit: pacingCurrentUnit,
        totalUnits,
        lessonsPerUnit: pacingLessonsPerUnit,
        studentCount: groupStudentCount,
      });
      setPacingPlan(res);
    } catch (err) {
      showToast(err?.message || "Kurs taqvimini tuzib bo'lmadi", 'error');
    } finally {
      setPacingLoading(false);
    }
  };

  const handleConfirmPacingPlan = async () => {
    if (!pacingPlan || !primaryBook?.id || !activeGroup?.id || pacingSaving) return;
    setPacingSaving(true);
    try {
      const slots = Array.isArray(pacingPlan.slots)
        ? pacingPlan.slots
        : Array.isArray(pacingPlan.schedule)
          ? pacingPlan.schedule
          : [];
      await saveLibraryBookPlan({
        bookId: primaryBook.id,
        groupId: activeGroup.id,
        totalUnits,
        lessonsPerMonth: Math.max(4, Math.min(28, Number(pacingPlan.lessonsPerMonth) || 12)),
        startDateIso: slots[0]?.dateIso || new Date().toISOString().slice(0, 10),
        slots,
      });
      const doneBeforeCurrent = Array.from(
        { length: Math.max(0, pacingCurrentUnit - 1) },
        (_, i) => i + 1
      );
      await persistProgress({
        book_id: primaryBook.id,
        book_title: primaryBook.title,
        current_unit: pacingCurrentUnit,
        total_units: totalUnits,
        completed_units: Array.from(new Set([...completedUnits, ...doneBeforeCurrent])).sort(
          (a, b) => a - b
        ),
      });
      setPacingModalOpen(false);
      groupLessonsCache.delete(activeGroup.id);
      await loadData({ force: true });
      showToast('Kurs taqvimi tasdiqlandi va guruhga saqlandi', 'success');
    } catch (err) {
      showToast(err?.message || "Rejani saqlab bo'lmadi", 'error');
    } finally {
      setPacingSaving(false);
    }
  };

  return (
    <section className="screen-view active pb-20" id="screen-my-lessons" data-testid="my-lessons-screen">
      {/* 10-12 Group Switcher Strip */}
      {Array.isArray(groups) && groups.length > 0 && (
        <div className="card-box p-4 mb-5 space-y-3" data-testid="my-lessons-group-switcher">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Users size={16} className="text-indigo-600 dark:text-indigo-400" />
              <span className="text-[14px] font-bold text-slate-900 dark:text-white">
                Guruhlarim ({groups.length} ta)
              </span>
            </div>
            {groups.length > 4 && (
              <div className="relative w-full sm:w-64">
                <Search
                  size={14}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="text"
                  value={groupSearch}
                  onChange={(e) => setGroupSearch(e.target.value)}
                  placeholder="Guruh nomi yoki daraja..."
                  aria-label="Guruh qidirish"
                  className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] pl-9 pr-3 text-[13px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                />
              </div>
            )}
          </div>

          <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1">
            {filteredGroups.map((g) => {
              const isSelected = g.id === activeGroup?.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setActiveGroupId(g.id)}
                  className={`shrink-0 min-w-[205px] max-w-[250px] text-left rounded-2xl border px-3.5 py-2.5 transition cursor-pointer ${
                    isSelected
                      ? 'border-indigo-600 dark:border-indigo-400/50 bg-indigo-50/90 dark:bg-indigo-500/20 shadow-sm'
                      : 'border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#1B2130] hover:border-indigo-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[13.5px] font-bold truncate ${
                        isSelected
                          ? 'text-indigo-800 dark:text-indigo-200'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {g.name}
                    </span>
                    {(isSelected ? `Unit ${currentUnit}` : g.unitCode) && (
                      <span className="shrink-0 rounded-full bg-indigo-600/10 dark:bg-indigo-400/20 px-2 py-0.5 text-[10.5px] font-bold text-indigo-700 dark:text-indigo-200">
                        {isSelected ? `Unit ${currentUnit}` : g.unitCode}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[11.5px] text-slate-500 dark:text-slate-400 truncate">
                    <span>{g.level || 'Umumiy'}</span>
                    {g.time && (
                      <>
                        <span>·</span>
                        <span>{g.time}</span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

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
                {primaryBook ? unitHeadingDisplay : 'Guruh darsligi biriktirilmagan'}
              </h2>

              <div className="flex items-center flex-wrap gap-2.5 text-[13px] text-slate-600 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                  <BookOpen size={14} className="text-indigo-600 dark:text-indigo-400" />
                  {primaryBook?.title || 'Ushbu guruhga shaxsiy darslik yuklang'}
                </span>
                {primaryBook && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {completedUnits.length} / {totalUnits} Unit o&apos;tilgan ({completionPct}%)
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex items-center flex-wrap gap-2.5 shrink-0">
            {primaryBook ? (
              <>
                <button
                  type="button"
                  id="btnOpenTodayLessonFullscreen"
                  onClick={() => openClassroomReader(primaryBook)}
                  className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[13.5px] font-semibold shadow-sm transition cursor-pointer"
                >
                  <Maximize2 size={15} />
                  <span>Bugungi darsni ochish</span>
                </button>

                <button
                  type="button"
                  id="btnOpenLessonPlanStudio"
                  onClick={() => setStudioOpen(true)}
                  className="btn-outline inline-flex items-center gap-2 h-10 px-4 rounded-xl text-[13.5px] font-semibold transition cursor-pointer"
                >
                  <SlidersHorizontal size={15} />
                  <span>Sinf dars rejasi</span>
                </button>

                <button
                  type="button"
                  id="btnOpenCoursePacingPlanner"
                  onClick={openPacingPlanner}
                  className="btn-outline inline-flex items-center gap-2 h-10 px-3.5 rounded-xl text-[13.5px] font-semibold transition cursor-pointer"
                >
                  <Calendar size={15} />
                  <span>Kurs taqvimi</span>
                </button>

                <button
                  type="button"
                  id="btnAdvanceNextUnit"
                  onClick={handleAdvanceNextUnit}
                  disabled={!activeGroup}
                  className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[13.5px] font-semibold disabled:opacity-50 transition cursor-pointer"
                >
                  <ChevronRight size={15} />
                  <span>Keyingi Unitga o&apos;tish</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                id="btnUploadFirstGroupBook"
                onClick={() => setUploadModalOpen(true)}
                disabled={!activeGroup}
                className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[13.5px] font-semibold shadow-sm transition cursor-pointer"
              >
                <Upload size={15} />
                <span>Guruh darsligini yuklash</span>
              </button>
            )}
          </div>
        </div>

        {/* Course Progress Bar + Group Book Selector + Upload New Group Textbook */}
        <div className="mt-5 pt-4 border-t border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="flex items-center justify-between text-[12.5px] font-semibold text-slate-600 dark:text-slate-400">
              <span>Kurs o&apos;zlashtirish ko&apos;rsatkichi</span>
              <span className="tabular-nums text-indigo-700 dark:text-indigo-300 font-bold">
                {primaryBook ? `${completionPct}%` : '0%'}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-[#4F46E5] transition-[width] duration-300"
                style={{ width: `${primaryBook ? Math.max(4, completionPct) : 0}%` }}
              />
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {groupBooks.length > 0 && (
              <select
                aria-label="Guruhning asosiy darsligini tanlash"
                value={primaryBook?.id || ''}
                onChange={(e) => handleSelectCourseBook(e.target.value)}
                className="h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-[13px] font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500 max-w-[240px]"
              >
                {groupBooks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              id="btnUploadGroupTextbook"
              onClick={() => setUploadModalOpen(true)}
              disabled={!activeGroup}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-[13px] font-semibold hover:border-indigo-500 transition cursor-pointer"
            >
              <Upload size={14} />
              <span>Guruh darsligini yuklash</span>
            </button>

            <button
              type="button"
              id="btnAddExtraUnit"
              onClick={() => setExtraModalOpen(true)}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[13px] font-semibold hover:bg-indigo-100 dark:hover:bg-indigo-500/25 transition cursor-pointer"
            >
              <Plus size={14} />
              <span>Qo&apos;shimcha Unit</span>
            </button>
          </div>
        </div>
      </div>

      {/* Unit Roadmap Grid or Clean Empty State */}
      {loading ? (
        <div className="card-box p-10 flex items-center justify-center gap-2 text-[14px] text-slate-500">
          <Loader2 size={18} className="animate-spin text-indigo-600" />
          <span>Guruh dars dasturi yuklanmoqda...</span>
        </div>
      ) : !primaryBook ? (
        <div className="card-box p-10 text-center space-y-3" data-testid="my-lessons-empty-book">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">
            <BookOpen size={22} />
          </div>
          <h3 className="text-[18px] font-bold text-slate-900 dark:text-white">
            {activeGroup?.name || 'Ushbu guruh'} uchun darslik hali yuklanmagan
          </h3>
          <p className="mx-auto max-w-lg text-[14px] text-slate-500 dark:text-slate-400">
            Har bir guruhning o&apos;z darsligi shu yerda alohida saqlanadi va umumiy markaz
            kutubxonasi bilan aralashmaydi. Darslikni yuklagach, Unitlar va kurs taqvimini bir
            zumda tasdiqlashingiz mumkin.
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setUploadModalOpen(true)}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[13.5px] font-semibold transition cursor-pointer"
            >
              <Upload size={15} />
              <span>Guruh darsligini yuklash</span>
            </button>
          </div>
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
              <div className="flex items-center gap-2">
                {saving && (
                  <span className="inline-flex items-center gap-1 text-[12px] text-slate-400">
                    <Loader2 size={12} className="animate-spin" />
                    Saqlanmoqda
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 dark:bg-indigo-500/15 px-3 py-1 text-[12.5px] font-semibold text-indigo-700 dark:text-indigo-300">
                  <Layers size={13} />
                  Hozir: Unit {currentUnit}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
              {Array.from({ length: totalUnits }).map((_, idx) => {
                const uNum = idx + 1;
                const isActive = uNum === currentUnit;
                const isDone = completedUnits.includes(uNum);
                const slot = unitScheduleByNumber[uNum];
                const kit = kitsByNumber[uNum];
                const rawCardTitle =
                  kit?.unit_title ||
                  slot?.unitTitle ||
                  primaryBook?.unitTitles?.[idx] ||
                  '';
                const uTitle =
                  String(rawCardTitle)
                    .replace(new RegExp(`^unit\\s*${uNum}\\s*[:—–-]?\\s*`, 'i'), '')
                    .trim() || `Unit ${uNum}`;
                return (
                  <div
                    key={uNum}
                    role="button"
                    tabIndex={0}
                    data-testid={`unit-card-${uNum}`}
                    onClick={() => handleSelectUnit(uNum)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelectUnit(uNum);
                      }
                    }}
                    className={`rounded-2xl border p-3.5 text-left transition cursor-pointer flex flex-col justify-between gap-2 ${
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
                        title={isDone ? "O'tilgan deb belgilangan" : "O'tilgan deb belgilash"}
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
                    <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <span>{isActive ? 'Faol dars' : isDone ? 'Yakunlangan' : 'Rejada'}</span>
                      {(slot?.dateIso || kit?.page_range) && (
                        <span className="tabular-nums opacity-80">
                          {slot?.dateIso ? slot.dateIso.slice(5) : `${kit.page_range}-bet`}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Instant 0ms Active Unit Preview Strip (from cached book_unit_kits) */}
            {activeUnitKit && (
              <div
                data-testid="active-unit-kit-panel"
                className="mt-4 rounded-2xl border border-indigo-200/80 dark:border-indigo-500/25 bg-indigo-50/40 dark:bg-indigo-500/[0.06] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center flex-wrap gap-2 text-[12px] font-semibold text-indigo-700 dark:text-indigo-300">
                    <span>Unit {currentUnit} tafsiloti</span>
                    {activeUnitKit.page_range && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{activeUnitKit.page_range}-betlar</span>
                      </>
                    )}
                    {unitScheduleByNumber[currentUnit]?.dateIso && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          Reja sanasi: {unitScheduleByNumber[currentUnit].dateIso}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="text-[14.5px] font-bold text-slate-900 dark:text-white">
                    {activeUnitKit.unit_title || `Unit ${currentUnit}`}
                  </div>
                  {activeUnitKit.summary_uz && (
                    <p className="text-[13px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      {activeUnitKit.summary_uz}
                    </p>
                  )}
                  {Array.isArray(activeUnitKit.frozen_vocab_json) &&
                    activeUnitKit.frozen_vocab_json.length > 0 && (
                      <div className="pt-1 text-[12px] text-slate-600 dark:text-slate-400">
                        <strong className="text-slate-800 dark:text-slate-200">
                          Faol lug&apos;at:
                        </strong>{' '}
                        {activeUnitKit.frozen_vocab_json
                          .slice(0, 6)
                          .map((v) => v.word || String(v))
                          .join(' · ')}
                      </div>
                    )}
                </div>
                <button
                  type="button"
                  onClick={() => setStudioOpen(true)}
                  className="shrink-0 inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[13px] font-semibold transition cursor-pointer"
                >
                  <SlidersHorizontal size={14} />
                  <span>Sinf dars rejasi</span>
                </button>
              </div>
            )}
          </div>

          {/* Extra Units Section */}
          <div className="card-box p-5">
            <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
              <div>
                <h3 className="text-[16px] font-bold text-slate-900 dark:text-white">
                  Qo&apos;shimcha Unit va mustahkamlash mavzulari
                </h3>
                <p className="text-[13px] text-slate-500 dark:text-slate-400">
                  Guruh ehtiyojiga qarab qo&apos;shilgan maxsus grammatika, speaking yoki imtihon
                  darslari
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
                Hozircha qo&apos;shimcha Unit kiritilmagan. Zarurat bo&apos;lganda qo&apos;shimcha
                mavzu yoki takrorlash darsini qo&apos;shing.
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

      {/* Upload Group Textbook Modal (Strictly scoped to activeGroup) */}
      {uploadModalOpen && (
        <div
          className="fixed inset-0 z-[1475] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeAndResetUploadModal();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Guruh darsligini yuklash"
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-[16px] font-bold text-slate-900 dark:text-white">
                  Guruh darsligini yuklash
                </h3>
                <p className="text-[12px] text-slate-500 dark:text-slate-400">
                  Faqat {activeGroup?.name || 'tanlangan guruh'} uchun saqlanadi
                </p>
              </div>
              <button
                type="button"
                onClick={closeAndResetUploadModal}
                aria-label="Yopish"
                className="h-8 w-8 rounded-xl inline-flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X size={17} />
              </button>
            </div>

            <form onSubmit={handleUploadGroupBook} className="p-5 space-y-4">
              <div>
                <label className="block text-[12.5px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Darslik nomi *
                </label>
                <input
                  type="text"
                  required
                  value={bookTitle}
                  onChange={(e) => setBookTitle(e.target.value)}
                  placeholder="Masalan: Laser A2+ Student's Book"
                  className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] px-3 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                />
              </div>

              <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/[0.05] px-3.5 py-2.5 text-[12.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                Kitob yuklangach, uning <strong>haqiqiy Unitlar soni</strong> va har bir Unit
                sarlavhasi avtomatik ajratib olinadi.
              </div>

              <div>
                <label className="block text-[12.5px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Kitob yoki hujjat fayli *
                </label>
                <input
                  ref={bookFileInputRef}
                  type="file"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      setBookFile(f);
                      setUploadProgress(0);
                      if (!bookTitle.trim()) {
                        setBookTitle(f.name.replace(/\.[^.]+$/, ''));
                      }
                    }
                    e.target.value = '';
                  }}
                />
                <div className="relative flex items-center gap-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0D1117] px-4 py-3.5 hover:border-indigo-500 transition">
                  <button
                    type="button"
                    disabled={uploadingBook}
                    onClick={() => bookFileInputRef.current?.click()}
                    className="flex-1 min-w-0 text-left flex items-center justify-between gap-3 cursor-pointer disabled:opacity-70"
                  >
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {bookFile ? bookFile.name : 'Istalgan kitob yoki hujjatni tanlang'}
                      </div>
                      <div className="text-[11.5px] text-slate-500 dark:text-slate-400">
                        {bookFile
                          ? `${(bookFile.size / (1024 * 1024)).toFixed(2)} MB`
                          : 'PDF, DOCX, EPUB, PPTX, DJVU, TXT va boshqalar · 100 MB gacha'}
                      </div>
                    </div>
                    {!bookFile && (
                      <Upload size={16} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
                    )}
                  </button>
                  {bookFile && (
                    <button
                      type="button"
                      onClick={clearSelectedBookFile}
                      aria-label="Tanlangan faylni o'chirish"
                      title="Faylni o'chirish"
                      className="h-7 w-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:bg-rose-500/15 hover:text-rose-500 transition cursor-pointer shrink-0"
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>

                {uploadingBook && (
                  <div className="mt-2.5 space-y-1">
                    <div className="flex items-center justify-between text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                      <span>Bulutli xotiraga yuklanmoqda...</span>
                      <span className="tabular-nums font-semibold text-indigo-600 dark:text-indigo-400">
                        {uploadProgress}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-indigo-600 transition-all duration-200"
                        style={{ width: `${Math.max(5, uploadProgress)}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={closeAndResetUploadModal}
                  className="h-9 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-[13px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={uploadingBook || !bookFile}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[13px] font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {uploadingBook && <Loader2 size={14} className="animate-spin" />}
                  <span>
                    {uploadingBook ? `Yuklanmoqda (${uploadProgress}%)` : 'Saqlash'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Smart AI Course Pacing Planner Modal */}
      {pacingModalOpen && primaryBook && (
        <div
          className="fixed inset-0 z-[1476] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !pacingSaving) setPacingModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Kurs taqvimi va Unit taqsimoti"
            className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-[16.5px] font-bold text-slate-900 dark:text-white">
                  Kurs taqvimi va Unit taqsimoti
                </h3>
                <p className="text-[12.5px] text-slate-500 dark:text-slate-400">
                  {activeGroup?.name} · {primaryBook.title} · {activeGroup?.sched || 'Toq kunlar'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !pacingSaving && setPacingModalOpen(false)}
                aria-label="Yopish"
                className="h-8 w-8 rounded-xl inline-flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X size={17} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    Hozir qaysi Unitdasiz
                  </label>
                  <select
                    value={pacingCurrentUnit}
                    onChange={(e) => setPacingCurrentUnit(Number(e.target.value) || 1)}
                    className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] px-3 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                  >
                    {Array.from({ length: totalUnits }).map((_, i) => {
                      const n = i + 1;
                      const labelTitle = String(
                        kitsByNumber[n]?.unit_title || primaryBook?.unitTitles?.[i] || ''
                      )
                        .replace(new RegExp(`^unit\\s*${n}\\s*[:—–-]?\\s*`, 'i'), '')
                        .trim();
                      return (
                        <option key={n} value={n}>
                          Unit {n}
                          {labelTitle && labelTitle.toLowerCase() !== `unit ${n}`
                            ? `: ${labelTitle}`
                            : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    Har 1 Unit uchun dars soni
                  </label>
                  <select
                    value={pacingLessonsPerUnit}
                    onChange={(e) => setPacingLessonsPerUnit(Number(e.target.value) || 1)}
                    className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] px-3 text-[13.5px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                  >
                    <option value={1}>1 dars = 1 Unit</option>
                    <option value={2}>2 dars = 1 Unit</option>
                    <option value={3}>3 dars = 1 Unit</option>
                  </select>
                </div>

                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={handleGeneratePacingPlan}
                    disabled={pacingLoading}
                    className="w-full inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[13px] font-semibold disabled:opacity-50 transition cursor-pointer"
                  >
                    {pacingLoading ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Calendar size={14} />
                    )}
                    <span>{pacingLoading ? 'Hisoblanmoqda...' : 'Taqvimni tuzish'}</span>
                  </button>
                </div>
              </div>

              {pacingPlan && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-indigo-500/25 bg-indigo-50/70 dark:bg-indigo-500/10 p-4 space-y-1">
                    <div className="text-[13.5px] font-bold text-indigo-900 dark:text-indigo-200">
                      Taxminiy yakunlash sanasi: {pacingPlan.estimatedFinishDate || '—'} · Jami{' '}
                      {pacingPlan.totalRemainingLessons || pacingPlan.slots?.length || 0} ta dars
                    </div>
                    {pacingPlan.summaryUz && (
                      <p className="text-[13px] text-slate-700 dark:text-slate-300 leading-relaxed">
                        {pacingPlan.summaryUz}
                      </p>
                    )}
                  </div>

                  <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200/70 dark:divide-slate-800">
                    {(pacingPlan.slots || pacingPlan.schedule || []).map((slot, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px] bg-white dark:bg-[#0D1117]"
                      >
                        <div className="min-w-0">
                          <span className="font-bold text-indigo-700 dark:text-indigo-300">
                            Unit {slot.unitNumber}
                          </span>
                          <span className="mx-1.5 text-slate-400">·</span>
                          <span className="font-semibold text-slate-800 dark:text-slate-100">
                            {String(
                              slot.unitTitle ||
                                slot.topicTitle ||
                                kitsByNumber[slot.unitNumber]?.unit_title ||
                                ''
                            )
                              .replace(new RegExp(`^unit\\s*${slot.unitNumber}\\s*[:—–-]?\\s*`, 'i'), '')
                              .trim() || `Unit ${slot.unitNumber}`}
                          </span>
                        </div>
                        <span className="shrink-0 text-[12px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                          {slot.dateIso}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPacingModalOpen(false)}
                className="h-9 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-[13px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Yopish
              </button>
              {pacingPlan && (
                <button
                  type="button"
                  onClick={handleConfirmPacingPlan}
                  disabled={pacingSaving}
                  className="inline-flex items-center gap-1.5 h-9 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[13px] font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {pacingSaving ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <CheckCircle2 size={14} />
                  )}
                  <span>Rejani tasdiqlash</span>
                </button>
              )}
            </div>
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
                  {groupBooks.map((b) => (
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

      {/* Focused Lesson Plan Modal (ONLY Sinf dars rejasi — zero homework/IELTS clutter) */}
      <AiStudioModal
        open={studioOpen}
        book={
          primaryBook
            ? {
                ...primaryBook,
                totalUnits,
                unitTitles:
                  unitKits.length > 0
                    ? unitKits.map((k) => k.unit_title)
                    : primaryBook.unitTitles || [],
              }
            : null
        }
        books={groupBooks}
        activeGroup={activeGroup}
        defaultUnitNumber={currentUnit}
        frozenKit={activeUnitKit}
        unitKits={unitKits}
        initialMode="lesson_plan"
        allowedModes={['lesson_plan']}
        onClose={() => setStudioOpen(false)}
      />
    </section>
  );
}
