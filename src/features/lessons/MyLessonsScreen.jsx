import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Select from '../../shared/components/ui/Select';
import DeviceBookStatusBadge from './DeviceBookStatusBadge';
import {
  BookMarked,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  FileText,
  GitMerge,
  HardDrive,
  Home,
  Layers,
  Loader2,
  Maximize2,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { usePlatform } from '../platform/PlatformContext';
import { useAuth } from '../auth/AuthContext';
import {
  attachCatalogBookToGroup,
  attachExistingBookToGroup,
  checkDuplicateLibraryBook,
  computeFileSha256Hex,
  confirmLibraryBookUpload,
  deleteLibraryBook,
  deleteMediaObject,
  fetchBookUnitKits,
  fetchCatalogBooks,
  fetchGroupLibraryBooks,
  fetchGroupUnitProgress,
  requestPresignedUpload,
  saveBookUnitKits,
  saveGroupUnitProgress,
  uploadFileDirectToR2,
} from '../../services/nvidiaAiService';
import {
  buildUnitWeeklySchedule,
  getTodaysUnitForGroup,
  normalizeGroupBook,
} from './curriculumPlanner';
import {
  compressImageToWebP,
  computeSequentialMergeState,
  computeSequentialUnitStatus,
  createLatestRequestGuard,
  formatUnifiedUnitDisplay,
  getBookTypeMeta,
  parseUnitNumberFromCode,
} from './lessonUploadUtils';
import {
  computePdfPage,
  getCatalogBookByR2Key,
  getCatalogBookBySlug,
  getPairedCatalogBook,
} from '../../../shared/catalogBooksData';
import GroupScheduleAndBooksModal from './GroupScheduleAndBooksModal';
import CatalogBookPickerModal from './CatalogBookPickerModal';
import AdminCatalogR2Modal from './AdminCatalogR2Modal';
import {
  collectBookCacheAliases,
  downloadAndSaveBookToDevice,
  resolveCanonicalBookCacheKey,
} from '../../services/pdfSessionCache';
import { resolveApiUrl } from '../../shared/utils/apiBase';

// Module + sessionStorage caches for instant 0ms group & unit navigation across screens
const SESSION_LESSONS_CACHE_KEY = 'bis_group_lessons_cache_v1';
const SESSION_KITS_CACHE_KEY = 'bis_book_kits_cache_v1';
const CACHE_FRESH_TTL_MS = 5 * 60 * 1000;

const groupLessonsCache = new Map();
const bookUnitKitsCache = new Map();

function hydrateSessionCachesOnce() {
  if (typeof window === 'undefined') return;
  try {
    const rawLessons = window.sessionStorage.getItem(SESSION_LESSONS_CACHE_KEY);
    if (rawLessons) {
      const parsed = JSON.parse(rawLessons);
      if (parsed && typeof parsed === 'object') {
        Object.entries(parsed).forEach(([gid, val]) => {
          if (gid && val && Array.isArray(val.books)) {
            groupLessonsCache.set(gid, val);
          }
        });
      }
    }
    const rawKits = window.sessionStorage.getItem(SESSION_KITS_CACHE_KEY);
    if (rawKits) {
      const parsed = JSON.parse(rawKits);
      if (parsed && typeof parsed === 'object') {
        Object.entries(parsed).forEach(([bid, kits]) => {
          if (bid && Array.isArray(kits)) {
            bookUnitKitsCache.set(bid, kits);
          }
        });
      }
    }
  } catch {
    // ignore storage quota/parse errors
  }
}

function persistGroupLessonsCache() {
  if (typeof window === 'undefined') return;
  try {
    const obj = {};
    let count = 0;
    for (const [k, v] of groupLessonsCache.entries()) {
      if (count >= 24) break;
      obj[k] = v;
      count += 1;
    }
    window.sessionStorage.setItem(SESSION_LESSONS_CACHE_KEY, JSON.stringify(obj));
  } catch {
    // non-fatal
  }
}

function persistBookUnitKitsCache() {
  if (typeof window === 'undefined') return;
  try {
    const obj = {};
    let count = 0;
    for (const [k, v] of bookUnitKitsCache.entries()) {
      if (count >= 30) break;
      obj[k] = v;
      count += 1;
    }
    window.sessionStorage.setItem(SESSION_KITS_CACHE_KEY, JSON.stringify(obj));
  } catch {
    // non-fatal
  }
}

hydrateSessionCachesOnce();

export function readCachedGroupLessons(groupId) {
  if (!groupId) return null;
  return groupLessonsCache.get(groupId) || null;
}

export function readCachedBookUnitKits(bookId) {
  if (!bookId) return [];
  return bookUnitKitsCache.get(bookId) || [];
}

export function writeCachedGroupLessons(groupId, entry) {
  if (!groupId || !entry) return;
  groupLessonsCache.set(groupId, { ...entry, updatedAt: Date.now() });
  persistGroupLessonsCache();
}

export function writeCachedBookUnitKits(bookId, kits) {
  if (!bookId || !Array.isArray(kits)) return;
  bookUnitKitsCache.set(bookId, kits);
  persistBookUnitKitsCache();
}

export default function MyLessonsScreen() {
  const { user } = useAuth();
  const isAdmin = useMemo(() => {
    const role = String(user?.dbRole || user?.role || '').trim().toLowerCase();
    return ['admin', 'director', 'super_admin', 'owner'].includes(role);
  }, [user?.dbRole, user?.role]);

  const {
    groups,
    activeGroupId,
    setActiveGroupId,
    saveGroupCurriculum,
    syncGroupUnitProgressToContext,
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

  // Monotonic sequence guard so stale responses NEVER bounce unit state backward
  const requestGuardRef = useRef(createLatestRequestGuard());
  const uploadControllersRef = useRef(new Map());

  const [groupSearch, setGroupSearch] = useState('');
  const [groupBooksApi, setGroupBooksApi] = useState(() => {
    const cached = activeGroup?.id ? groupLessonsCache.get(activeGroup.id) : null;
    return cached?.books || [];
  });
  const [unitProgress, setUnitProgress] = useState(() => {
    const cached = activeGroup?.id ? groupLessonsCache.get(activeGroup.id) : null;
    return cached?.progress || null;
  });
  const [unitKitsByBookId, setUnitKitsByBookId] = useState({});
  const [loading, setLoading] = useState(
    () => !(activeGroup?.id && groupLessonsCache.has(activeGroup.id))
  );
  const [saving, setSaving] = useState(false);

  // Local 0ms preview unit (clicking a unit card previews its details at 0ms without writing to DB!)
  const [previewUnit, setPreviewUnit] = useState(null);
  // Active book whose independent Unit list is currently displayed
  const [selectedRoadmapBookId, setSelectedRoadmapBookId] = useState('');
  // Clean split filter: 'all' | 'upcoming' (O'tilmagan) | 'completed' (O'tilgan)
  const [unitStatusFilter, setUnitStatusFilter] = useState('all');

  // Centralized 10-book Catalog Picker & Admin R2 PDF Manager modal states
  const [catalogPickerOpen, setCatalogPickerOpen] = useState(false);
  const [r2ManagerOpen, setR2ManagerOpen] = useState(false);
  const [catalogOffsetsMap, setCatalogOffsetsMap] = useState({});
  const [catalogR2ReadyMap, setCatalogR2ReadyMap] = useState({});

  // Unified Schedule & Unit Pages Modal state (teacher book upload replaced by Catalog Picker)
  const [scheduleBooksModalOpen, setScheduleBooksModalOpen] = useState(false);
  const [modalInitialTab, setModalInitialTab] = useState('unit_pages');

  const openGroupModal = (tab = 'unit_pages') => {
    if (tab === 'books') {
      setCatalogPickerOpen(true);
      return;
    }
    setModalInitialTab(tab);
    setScheduleBooksModalOpen(true);
  };

  // Keep local uploadQueue state cleanly for backward-compatible handlers
  const [uploadQueue, setUploadQueue] = useState([]);

  const refreshCatalogMeta = useCallback(async () => {
    try {
      const data = await fetchCatalogBooks({ refresh: false });
      if (Array.isArray(data?.books)) {
        const offMap = {};
        const readyMap = {};
        data.books.forEach((cb) => {
          offMap[cb.slug] = Number(cb.pageOffset || 0);
          readyMap[cb.slug] = Boolean(cb.r2Exists);
        });
        setCatalogOffsetsMap(offMap);
        setCatalogR2ReadyMap(readyMap);
      }
    } catch {
      // non-fatal fallback to default 0 offsets
    }
  }, []);

  useEffect(() => {
    refreshCatalogMeta();
    const onOffsetUpdated = (ev) => {
      const slug = ev?.detail?.slug;
      const off = Number(ev?.detail?.pageOffset);
      if (slug && Number.isFinite(off)) {
        setCatalogOffsetsMap((prev) => ({ ...prev, [slug]: off }));
      }
    };
    window.addEventListener('bis:catalog-offset-updated', onOffsetUpdated);
    return () => window.removeEventListener('bis:catalog-offset-updated', onOffsetUpdated);
  }, [refreshCatalogMeta]);

  // Extra unit modal state
  const [extraModalOpen, setExtraModalOpen] = useState(false);
  const [extraTitle, setExtraTitle] = useState('');
  const [extraPages, setExtraPages] = useState('');
  const [extraBookId, setExtraBookId] = useState('');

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

  // Keep latest context callback in ref so loadData identity ONLY changes when activeGroup.id changes
  const syncProgressRef = useRef(syncGroupUnitProgressToContext);
  syncProgressRef.current = syncGroupUnitProgressToContext;
  const loadedGroupIdRef = useRef('');

  const loadData = useCallback(
    async ({ force = false, silent = false } = {}) => {
      const targetGid = activeGroup?.id || '';
      if (!targetGid) {
        loadedGroupIdRef.current = '';
        setGroupBooksApi([]);
        setUnitProgress(null);
        setLoading(false);
        return;
      }
      const cached = groupLessonsCache.get(targetGid) || null;
      const alreadyShowingGroup = loadedGroupIdRef.current === targetGid;
      if (cached && !force) {
        loadedGroupIdRef.current = targetGid;
        setGroupBooksApi(cached.books);
        setUnitProgress(cached.progress);
        setLoading(false);
        const isFresh = Date.now() - Number(cached.updatedAt || 0) < CACHE_FRESH_TTL_MS;
        const hasIndexing = Array.isArray(cached.books) && cached.books.some((b) => b.status === 'indexing');
        if (isFresh && !hasIndexing) {
          return;
        }
      } else if (!silent && !cached && !alreadyShowingGroup) {
        setLoading(true);
      }

      const seq = requestGuardRef.current.nextSeq();
      try {
        const [booksRes, progressRes] = await Promise.all([
          fetchGroupLibraryBooks(targetGid, 'group').catch(() => []),
          fetchGroupUnitProgress(targetGid).catch(() => null),
        ]);
        const normalized = Array.isArray(booksRes) ? booksRes.map(normalizeGroupBook) : [];
        if (!requestGuardRef.current.isLatest(seq)) {
          return;
        }
        loadedGroupIdRef.current = targetGid;
        writeCachedGroupLessons(targetGid, {
          books: normalized,
          progress: progressRes,
        });
        setGroupBooksApi(normalized);
        setUnitProgress(progressRes);
        if (progressRes && typeof syncProgressRef.current === 'function') {
          syncProgressRef.current(targetGid, progressRes);
        }
      } finally {
        setLoading(false);
      }
    },
    [activeGroup?.id]
  );

  useEffect(() => {
    setPreviewUnit(null);
    loadData();
  }, [loadData]);

  // Listen for curriculum sync events
  useEffect(() => {
    const onCurriculumSynced = (ev) => {
      const targetId = ev?.detail?.groupId;
      if (targetId) groupLessonsCache.delete(targetId);
      else groupLessonsCache.clear();
      if (!targetId || targetId === activeGroup?.id) {
        loadData({ force: true, silent: true });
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
    const mainTextbook = groupBooks.find(
      (b) => (b.bookType || b.book_type) === 'main_textbook'
    );
    if (unitProgress?.book_id) {
      const found = groupBooks.find((b) => b.id === unitProgress.book_id);
      if (found) return found;
    }
    if (mainTextbook) return mainTextbook;
    const todays = getTodaysUnitForGroup({
      books: groupBooks,
      groupId: activeGroup?.id || '',
      scheduleDays: activeGroup?.sched || '',
    });
    if (todays?.book) return todays.book;
    return groupBooks.find((b) => b.isPrimary) || groupBooks[0] || null;
  }, [groupBooks, unitProgress?.book_id, activeGroup?.id, activeGroup?.sched]);

  // Fetch frozen book_unit_kits for all attached group books and keep cached in memory
  useEffect(() => {
    if (groupBooks.length === 0) return;
    let cancelled = false;
    groupBooks.forEach((book) => {
      const bid = book?.id;
      if (!bid) return;
      const cachedKits = bookUnitKitsCache.get(bid);
      if (Array.isArray(cachedKits) && cachedKits.length > 0) {
        setUnitKitsByBookId((prev) => (prev[bid] ? prev : { ...prev, [bid]: cachedKits }));
        return;
      }
      fetchBookUnitKits(bid)
        .then((res) => {
          if (cancelled) return;
          const list = Array.isArray(res?.kits) ? res.kits : [];
          if (list.length > 0) {
            writeCachedBookUnitKits(bid, list);
            setUnitKitsByBookId((prev) => ({ ...prev, [bid]: list }));
          }
        })
        .catch(() => {});
    });
    return () => {
      cancelled = true;
    };
  }, [groupBooks]);

  // Silent bounded poll while any newly uploaded book is extracting real Units in background (NEVER flashes full-page loader!)
  const indexingBookSignature = useMemo(
    () =>
      groupBooks
        .filter((b) => b.status === 'indexing')
        .map((b) => b.id)
        .sort()
        .join(','),
    [groupBooks]
  );

  useEffect(() => {
    if (!indexingBookSignature) return undefined;
    const ids = indexingBookSignature.split(',').filter(Boolean);
    let ticks = 0;
    const timer = setInterval(() => {
      ticks += 1;
      if (ticks > 12) {
        clearInterval(timer);
        return;
      }
      ids.forEach((id) => bookUnitKitsCache.delete(id));
      loadData({ force: true, silent: true });
    }, 4000);
    return () => clearInterval(timer);
  }, [indexingBookSignature, loadData]);

  // Each book maintains its OWN independent Unit list (never mixed with another book)
  const roadmapBook = useMemo(() => {
    if (selectedRoadmapBookId) {
      const found = groupBooks.find((b) => b.id === selectedRoadmapBookId);
      if (found) return found;
    }
    return primaryBook;
  }, [groupBooks, selectedRoadmapBookId, primaryBook]);

  const unitKits = useMemo(
    () => (roadmapBook?.id ? unitKitsByBookId[roadmapBook.id] || [] : []),
    [roadmapBook?.id, unitKitsByBookId]
  );

  const kitsByNumber = useMemo(() => {
    const map = {};
    unitKits.forEach((k) => {
      const n = Number(k?.unit_number);
      if (n >= 1) map[n] = k;
    });
    return map;
  }, [unitKits]);

  const primaryBookKits = useMemo(
    () => (primaryBook?.id ? unitKitsByBookId[primaryBook.id] || [] : []),
    [primaryBook?.id, unitKitsByBookId]
  );

  const totalUnits = Math.max(
    1,
    unitKits.length ||
      Number(roadmapBook?.totalUnits) ||
      Number(roadmapBook?.total_units) ||
      (roadmapBook?.id === primaryBook?.id ? Number(unitProgress?.total_units) || 0 : 0) ||
      1
  );
  const journalUnitNum = parseUnitNumberFromCode(activeGroup?.unitCode);
  const isViewingPrimaryBook = !roadmapBook || roadmapBook.id === primaryBook?.id;
  const bookStartingUnit = Math.max(
    1,
    Number(roadmapBook?.starting_unit || roadmapBook?.startingUnit || roadmapBook?.analysis_json?.startingUnit || 1)
  );
  const currentUnit = Math.min(
    totalUnits,
    Math.max(
      1,
      isViewingPrimaryBook
        ? Number(unitProgress?.current_unit) || journalUnitNum || bookStartingUnit || 1
        : bookStartingUnit
    )
  );

  const mergedUnits = useMemo(() => {
    const raw = Array.isArray(unitProgress?.merged_units) ? unitProgress.merged_units : [];
    const valid = raw
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n) && (n === currentUnit || n === currentUnit + 1));
    return Array.from(new Set(valid)).sort((a, b) => a - b);
  }, [unitProgress?.merged_units, currentUnit]);

  const isNextUnitMerged =
    mergedUnits.includes(currentUnit) && mergedUnits.includes(currentUnit + 1);

  const displayedUnitNum = previewUnit && previewUnit >= 1 && previewUnit <= totalUnits
    ? previewUnit
    : currentUnit;
  const isPreviewingOtherUnit = displayedUnitNum !== currentUnit;

  // Sequential schedule-bound completed count: all units strictly before currentUnit
  const completedCount = Math.max(0, currentUnit - 1);
  const completionPct = Math.round((completedCount / totalUnits) * 100);

  const extraUnits = useMemo(
    () =>
      (Array.isArray(unitProgress?.extra_units) ? unitProgress.extra_units : []).filter(
        (item) => item && item.id !== '__merged_units_meta__'
      ),
    [unitProgress?.extra_units]
  );

  const activeUnitKit = kitsByNumber[displayedUnitNum] || null;
  const canonicalUnitCode = formatUnifiedUnitDisplay(
    { current_unit: currentUnit, merged_units: mergedUnits },
    `Unit ${currentUnit}`
  );
  const canonicalUnitDisplay = { unitCode: canonicalUnitCode };

  const rawUnitTitle = String(
    kitsByNumber[currentUnit]?.unit_title ||
      primaryBook?.unitTitles?.[currentUnit - 1] ||
      ''
  ).trim();

  const unitHeadingDisplay =
    !rawUnitTitle ||
    rawUnitTitle.toLowerCase() === `unit ${currentUnit}` ||
    rawUnitTitle.toLowerCase() === `mavzu ${currentUnit}`
      ? canonicalUnitDisplay.unitCode
      : rawUnitTitle.toLowerCase().startsWith(`unit ${currentUnit}`)
        ? isNextUnitMerged
          ? `${canonicalUnitDisplay.unitCode} — ${rawUnitTitle.replace(/^unit\s*\d+\s*[:—–-]?\s*/i, '')}`
          : rawUnitTitle
        : `${canonicalUnitDisplay.unitCode} — ${rawUnitTitle}`;

  // Monotonic sequence-guarded persistence (prevents out-of-order responses from bouncing unit state)
  const persistProgress = useCallback(
    async (nextState, successMsg = '') => {
      if (!activeGroup?.id) return;
      const seq = requestGuardRef.current.nextSeq();
      const nextCurrentUnit = Math.max(
        1,
        Math.min(
          Number(nextState.total_units ?? totalUnits) || 1,
          Number(nextState.current_unit ?? currentUnit) || 1
        )
      );
      const sequentialCompleted = Array.from(
        { length: Math.max(0, nextCurrentUnit - 1) },
        (_, idx) => idx + 1
      );
      const nextMerged = Array.isArray(nextState.merged_units)
        ? nextState.merged_units
        : nextState.current_unit && nextState.current_unit !== currentUnit
          ? []
          : mergedUnits;

      const mergedOptimistic = {
        ...(unitProgress || {}),
        group_id: activeGroup.id,
        book_id: nextState.book_id ?? primaryBook?.id ?? '',
        book_title: nextState.book_title ?? primaryBook?.title ?? '',
        current_unit: nextCurrentUnit,
        total_units: nextState.total_units ?? totalUnits,
        completed_units: sequentialCompleted,
        merged_units: nextMerged,
        extra_units: nextState.extra_units ?? extraUnits,
      };

      setUnitProgress(mergedOptimistic);
      if (typeof syncGroupUnitProgressToContext === 'function') {
        syncGroupUnitProgressToContext(activeGroup.id, mergedOptimistic);
      }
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
          mergedUnits: mergedOptimistic.merged_units,
          extraUnits: mergedOptimistic.extra_units,
        });
        // Ignore stale network responses if a newer action occurred
        if (!requestGuardRef.current.isLatest(seq)) return;
        if (saved) {
          setUnitProgress(saved);
          if (typeof syncGroupUnitProgressToContext === 'function') {
            syncGroupUnitProgressToContext(activeGroup.id, saved);
          }
          const curCache = groupLessonsCache.get(activeGroup.id);
          if (curCache) {
            writeCachedGroupLessons(activeGroup.id, { ...curCache, progress: saved });
          }
        }
      } catch (err) {
        if (!requestGuardRef.current.isLatest(seq)) return;
        showToast(err?.message || "Unit holatini saqlab bo'lmadi", 'error');
      } finally {
        if (requestGuardRef.current.isLatest(seq)) {
          setSaving(false);
        }
      }
    },
    [
      activeGroup?.id,
      currentUnit,
      extraUnits,
      mergedUnits,
      primaryBook?.id,
      primaryBook?.title,
      showToast,
      syncGroupUnitProgressToContext,
      totalUnits,
      unitProgress,
    ]
  );

  // Clicking a unit card ONLY previews it locally at 0ms (never mutates DB or causes bounce-back!)
  const handlePreviewUnitCard = (unitNum) => {
    setPreviewUnit(unitNum === currentUnit ? null : unitNum);
  };

  // Strictly sequential next-unit merge toggle (e.g. Unit 1 + Unit 2 -> Unit 1–2)
  const handleToggleMergeNextSequentialUnit = async () => {
    if (currentUnit >= totalUnits) return;
    const action = isNextUnitMerged ? 'unmerge_next' : 'merge_next';
    const nextState = computeSequentialMergeState({
      currentUnit,
      totalUnits,
      mergedUnits,
      action,
    });
    setPreviewUnit(null);
    await persistProgress(
      {
        current_unit: nextState.currentUnit,
        merged_units: nextState.mergedUnits,
      },
      action === 'merge_next'
        ? `Bugungi dars uchun Unit ${currentUnit}–${currentUnit + 1} birlashtirildi`
        : `Unit ${currentUnit + 1} birlashmasi ajratildi`
    );
  };

  // Strictly sequential next lesson unit advance (e.g. Unit 1 -> Unit 2, or Unit 1–2 -> Unit 3)
  const nextSequentialUnitTarget = Math.min(
    totalUnits,
    (isNextUnitMerged ? currentUnit + 1 : currentUnit) + 1
  );
  const canAdvanceNextUnit = currentUnit < totalUnits && nextSequentialUnitTarget > currentUnit;

  const handleAdvanceSequentialUnit = async () => {
    if (!canAdvanceNextUnit) return;
    setPreviewUnit(null);
    await persistProgress(
      {
        current_unit: nextSequentialUnitTarget,
        merged_units: [],
      },
      `Keyingi darsga o'tildi: Unit ${nextSequentialUnitTarget}`
    );
  };

  // Direct 1-Hop Presigned PUT upload execution for a single queued book item
  const executeDirectBookUpload = useCallback(
    async (queueItem) => {
      const itemId = queueItem.id;
      const targetGroupId = queueItem.groupId;
      const controller = new AbortController();
      uploadControllersRef.current.set(itemId, controller);

      const updateItem = (patch) => {
        setUploadQueue((prev) =>
          prev.map((it) => (it.id === itemId ? { ...it, ...patch } : it))
        );
      };

      let orphanStorageKey = '';
      try {
        let uploadBlob = queueItem.file;
        let uploadMime = queueItem.file.type || 'application/octet-stream';
        let uploadFileName = queueItem.file.name;

        // 1) Client-side Canvas -> WebP compression for images (0.78 quality)
        if (uploadMime.startsWith('image/')) {
          updateItem({
            status: 'compressing',
            progress: 4,
            statusText: 'Tayyorlanmoqda...',
          });
          const compressedRes = await compressImageToWebP(queueItem.file, 0.78);
          const compressed = compressedRes?.file || compressedRes;
          if (compressed instanceof File) {
            uploadBlob = compressed;
            uploadMime = compressed.type || 'image/webp';
            uploadFileName = compressed.name;
          }
        }

        if (controller.signal.aborted) return;

        // 1B) Instant SHA-256 content-hash deduplication: if this exact file already exists,
        // attach & clone its already-extracted Units immediately with 0 bytes re-uploaded!
        updateItem({
          status: 'uploading',
          progress: 6,
          fileSize: uploadBlob.size,
          statusText: 'Tayyorlanmoqda...',
        });
        const fileSha256 = await computeFileSha256Hex(uploadBlob);
        if (controller.signal.aborted) return;

        if (fileSha256) {
          const dedup = await checkDuplicateLibraryBook(
            {
              sha256: fileSha256,
              fileSize: uploadBlob.size,
              fileName: uploadFileName,
              groupId: targetGroupId,
              title: queueItem.title,
              bookType: queueItem.bookType,
              startingUnit: Math.max(1, Number(queueItem.startingUnit) || 1),
              level: queueItem.groupLevel || 'Pre-Intermediate',
              attachIfFound: true,
            },
            { signal: controller.signal }
          );
          if (controller.signal.aborted) return;
          if (dedup?.deduplicated && dedup?.book) {
            const dedupId = dedup.book.id || '';
            updateItem({
              status: 'done',
              progress: 100,
              bookId: dedupId,
              statusText: 'Tayyor',
            });
            if (dedupId) bookUnitKitsCache.delete(dedupId);
            groupLessonsCache.delete(targetGroupId);
            await loadData({ force: true, silent: true });
            setTimeout(() => {
              setUploadQueue((prev) => prev.filter((it) => it.id !== itemId || it.status !== 'done'));
            }, 3000);
            return;
          }
        }

        // 2) Request presigned upload URL
        const presign = await requestPresignedUpload({
          fileName: uploadFileName,
          contentType: uploadMime,
          fileSize: uploadBlob.size,
          prefix: 'course-books',
          groupId: targetGroupId,
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;
        orphanStorageKey = presign.storageKey;
        updateItem({ storageKey: orphanStorageKey });

        // 3) Upload directly via XHR PUT
        await uploadFileDirectToR2({
          uploadUrl: presign.uploadUrl,
          file: uploadBlob,
          contentType: presign.contentType || uploadMime,
          signal: controller.signal,
          onProgress: ({ percent }) => {
            const scaled = Math.max(8, Math.min(94, Math.round(percent * 0.94)));
            updateItem({
              status: 'uploading',
              progress: scaled,
              statusText: `Yuklanmoqda... ${scaled}%`,
            });
          },
        });

        if (controller.signal.aborted) {
          if (orphanStorageKey) deleteMediaObject(orphanStorageKey).catch(() => {});
          return;
        }

        // 4) Save metadata & start background real TOC/Unit extraction
        updateItem({
          status: 'confirming',
          progress: 96,
          statusText: 'Saqlanmoqda...',
        });

        const sizeLabel =
          uploadBlob.size >= 1024 * 1024
            ? `${(uploadBlob.size / (1024 * 1024)).toFixed(1)} MB`
            : `${Math.max(1, Math.round(uploadBlob.size / 1024))} KB`;

        const confirmed = await confirmLibraryBookUpload(
          {
            storageKey: orphanStorageKey,
            fileSha256: fileSha256 || undefined,
            title: queueItem.title,
            bookType: queueItem.bookType,
            startingUnit: Math.max(1, Number(queueItem.startingUnit) || 1),
            groupId: targetGroupId,
            level: queueItem.groupLevel || 'Pre-Intermediate',
            subject: 'Ingliz tili',
            fileName: uploadFileName,
            mimeType: uploadMime,
            fileSize: sizeLabel,
            isPrimary: queueItem.bookType === 'main_textbook',
          },
          { signal: controller.signal }
        );

        if (controller.signal.aborted) return;
        orphanStorageKey = ''; // Persisted in DB cleanly

        const createdBook = confirmed?.book || confirmed?.data || confirmed;
        const createdBookId = createdBook?.id || '';

        updateItem({
          status: 'done',
          progress: 100,
          bookId: createdBookId,
          statusText: 'Tayyor',
        });

        if (createdBookId) {
          bookUnitKitsCache.delete(createdBookId);
        }
        groupLessonsCache.delete(targetGroupId);
        await loadData({ force: true, silent: true });

        // Immediately pre-cache the uploaded book PDF onto device storage for 0ms classroom opening
        if (createdBook) {
          preloadBookToDeviceInBackground(createdBook);
        }

        // Auto-remove completed queue item after 3 seconds
        setTimeout(() => {
          setUploadQueue((prev) => prev.filter((it) => it.id !== itemId || it.status !== 'done'));
        }, 3000);
      } catch (err) {
        if (err?.name === 'AbortError' || controller.signal.aborted) {
          if (orphanStorageKey) {
            deleteMediaObject(orphanStorageKey).catch(() => {});
          }
          return;
        }
        if (orphanStorageKey) {
          deleteMediaObject(orphanStorageKey).catch(() => {});
        }
        updateItem({
          status: 'error',
          statusText:
            err?.message || 'Internet aloqasini tekshiring · Qayta urinib ko‘ring',
        });
      } finally {
        uploadControllersRef.current.delete(itemId);
      }
    },
    [loadData]
  );

  const handleCancelUploadItem = useCallback((itemId) => {
    const ctrl = uploadControllersRef.current.get(itemId);
    if (ctrl) {
      try {
        ctrl.abort();
      } catch {
        // ignore
      }
      uploadControllersRef.current.delete(itemId);
    }
    setUploadQueue((prev) => {
      const target = prev.find((it) => it.id === itemId);
      if (target?.storageKey && target.status !== 'done') {
        deleteMediaObject(target.storageKey).catch(() => {});
      }
      if (target?.bookId && target.status !== 'done') {
        deleteLibraryBook(target.bookId).catch(() => {});
      }
      return prev.filter((it) => it.id !== itemId);
    });
  }, []);

  const handleCancelAllUploads = useCallback(() => {
    uploadControllersRef.current.forEach((ctrl) => {
      try {
        ctrl.abort();
      } catch {
        // ignore
      }
    });
    uploadControllersRef.current.clear();
    setUploadQueue((prev) => {
      prev.forEach((target) => {
        if (target?.storageKey && target.status !== 'done') {
          deleteMediaObject(target.storageKey).catch(() => {});
        }
      });
      return prev.filter((it) => it.status === 'done');
    });
    showToast('Barcha faol yuklashlar bekor qilindi', 'info');
  }, [showToast]);

  const handleRetryUploadItem = useCallback(
    (itemId) => {
      const target = uploadQueue.find((it) => it.id === itemId);
      if (!target) return;
      setUploadQueue((prev) =>
        prev.map((it) =>
          it.id === itemId
            ? { ...it, status: 'uploading', progress: 5, statusText: 'Qayta yuklanmoqda...' }
            : it
        )
      );
      executeDirectBookUpload(target);
    },
    [uploadQueue, executeDirectBookUpload]
  );

  // Unified handler when clicking "Saqlash" in GroupScheduleAndBooksModal
  const handleSaveScheduleAndQueueBooks = async ({ schedulePayload, booksToUpload = [] }) => {
    if (!activeGroup?.id) return;

    // 1) Save group schedule + currentUnit if provided
    if (schedulePayload) {
      const nextUnitNum = Math.max(1, Number(schedulePayload.currentUnit) || currentUnit);
      setPreviewUnit(null);
      if (typeof saveGroupCurriculum === 'function') {
        await saveGroupCurriculum(activeGroup.id, {
          level: schedulePayload.level,
          sched: schedulePayload.sched,
          startTime: schedulePayload.startTime,
          endTime: schedulePayload.endTime,
          room: schedulePayload.room,
          currentUnit: nextUnitNum,
          unitCode: `Unit ${nextUnitNum}`,
        });
      }
      await persistProgress({
        current_unit: nextUnitNum,
        merged_units: nextUnitNum !== currentUnit ? [] : mergedUnits,
      });
    }

    // 2) Enqueue all selected books into the non-blocking Telegram-style direct R2 upload queue
    if (Array.isArray(booksToUpload) && booksToUpload.length > 0) {
      const newItems = booksToUpload.map((b, idx) => ({
        id: `up_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        groupId: activeGroup.id,
        groupLevel: schedulePayload?.level || activeGroup.level || 'Pre-Intermediate',
        file: b.file,
        fileName: b.file.name,
        fileSize: b.file.size,
        title: b.title || b.file.name.replace(/\.[a-zA-Z0-9]+$/, ''),
        bookType: b.bookType || 'main_textbook',
        startingUnit: Math.max(1, Number(b.startingUnit) || 1),
        status: 'queued',
        progress: 2,
        statusText: 'Navbatda...',
        storageKey: '',
        bookId: '',
      }));

      setUploadQueue((prev) => [...newItems, ...prev]);
      // Start all uploads concurrently in background without blocking the modal or screen
      newItems.forEach((item) => {
        executeDirectBookUpload(item);
      });
    }
  };

  const preloadBookToDeviceInBackground = useCallback((bookObj, catalogObj = null) => {
    try {
      const slug = String(
        catalogObj?.slug || bookObj?.catalogSlug || bookObj?.catalog_slug || ''
      ).trim();
      const r2Key = String(
        catalogObj?.r2Key || bookObj?.r2_key || bookObj?.storagePath || bookObj?.file_path || ''
      ).trim();
      const storagePath = String(
        bookObj?.storagePath || bookObj?.file_path || r2Key || ''
      ).trim();
      const bookId = String(bookObj?.id || '').trim();
      const rawUrl = String(bookObj?.fileUrl || bookObj?.file_url || '').trim();
      const title = String(catalogObj?.title || bookObj?.title || 'Darslik').trim();

      const key = resolveCanonicalBookCacheKey({
        slug,
        r2Key,
        storagePath,
        bookId,
        rawUrl,
      });
      if (!key) return;

      let dlUrl = '';
      if (slug) {
        dlUrl = resolveApiUrl(`/api/catalog/books/${encodeURIComponent(slug)}/pdf-stream`);
      } else if (bookId || storagePath) {
        const qs = storagePath ? `?path=${encodeURIComponent(storagePath)}` : '';
        dlUrl = resolveApiUrl(`/api/books/${encodeURIComponent(bookId || 'file')}/pdf-stream${qs}`);
      } else if (rawUrl && !rawUrl.startsWith('data:')) {
        dlUrl = rawUrl;
      }
      if (!dlUrl) return;

      const aliases = collectBookCacheAliases({
        slug,
        r2Key,
        storagePath,
        bookId,
        rawUrl,
      });
      const authToken =
        typeof window !== 'undefined' ? window.localStorage.getItem('bis_access_token') : null;

      void downloadAndSaveBookToDevice({
        key,
        aliases,
        title,
        url: dlUrl,
        authToken,
      }).catch(() => {});
    } catch {
      // non-fatal background pre-cache
    }
  }, []);

  // Attach an already-uploaded teacher book to the active group with 1 click (zero re-upload)
  const handleAttachExistingBook = async (sourceBookId, { bookType = 'main_textbook', startingUnit = 1 } = {}) => {
    if (!sourceBookId || !activeGroup?.id) return;
    try {
      const attachRes = await attachExistingBookToGroup(sourceBookId, {
        groupId: activeGroup.id,
        bookType,
        startingUnit,
      });
      groupLessonsCache.delete(activeGroup.id);
      persistGroupLessonsCache();
      await loadData({ force: true, silent: true });
      const attachedBook =
        attachRes?.book ||
        attachRes?.data ||
        groupBooksApi.find((b) => String(b.id) === String(sourceBookId)) ||
        { id: sourceBookId };
      preloadBookToDeviceInBackground(attachedBook);
      showToast('Kitob ushbu guruhga biriktirildi va qurilmaga yuklanmoqda', 'success');
    } catch (err) {
      showToast(err?.message || "Kitobni biriktirib bo'lmadi", 'error');
    }
  };

  // Manual save of Unit count & exact page_start..page_end ranges for a book
  const handleSaveBookUnitKits = async (bookId, normalizedKits) => {
    if (!bookId || !Array.isArray(normalizedKits)) return;
    try {
      const res = await saveBookUnitKits(bookId, normalizedKits);
      const savedKits = Array.isArray(res?.kits) ? res.kits : normalizedKits;
      writeCachedBookUnitKits(bookId, savedKits);
      setUnitKitsByBookId((prev) => ({ ...prev, [bookId]: savedKits }));
      if (bookId === primaryBook?.id && savedKits.length !== totalUnits) {
        await persistProgress({
          total_units: savedKits.length,
          current_unit: Math.min(currentUnit, savedKits.length),
        });
      }
      if (activeGroup?.id) {
        groupLessonsCache.delete(activeGroup.id);
        persistGroupLessonsCache();
      }
      await loadData({ force: true, silent: true });
      showToast(
        `Kitobning ${savedKits.length} ta Unit va betlar oralig'i saqlandi`,
        'success'
      );
    } catch (err) {
      showToast(err?.message || "Unit va betlar oralig'ini saqlab bo'lmadi", 'error');
    }
  };

  const handleAttachCatalogBook = async (catalogBook, { startingUnit = 1 } = {}) => {
    if (!activeGroup?.id || !catalogBook?.slug) return;
    const safeStart = Math.max(1, Math.floor(Number(startingUnit) || 1));
    const res = await attachCatalogBookToGroup(catalogBook.slug, {
      groupId: activeGroup.id,
      startingUnit: safeStart,
    });
    const totalCount =
      (Array.isArray(res?.kits) && res.kits.length) ||
      Number(catalogBook.totalUnits) ||
      (Array.isArray(catalogBook.units) ? catalogBook.units.length : 1);
    const resolvedProgress = res?.progress || {
      group_id: activeGroup.id,
      book_id: res?.book?.id || '',
      book_title: catalogBook.title,
      current_unit: safeStart,
      completed_units: Array.from({ length: Math.max(0, safeStart - 1) }, (_, idx) => idx + 1),
      merged_units: [],
      total_units: totalCount,
      extra_units: extraUnits,
    };

    if (res?.book?.id && Array.isArray(res?.kits)) {
      writeCachedBookUnitKits(res.book.id, res.kits);
      setUnitKitsByBookId((prev) => ({ ...prev, [res.book.id]: res.kits }));
    }

    setUnitProgress(resolvedProgress);
    if (typeof syncGroupUnitProgressToContext === 'function') {
      syncGroupUnitProgressToContext(activeGroup.id, resolvedProgress);
    }

    groupLessonsCache.delete(activeGroup.id);
    persistGroupLessonsCache();
    await loadData({ force: true, silent: true });
    if (res?.book?.id) {
      setSelectedRoadmapBookId(res.book.id);
      setPreviewUnit(null);
    }
    // Immediately download & cache the attached book PDF onto the device in background
    preloadBookToDeviceInBackground(res?.book || null, catalogBook);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('bis:curriculum-synced', { detail: { groupId: activeGroup.id } })
      );
    }
    const startDateNote = res?.firstLessonDisplayDate
      ? ` — ${res.firstLessonDisplayDate} darsidan boshlanadi`
      : ' dan boshlab saqlandi';
    showToast(
      `"${catalogBook.title}" · Unit ${safeStart}${startDateNote}`,
      'success'
    );
  };

  const resolveCatalogForBook = useCallback((book) => {
    if (!book) return null;
    const slug = String(
      book.catalogSlug || book.catalog_slug || book.analysis?.catalogSlug || book.analysis_json?.catalogSlug || ''
    ).trim();
    if (slug) {
      const bySlug = getCatalogBookBySlug(slug);
      if (bySlug) return bySlug;
    }
    const r2Key = String(book.storagePath || book.r2_key || book.file_path || '').trim();
    return getCatalogBookByR2Key(r2Key);
  }, []);

  const openCatalogBookAtPage = useCallback(
    (book, opts = {}) => {
      if (!book) return;
      const catalogDef = resolveCatalogForBook(book);
      const variant = opts.variant === 'wb' ? 'wb' : opts.variant === 'sb' ? 'sb' : null;
      const pairedDef = catalogDef ? getPairedCatalogBook(catalogDef.slug) : null;

      let targetBook = book;
      let targetCatalogDef = catalogDef;

      if (variant === 'wb' && catalogDef?.bookRole !== 'workbook' && pairedDef) {
        targetCatalogDef = pairedDef;
        targetBook = {
          ...book,
          id: pairedDef.slug,
          title: pairedDef.title,
          storagePath: pairedDef.r2Key,
          r2_key: pairedDef.r2Key,
          file_path: pairedDef.r2Key,
          catalogSlug: pairedDef.slug,
          catalog_slug: pairedDef.slug,
          pairedCatalogSlug: catalogDef.slug,
          totalPages: pairedDef.totalPrintedPages,
        };
      } else if (variant === 'sb' && catalogDef?.bookRole === 'workbook' && pairedDef) {
        targetCatalogDef = pairedDef;
        targetBook = {
          ...book,
          id: pairedDef.slug,
          title: pairedDef.title,
          storagePath: pairedDef.r2Key,
          r2_key: pairedDef.r2Key,
          file_path: pairedDef.r2Key,
          catalogSlug: pairedDef.slug,
          catalog_slug: pairedDef.slug,
          pairedCatalogSlug: catalogDef.slug,
          totalPages: pairedDef.totalPrintedPages,
        };
      }

      const activeSlug = targetCatalogDef?.slug || targetBook.catalogSlug || '';
      const resolvedOffset = activeSlug
        ? Number(catalogOffsetsMap[activeSlug] ?? targetBook.pageOffset ?? targetCatalogDef?.defaultPageOffset ?? 0)
        : Number(targetBook.pageOffset ?? 0);
      const printedPage = Math.max(1, Number(opts.printedPage) || 1);
      const pdfPage = computePdfPage(printedPage, resolvedOffset);
      const r2Ready = activeSlug ? catalogR2ReadyMap[activeSlug] : undefined;

      openClassroomReader(
        {
          ...targetBook,
          catalogSlug: activeSlug || undefined,
          pageOffset: resolvedOffset,
          pdfReady: r2Ready,
        },
        {
          groupBooks,
          initialPage: pdfPage,
          printedPage,
          pageOffset: resolvedOffset,
          catalogSlug: activeSlug || undefined,
          unitNumber: opts.unitNumber ?? null,
          unitTitle: opts.unitTitle || targetBook.title,
          unitContext: opts.unitContext || {
            catalogSlug: activeSlug || '',
            bookTitle: targetBook.title,
            bookRole: targetCatalogDef?.bookRole || 'student_book',
            unitNumber: opts.unitNumber ?? null,
            unitTitle: opts.unitTitle || '',
            printedPageStart: opts.printedPageStart ?? printedPage,
            printedPageEnd: opts.printedPageEnd ?? printedPage,
            wbPageStart: opts.wbPageStart ?? null,
            wbPageEnd: opts.wbPageEnd ?? null,
            sbPageStart: opts.sbPageStart ?? null,
            sbPageEnd: opts.sbPageEnd ?? null,
            homeworkText: opts.homeworkText || '',
            subUnits: Array.isArray(opts.subUnits) ? opts.subUnits : [],
            pageOffset: resolvedOffset,
          },
          onOpenCatalogR2Manager: isAdmin ? () => setR2ManagerOpen(true) : undefined,
        }
      );
    },
    [resolveCatalogForBook, catalogOffsetsMap, catalogR2ReadyMap, groupBooks, openClassroomReader, isAdmin]
  );

  const roadmapCatalogDef = useMemo(
    () => resolveCatalogForBook(roadmapBook),
    [resolveCatalogForBook, roadmapBook]
  );
  const roadmapPairedDef = useMemo(
    () => (roadmapCatalogDef ? getPairedCatalogBook(roadmapCatalogDef.slug) : null),
    [roadmapCatalogDef]
  );
  const roadmapCatalogRevisions = useMemo(
    () => (Array.isArray(roadmapCatalogDef?.revisions) ? roadmapCatalogDef.revisions : []),
    [roadmapCatalogDef]
  );
  const activeUnitCatalogDef = useMemo(() => {
    if (!roadmapCatalogDef) return null;
    return roadmapCatalogDef.units.find((u) => u.unitNumber === displayedUnitNum) || null;
  }, [roadmapCatalogDef, displayedUnitNum]);
  const activeUnitRevisionsAfter = useMemo(() => {
    return roadmapCatalogRevisions.filter((r) => r.afterUnitNumber === displayedUnitNum);
  }, [roadmapCatalogRevisions, displayedUnitNum]);

  const groupScheduleSource = useMemo(() => {
    if (Array.isArray(activeGroup?.daysList) && activeGroup.daysList.length > 0) {
      return activeGroup.daysList;
    }
    return activeGroup?.sched || activeGroup?.daysUz || 'odd';
  }, [activeGroup?.daysList, activeGroup?.sched, activeGroup?.daysUz]);

  const weeklySchedule = useMemo(
    () =>
      buildUnitWeeklySchedule({
        totalUnits,
        currentUnit,
        mergedUnits,
        scheduleDays: groupScheduleSource,
        revisions: roadmapCatalogRevisions,
        groupStartDateIso: activeGroup?.startDate || activeGroup?.start_date || null,
        bookStartDateIso: primaryBook?.startDateIso || null,
        lessonTime: activeGroup?.time || activeGroup?.startTime || null,
        lessonDurationMin: activeGroup?.durationMin || null,
        isLive: Boolean(activeGroup?.isLive),
      }),
    [
      totalUnits,
      currentUnit,
      mergedUnits,
      groupScheduleSource,
      roadmapCatalogRevisions,
      activeGroup?.startDate,
      activeGroup?.start_date,
      activeGroup?.time,
      activeGroup?.startTime,
      activeGroup?.durationMin,
      activeGroup?.isLive,
      primaryBook?.startDateIso,
    ]
  );

  const handleDeleteGroupBook = async (book, ev) => {
    if (ev) ev.stopPropagation();
    if (!book?.id || !activeGroup?.id) return;
    try {
      await deleteLibraryBook(book.id);
      bookUnitKitsCache.delete(book.id);
      groupLessonsCache.delete(activeGroup.id);
      await loadData({ force: true, silent: true });
      showToast(`"${book.title}" kitobi o'chirildi`, 'info');
    } catch (err) {
      showToast(err?.message || "Kitobni o'chirib bo'lmadi", 'error');
    }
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

  return (
    <section
      className="screen-view active pb-20"
      id="screen-my-lessons"
      data-testid="my-lessons-screen"
    >
      {/* 1. Single Fast Group Switcher Bar (Supports 10-12+ groups, shown ONCE without topbar/hero duplication) */}
      {Array.isArray(groups) && groups.length > 0 && (
        <div className="card-box p-4 mb-4 space-y-3" data-testid="my-lessons-group-switcher">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Users size={16} className="text-indigo-600 dark:text-indigo-400" />
              <span className="text-[14px] font-bold text-slate-900 dark:text-white">
                Guruhlarim ({groups.length} ta)
              </span>
              {activeGroup && (
                <span className="text-[12px] font-semibold text-slate-500 dark:text-slate-400">
                  · {activeGroup.daysUz} · {activeGroup.time} · {activeGroup.room || '1-xona'}
                </span>
              )}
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
              const pillLabel = isSelected ? canonicalUnitDisplay.unitCode : g.unitCode || 'Unit 1';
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
                    <span className="shrink-0 rounded-full bg-indigo-600/10 dark:bg-indigo-400/20 px-2 py-0.5 text-[10.5px] font-bold text-indigo-700 dark:text-indigo-200">
                      {pillLabel}
                    </span>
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

      {/* 3. Clean "Bugungi dars" Hero Card */}
      <div className="card-box p-5 sm:p-6 mb-5" data-testid="today-lesson-hero-card">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start gap-4 min-w-0">
            <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-500/30">
              <BookMarked size={24} strokeWidth={2.1} />
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="flex items-center flex-wrap gap-2 text-[12px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                <span>
                  {groupBooks.length === 0 || weeklySchedule.isTodayActiveLesson
                    ? 'Bugungi dars'
                    : weeklySchedule.startsFromFutureGroupDate
                      ? 'Boshlanish darsi'
                      : 'Keyingi dars'}
                </span>
                {weeklySchedule.activeLessonDisplayDate && groupBooks.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums normal-case tracking-normal">
                      {weeklySchedule.activeLessonDisplayDate}
                    </span>
                  </>
                )}
                {kitsByNumber[currentUnit]?.page_range && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {kitsByNumber[currentUnit].page_range}-betlar
                    </span>
                  </>
                )}
                {groupBooks.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums text-slate-500 dark:text-slate-400">
                      {completedCount} / {totalUnits} Unit yakunlangan ({completionPct}%)
                    </span>
                  </>
                )}
              </div>

              <h2
                data-testid="my-lessons-active-unit-heading"
                className="text-[20px] sm:text-[22px] font-extrabold text-slate-900 dark:text-white tracking-tight leading-snug"
              >
                {groupBooks.length > 0
                  ? unitHeadingDisplay
                  : loading
                    ? 'Dars dasturi yuklanmoqda...'
                    : `${canonicalUnitDisplay.unitCode} — Guruh kitoblari biriktirilmagan`}
              </h2>

              {/* Sequential Unit Controls (strictly sequential +1 advance & next-unit merge) */}
              {groupBooks.length > 0 && currentUnit < totalUnits && (
                <div className="pt-0.5 flex items-center flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="btn-merge-next-sequential-unit"
                    onClick={handleToggleMergeNextSequentialUnit}
                    className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-lg text-[12px] font-bold transition cursor-pointer ${
                      isNextUnitMerged
                        ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/40'
                        : 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 hover:bg-indigo-500/20'
                    }`}
                  >
                    <GitMerge size={12} />
                    <span>
                      {isNextUnitMerged
                        ? `Unit ${currentUnit + 1} birlashmasini ajratish`
                        : `+ Unit ${currentUnit + 1} ni birlashtirish`}
                    </span>
                  </button>

                  {canAdvanceNextUnit && (
                    <button
                      type="button"
                      data-testid="btn-advance-next-sequential-unit"
                      onClick={handleAdvanceSequentialUnit}
                      className="inline-flex items-center gap-1 h-7 px-3 rounded-lg text-[12px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 hover:bg-emerald-500/20 transition cursor-pointer"
                    >
                      <span>Keyingi: Unit {nextSequentialUnitTarget}</span>
                      <ChevronRight size={13} />
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Clean Primary Actions */}
          <div className="flex items-center flex-wrap gap-2.5 shrink-0">
            {primaryBook && (
              <button
                type="button"
                id="btnOpenTodayLessonFullscreen"
                data-testid="btn-open-today-lesson"
                onClick={() => {
                  const todayKit =
                    primaryBookKits.find((k) => Number(k?.unit_number) === currentUnit) ||
                    kitsByNumber[currentUnit] ||
                    null;
                  const jumpPage = Math.max(1, Number(todayKit?.page_start) || 1);
                  openCatalogBookAtPage(primaryBook, {
                    printedPage: jumpPage,
                    printedPageStart: jumpPage,
                    printedPageEnd: Number(todayKit?.page_end) || jumpPage,
                    wbPageStart: todayKit?.wb_page_start ?? null,
                    wbPageEnd: todayKit?.wb_page_end ?? null,
                    sbPageStart: todayKit?.sb_page_start ?? null,
                    sbPageEnd: todayKit?.sb_page_end ?? null,
                    homeworkText: todayKit?.homework_text || todayKit?.frozen_homework_json?.homeworkText || '',
                    subUnits: todayKit?.sub_units || [],
                    unitNumber: currentUnit,
                    unitTitle: todayKit?.unit_title || unitHeadingDisplay,
                  });
                }}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[13.5px] font-semibold shadow-sm transition cursor-pointer"
              >
                <Maximize2 size={15} />
                <span>
                  {weeklySchedule.isTodayActiveLesson ? 'Bugungi darsni ochish' : 'Darsni ochish'}
                </span>
              </button>
            )}

            {isAdmin && (
              <button
                type="button"
                data-testid="btn-open-catalog-r2-manager"
                onClick={() => setR2ManagerOpen(true)}
                className="btn-outline inline-flex items-center gap-2 h-10 px-3.5 rounded-xl text-[13px] font-semibold transition-colors cursor-pointer"
              >
                <HardDrive size={14} />
                <span>Katalog R2</span>
              </button>
            )}
          </div>
        </div>

        {/* Attached Multi-Books Shelf (Asosiy darslik, So'z yodlash, O'qish, Qo'shimcha mashqlar) */}
        <div className="mt-5 pt-4 border-t border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {groupBooks.length > 0 ? (
            <div className="flex items-center flex-wrap gap-2" data-testid="group-attached-books-list">
              {groupBooks.map((book) => {
                const meta = getBookTypeMeta(book.bookType || book.book_type);
                const isSelectedRoadmap = book.id === roadmapBook?.id;
                const bKits = unitKitsByBookId[book.id] || [];
                const bStartUnit = Math.max(
                  1,
                  Number(book.starting_unit || book.startingUnit || book.analysis_json?.startingUnit || 1)
                );
                const bTargetKit =
                  bKits.find(
                    (k) => Number(k?.unit_number) === (book.id === primaryBook?.id ? currentUnit : bStartUnit)
                  ) || bKits[0];
                const bJumpPage = Math.max(1, Number(bTargetKit?.page_start) || 1);
                return (
                  <div
                    key={book.id}
                    data-testid={`group-book-chip-${book.id}`}
                    onClick={() => {
                      setSelectedRoadmapBookId(book.id);
                      setPreviewUnit(null);
                    }}
                    onDoubleClick={() =>
                      openCatalogBookAtPage(book, {
                        printedPage: bJumpPage,
                        printedPageStart: bJumpPage,
                        printedPageEnd: Number(bTargetKit?.page_end) || bJumpPage,
                        homeworkText: bTargetKit?.homework_text || '',
                        subUnits: bTargetKit?.sub_units || [],
                        unitNumber: Number(bTargetKit?.unit_number) || bStartUnit,
                        unitTitle: bTargetKit?.unit_title || book.title,
                      })
                    }
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedRoadmapBookId(book.id);
                        setPreviewUnit(null);
                      }
                    }}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-[12.5px] font-bold transition cursor-pointer ${
                      isSelectedRoadmap
                        ? 'border-indigo-500/60 dark:border-indigo-400/60 bg-indigo-50 dark:bg-indigo-950/80 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-800 dark:text-slate-200 hover:border-indigo-400'
                    }`}
                  >
                    <BookOpen size={13} style={{ color: meta.color }} />
                    <span className="truncate max-w-[200px]">{book.title}</span>
                    <DeviceBookStatusBadge
                      slug={book.catalogSlug || book.catalog_slug || ''}
                      r2Key={book.r2Key || ''}
                      storagePath={book.filePath || book.file_path || book.storagePath || ''}
                      bookId={book.id || ''}
                      rawUrl={book.fileUrl || ''}
                      title={book.title || 'Darslik'}
                      compact
                    />
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        openCatalogBookAtPage(book, {
                          printedPage: bJumpPage,
                          printedPageStart: bJumpPage,
                          printedPageEnd: Number(bTargetKit?.page_end) || bJumpPage,
                          homeworkText: bTargetKit?.homework_text || '',
                          subUnits: bTargetKit?.sub_units || [],
                          unitNumber: Number(bTargetKit?.unit_number) || bStartUnit,
                          unitTitle: bTargetKit?.unit_title || book.title,
                        });
                      }}
                      title="Kitobni ochish"
                      aria-label={`${book.title} kitobini ochish`}
                      className="inline-flex items-center justify-center p-1 rounded-md text-indigo-600 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-500/20 transition cursor-pointer"
                    >
                      <Maximize2 size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={(ev) => handleDeleteGroupBook(book, ev)}
                      title="Kitobni o'chirish"
                      aria-label={`${book.title} kitobini o'chirish`}
                      className="inline-flex items-center justify-center p-1 rounded-md text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/20 transition cursor-pointer"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })}

              <button
                type="button"
                data-testid="btn-quick-add-group-book"
                onClick={() => setCatalogPickerOpen(true)}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl border border-dashed border-indigo-400/60 bg-transparent dark:bg-slate-900/60 text-indigo-600 dark:text-indigo-300 text-[12px] font-bold hover:bg-indigo-50 dark:hover:bg-indigo-500/20 transition cursor-pointer"
              >
                <Plus size={13} />
                <span>Kitob qo&apos;shish</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between w-full gap-3 flex-wrap">
              <span className="text-[13px] text-slate-500 dark:text-slate-400">
                Ushbu guruhga tayyor darsliklar katalogidan kitob biriktirilmagan.
              </span>
              <button
                type="button"
                data-testid="btn-add-book-inline"
                onClick={() => setCatalogPickerOpen(true)}
                className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-xl bg-indigo-600/10 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-[12.5px] font-bold hover:bg-indigo-600/20 dark:hover:bg-indigo-500/30 transition cursor-pointer"
              >
                <Plus size={13} />
                <span>Kitob qo&apos;shish</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 4. Sequential Schedule-Bound Unit Roadmap Grid */}
      {loading ? (
        <div className="card-box p-10 flex items-center justify-center gap-2 text-[14px] text-slate-500">
          <Loader2 size={18} className="animate-spin text-indigo-600" />
          <span>Guruh dars dasturi yuklanmoqda...</span>
        </div>
      ) : groupBooks.length === 0 ? (
        <div className="card-box p-10 text-center space-y-3" data-testid="my-lessons-empty-book">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300">
            <BookOpen size={22} />
          </div>
          <h3 className="text-[18px] font-bold text-slate-900 dark:text-white">
            {activeGroup?.name || 'Ushbu guruh'} uchun darslik hali tanlanmagan
          </h3>
          <p className="mx-auto max-w-lg text-[14px] text-slate-500 dark:text-slate-400">
            Markazlashgan 10 ta tayyor darslik katalogidan (New Round-Up, Grammarway, Laser SB+WB, Golitsinskiy)
            kerakli kitobni 1 bosishda guruhga biriktiring — barcha Unitlar, betlar va uyga vazifalar avtomatik ochiladi.
          </p>
          <div className="pt-1 flex items-center justify-center gap-2.5 flex-wrap">
            <button
              type="button"
              data-testid="btn-empty-add-catalog-book"
              onClick={() => setCatalogPickerOpen(true)}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[13.5px] font-semibold transition-colors cursor-pointer"
            >
              <Plus size={15} />
              <span>Kitob qo&apos;shish</span>
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setR2ManagerOpen(true)}
                className="btn-outline inline-flex items-center gap-2 h-10 px-4 rounded-xl text-[13px] font-semibold transition-colors cursor-pointer"
              >
                <HardDrive size={14} />
                <span>Katalog R2 holati</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="card-box p-5">
            <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
              <div className="flex items-center gap-3 flex-wrap">
                <h3 className="text-[16px] font-bold text-slate-900 dark:text-white">
                  {roadmapBook?.title || 'Darslik'} · {totalUnits} ta Unit
                </h3>
                <div
                  data-testid="unit-status-filter-bar"
                  className="inline-flex items-center rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-100/80 dark:bg-white/[0.03] p-0.5 text-[11.5px] font-semibold"
                >
                  {[
                    { id: 'all', label: `Barchasi (${totalUnits})` },
                    { id: 'upcoming', label: `O'tilmagan (${Math.max(0, totalUnits - completedCount)})` },
                    { id: 'completed', label: `O'tilgan (${completedCount})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setUnitStatusFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                        unitStatusFilter === tab.id
                          ? 'bg-white dark:bg-white/[0.12] text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {saving && (
                  <span className="inline-flex items-center gap-1 text-[12px] text-slate-400">
                    <Loader2 size={12} className="animate-spin" />
                    Saqlanmoqda
                  </span>
                )}
                {isPreviewingOtherUnit && (
                  <button
                    type="button"
                    data-testid="btn-return-to-today-unit"
                    onClick={() => setPreviewUnit(null)}
                    className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 dark:bg-amber-500/20 px-3 py-1 text-[12px] font-bold text-amber-700 dark:text-amber-300 border border-amber-500/30 cursor-pointer"
                  >
                    <span>Unit {displayedUnitNum} · Bugungiga qaytish</span>
                  </button>
                )}
                <span
                  data-testid="roadmap-current-unit-pill"
                  className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 dark:bg-indigo-500/20 px-3 py-1 text-[12.5px] font-semibold text-indigo-700 dark:text-indigo-300"
                >
                  <Layers size={13} />
                  {weeklySchedule.isTodayActiveLesson ? 'Bugun' : 'Keyingi'}: {canonicalUnitDisplay.unitCode}
                </span>
              </div>
            </div>

            {roadmapBook?.status === 'indexing' && unitKits.length === 0 ? (
              <div
                data-testid="book-indexing-placeholder"
                className="rounded-2xl border border-indigo-200/80 dark:border-indigo-500/25 bg-indigo-50/60 dark:bg-indigo-500/10 p-6 flex items-center justify-between gap-4 flex-wrap"
              >
                <div className="flex items-center gap-3">
                  <Loader2 size={18} className="animate-spin text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <div>
                    <div className="text-[14px] font-bold text-slate-900 dark:text-white">
                      Kitob mundarijasi va Unitlar aniqlanmoqda...
                    </div>
                    <div className="text-[12.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Sahifalar va bob nomlari tayyor bo&apos;lishi bilan avtomatik chiqadi. Ungacha kitobni ochib dars o&apos;tishingiz mumkin.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    openClassroomReader(roadmapBook, {
                      groupBooks,
                      initialPage: 1,
                      unitNumber: currentUnit,
                      unitTitle: roadmapBook.title,
                    })
                  }
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[12.5px] font-semibold cursor-pointer"
                >
                  <BookOpen size={14} />
                  <span>Kitobni ochish</span>
                </button>
              </div>
            ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
              {Array.from({ length: totalUnits }).map((_, idx) => {
                const uNum = idx + 1;
                const seqStatus = computeSequentialUnitStatus(uNum, currentUnit, mergedUnits);
                const isTodayActive = seqStatus === 'active' || seqStatus === 'merged';
                const isDone = seqStatus === 'completed';
                if (unitStatusFilter === 'completed' && !isDone) return null;
                if (unitStatusFilter === 'upcoming' && isDone) return null;
                const isPreviewSelected = displayedUnitNum === uNum;
                const kit = kitsByNumber[uNum];
                const schedSlot = weeklySchedule.unitScheduleMap[uNum] || null;
                const rawCardTitle =
                  kit?.unit_title || primaryBook?.unitTitles?.[idx] || '';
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
                    onClick={() => handlePreviewUnitCard(uNum)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handlePreviewUnitCard(uNum);
                      }
                    }}
                    className={`rounded-2xl border p-3.5 text-left transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                      isTodayActive
                        ? 'border-indigo-600 dark:border-indigo-400 bg-indigo-50/80 dark:bg-indigo-950/70 shadow-sm'
                        : isPreviewSelected
                          ? 'border-amber-500 bg-amber-50/60 dark:bg-amber-500/10'
                          : isDone
                            ? 'border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-500/10'
                            : 'border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/50 hover:border-indigo-400'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[12px] font-extrabold tabular-nums ${
                          isTodayActive
                            ? 'text-indigo-700 dark:text-indigo-300'
                            : isDone
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        Unit {uNum}
                      </span>
                      {isDone ? (
                        <span
                          className="h-5 w-5 rounded-full bg-emerald-600/20 text-emerald-600 dark:text-emerald-400 inline-flex items-center justify-center"
                          title="Yakunlangan"
                        >
                          <CheckCircle2 size={12} />
                        </span>
                      ) : schedSlot?.displayDate ? (
                        <span
                          data-testid={`unit-date-${uNum}`}
                          className={`text-[11px] font-semibold tabular-nums ${
                            isTodayActive
                              ? 'text-indigo-700 dark:text-indigo-300'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {schedSlot.displayDate}
                        </span>
                      ) : null}
                    </div>
                    <div className="text-[13px] font-bold text-slate-900 dark:text-white line-clamp-2 leading-snug">
                      {uTitle}
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <span>
                        {seqStatus === 'active'
                          ? schedSlot?.isTodayLesson
                            ? 'Bugungi dars'
                            : 'Keyingi dars'
                          : seqStatus === 'merged'
                            ? 'Birlashtirilgan'
                            : isDone
                              ? 'Yakunlangan'
                              : 'Rejada'}
                      </span>
                      {kit?.page_range && (
                        <span className="tabular-nums opacity-80">{kit.page_range}-bet</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            )}

            {/* Instant 0ms Unit Detail Panel (Sub-units, Homework, Laser SB+WB 1-click & Revisions) */}
            {activeUnitKit && (() => {
              const unitHomework =
                activeUnitCatalogDef?.homeworkText ||
                activeUnitKit.homework_text ||
                activeUnitKit.frozen_homework_json?.homeworkText ||
                '';
              const unitSubList =
                Array.isArray(activeUnitCatalogDef?.subUnits) && activeUnitCatalogDef.subUnits.length > 0
                  ? activeUnitCatalogDef.subUnits
                  : Array.isArray(activeUnitKit.sub_units)
                    ? activeUnitKit.sub_units
                    : [];
              const sbStart =
                activeUnitCatalogDef?.sbPageStart ??
                activeUnitKit.sb_page_start ??
                activeUnitKit.frozen_homework_json?.sbPageStart ??
                null;
              const sbEnd =
                activeUnitCatalogDef?.sbPageEnd ??
                activeUnitKit.sb_page_end ??
                activeUnitKit.frozen_homework_json?.sbPageEnd ??
                null;
              const wbStart =
                activeUnitCatalogDef?.wbPageStart ??
                activeUnitKit.wb_page_start ??
                activeUnitKit.frozen_homework_json?.wbPageStart ??
                null;
              const wbEnd =
                activeUnitCatalogDef?.wbPageEnd ??
                activeUnitKit.wb_page_end ??
                activeUnitKit.frozen_homework_json?.wbPageEnd ??
                null;
              const isMainReady =
                !roadmapCatalogDef || catalogR2ReadyMap[roadmapCatalogDef.slug] === true;
              const isPairedReady =
                Boolean(roadmapPairedDef) && catalogR2ReadyMap[roadmapPairedDef.slug] === true;
              const hasReadySb =
                roadmapCatalogDef?.bookRole === 'workbook' ? isPairedReady : isMainReady;
              const hasReadyWb =
                roadmapCatalogDef?.bookRole === 'workbook' ? isMainReady : isPairedReady;
              const hasLaserDual = Boolean(
                roadmapPairedDef && hasReadySb && hasReadyWb && sbStart && wbStart
              );
              const mainPrintedStart = Math.max(1, Number(activeUnitKit?.page_start) || 1);
              const mainPrintedEnd = Math.max(mainPrintedStart, Number(activeUnitKit?.page_end) || mainPrintedStart);

              return (
                <div
                  data-testid="active-unit-kit-panel"
                  className="mt-4 rounded-2xl border border-indigo-200/80 dark:border-indigo-500/25 bg-indigo-50/40 dark:bg-indigo-500/[0.06] p-4 sm:p-5 space-y-4"
                >
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div className="min-w-0 space-y-1.5 flex-1">
                      <div className="flex items-center flex-wrap gap-2 text-[12px] font-semibold text-indigo-700 dark:text-indigo-300">
                        <span>
                          {activeUnitCatalogDef?.code || `Unit ${displayedUnitNum}`}{' '}
                          {isPreviewingOtherUnit
                            ? "(Ko'rilmoqda)"
                            : weeklySchedule.isTodayActiveLesson
                              ? '(Bugungi dars)'
                              : weeklySchedule.activeLessonDisplayDate
                                ? `(${weeklySchedule.activeLessonDisplayDate})`
                                : '(Keyingi dars)'}
                        </span>
                        <span aria-hidden="true">·</span>
                        {hasLaserDual ? (
                          <span className="tabular-nums">
                            SB: {sbStart}–{sbEnd}-bet · WB: {wbStart}–{wbEnd}-bet
                          </span>
                        ) : (
                          <span className="tabular-nums">
                            {mainPrintedStart}–{mainPrintedEnd}-betlar
                          </span>
                        )}
                      </div>
                      <div className="text-[16px] font-bold text-slate-900 dark:text-white leading-snug">
                        {activeUnitKit.unit_title || `Unit ${displayedUnitNum}`}
                      </div>
                      {unitHomework && (
                        <div
                          data-testid="unit-homework-box"
                          className="inline-flex items-start gap-2 rounded-xl border border-amber-200/80 dark:border-amber-500/25 bg-amber-50/70 dark:bg-amber-500/10 px-3 py-1.5 text-[12.5px] text-amber-900 dark:text-amber-200"
                        >
                          <Home size={14} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                          <span>
                            <strong className="font-bold">Uyga vazifa:</strong> {unitHomework}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center flex-wrap gap-2 shrink-0">
                      {roadmapBook && hasLaserDual ? (
                        <>
                          <button
                            type="button"
                            data-testid="btn-open-selected-unit-sb"
                            onClick={() =>
                              openCatalogBookAtPage(roadmapBook, {
                                variant: 'sb',
                                printedPage: sbStart,
                                printedPageStart: sbStart,
                                printedPageEnd: sbEnd,
                                sbPageStart: sbStart,
                                sbPageEnd: sbEnd,
                                wbPageStart: wbStart,
                                wbPageEnd: wbEnd,
                                homeworkText: unitHomework,
                                subUnits: unitSubList,
                                unitNumber: displayedUnitNum,
                                unitTitle: activeUnitKit.unit_title || `Unit ${displayedUnitNum}`,
                              })
                            }
                            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[12.5px] font-semibold transition cursor-pointer"
                          >
                            <Maximize2 size={13} />
                            <span>SB ochish ({sbStart}-bet)</span>
                          </button>
                          <button
                            type="button"
                            data-testid="btn-open-selected-unit-wb"
                            onClick={() =>
                              openCatalogBookAtPage(roadmapBook, {
                                variant: 'wb',
                                printedPage: wbStart,
                                printedPageStart: wbStart,
                                printedPageEnd: wbEnd,
                                sbPageStart: sbStart,
                                sbPageEnd: sbEnd,
                                wbPageStart: wbStart,
                                wbPageEnd: wbEnd,
                                homeworkText: unitHomework,
                                subUnits: unitSubList,
                                unitNumber: displayedUnitNum,
                                unitTitle: `${activeUnitKit.unit_title || `Unit ${displayedUnitNum}`} (WB)`,
                              })
                            }
                            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-indigo-300 dark:border-indigo-400/40 bg-white dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-200 hover:bg-indigo-600 hover:text-white text-[12.5px] font-semibold transition cursor-pointer"
                          >
                            <BookOpen size={13} />
                            <span>WB ochish ({wbStart}-bet)</span>
                          </button>
                        </>
                      ) : roadmapBook ? (
                        <button
                          type="button"
                          data-testid="btn-open-selected-unit-page"
                          onClick={() =>
                            openCatalogBookAtPage(roadmapBook, {
                              printedPage: mainPrintedStart,
                              printedPageStart: mainPrintedStart,
                              printedPageEnd: mainPrintedEnd,
                              homeworkText: unitHomework,
                              subUnits: unitSubList,
                              unitNumber: displayedUnitNum,
                              unitTitle: activeUnitKit.unit_title || `Unit ${displayedUnitNum}`,
                            })
                          }
                          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-[12.5px] font-semibold transition cursor-pointer"
                        >
                          <Maximize2 size={13} />
                          <span>Ochish ({mainPrintedStart}-bet)</span>
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {/* Sub-units structured list */}
                  {unitSubList.length > 0 && (
                    <div className="space-y-1.5 pt-1 border-t border-indigo-200/60 dark:border-indigo-500/20">
                      <div className="text-[11.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Kichik bo&apos;limlar ({unitSubList.length})
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {unitSubList.map((sub) => {
                          const sStart = Math.max(1, Number(sub.pageStart || sub.sbPageStart || mainPrintedStart));
                          const sEnd = Math.max(sStart, Number(sub.pageEnd || sub.sbPageEnd || sStart));
                          const sWbStart = sub.wbPageStart ?? null;
                          const sWbEnd = sub.wbPageEnd ?? null;
                          return (
                            <div
                              key={sub.code}
                              className="rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-[#151A25] px-3 py-2.5 flex items-center justify-between gap-2.5"
                            >
                              <div className="min-w-0">
                                <div className="text-[12.5px] font-bold text-slate-900 dark:text-white leading-snug">
                                  <span className="text-indigo-600 dark:text-indigo-400 mr-1.5 tabular-nums">
                                    {sub.code}
                                  </span>
                                  <span>{sub.title}</span>
                                </div>
                                <div className="text-[11.5px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                                  {hasLaserDual && sWbStart ? (
                                    <>
                                      SB: {sub.sbPageStart}–{sub.sbPageEnd}-bet · WB: {sWbStart}
                                      {sWbEnd && sWbEnd !== sWbStart ? `–${sWbEnd}` : ''}-bet
                                    </>
                                  ) : (
                                    <>
                                      {sStart === sEnd ? `${sStart}-bet` : `${sStart}–${sEnd}-betlar`}
                                      {sub.exercisesNote ? ` · ${sub.exercisesNote}` : ''}
                                    </>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {hasLaserDual && sWbStart ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openCatalogBookAtPage(roadmapBook, {
                                          variant: 'sb',
                                          printedPage: sub.sbPageStart || sStart,
                                          printedPageStart: sub.sbPageStart || sStart,
                                          printedPageEnd: sub.sbPageEnd || sEnd,
                                          sbPageStart: sub.sbPageStart || sStart,
                                          sbPageEnd: sub.sbPageEnd || sEnd,
                                          wbPageStart: sWbStart,
                                          wbPageEnd: sWbEnd,
                                          homeworkText: unitHomework,
                                          subUnits: unitSubList,
                                          unitNumber: displayedUnitNum,
                                          unitTitle: `${sub.code}: ${sub.title}`,
                                        })
                                      }
                                      className="h-7 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11.5px] font-semibold cursor-pointer transition"
                                    >
                                      SB
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openCatalogBookAtPage(roadmapBook, {
                                          variant: 'wb',
                                          printedPage: sWbStart,
                                          printedPageStart: sWbStart,
                                          printedPageEnd: sWbEnd || sWbStart,
                                          sbPageStart: sub.sbPageStart || sStart,
                                          sbPageEnd: sub.sbPageEnd || sEnd,
                                          wbPageStart: sWbStart,
                                          wbPageEnd: sWbEnd,
                                          homeworkText: unitHomework,
                                          subUnits: unitSubList,
                                          unitNumber: displayedUnitNum,
                                          unitTitle: `${sub.code}: ${sub.title} (WB)`,
                                        })
                                      }
                                      className="h-7 px-2.5 rounded-lg border border-indigo-300 dark:border-indigo-500/40 text-indigo-700 dark:text-indigo-200 hover:bg-indigo-600 hover:text-white text-[11.5px] font-semibold cursor-pointer transition"
                                    >
                                      WB
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openCatalogBookAtPage(roadmapBook, {
                                        printedPage: sStart,
                                        printedPageStart: sStart,
                                        printedPageEnd: sEnd,
                                        homeworkText: unitHomework,
                                        subUnits: unitSubList,
                                        unitNumber: displayedUnitNum,
                                        unitTitle: `${sub.code}: ${sub.title}`,
                                      })
                                    }
                                    className="h-7 px-2.5 rounded-lg border border-indigo-300 dark:border-indigo-500/40 bg-indigo-50/70 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-200 hover:bg-indigo-600 hover:text-white text-[11.5px] font-semibold cursor-pointer transition"
                                  >
                                    Ochish
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Revision / Progress Check right after this Unit */}
                  {activeUnitRevisionsAfter.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-indigo-200/60 dark:border-indigo-500/20">
                      {activeUnitRevisionsAfter.map((rev) => (
                        <div
                          key={rev.id}
                          className="rounded-xl border border-emerald-300/70 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 px-3.5 py-2.5 flex items-center justify-between gap-3 flex-wrap"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <ClipboardCheck size={15} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-[13px] font-bold text-emerald-950 dark:text-emerald-100">
                                {rev.title}
                                {weeklySchedule.revisionScheduleMap[rev.id]?.displayDate && (
                                  <span className="ml-2 text-[11.5px] font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                                    · {weeklySchedule.revisionScheduleMap[rev.id].displayDate}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11.5px] text-emerald-800/80 dark:text-emerald-300/80 tabular-nums">
                                {rev.sbPageStart && rev.wbPageStart
                                  ? `SB: ${rev.sbPageStart}–${rev.sbPageEnd}-bet · ${rev.wbLabel || 'WB'}: ${rev.wbPageStart}-bet`
                                  : rev.revisionPageStart
                                    ? `Progress Check: ${rev.pageStart}–${rev.pageEnd}-bet · ${rev.revisionLabel}: ${rev.revisionPageStart}–${rev.revisionPageEnd}-bet`
                                    : `${rev.pageStart === rev.pageEnd ? `${rev.pageStart}-bet` : `${rev.pageStart}–${rev.pageEnd}-betlar`}`}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {rev.sbPageStart && hasReadySb && (
                              <button
                                type="button"
                                onClick={() =>
                                  openCatalogBookAtPage(roadmapBook, {
                                    variant: 'sb',
                                    printedPage: rev.sbPageStart,
                                    printedPageStart: rev.sbPageStart,
                                    printedPageEnd: rev.sbPageEnd || rev.sbPageStart,
                                    wbPageStart: hasReadyWb ? rev.wbPageStart : null,
                                    wbPageEnd: hasReadyWb ? rev.wbPageEnd : null,
                                    unitNumber: rev.afterUnitNumber,
                                    unitTitle: rev.title,
                                  })
                                }
                                className="h-7 px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11.5px] font-semibold cursor-pointer transition"
                              >
                                SB ({rev.sbPageStart}-bet)
                              </button>
                            )}
                            {rev.wbPageStart && hasReadyWb && (
                              <button
                                type="button"
                                onClick={() =>
                                  openCatalogBookAtPage(roadmapBook, {
                                    variant: 'wb',
                                    printedPage: rev.wbPageStart,
                                    printedPageStart: rev.wbPageStart,
                                    printedPageEnd: rev.wbPageEnd || rev.wbPageStart,
                                    unitNumber: rev.afterUnitNumber,
                                    unitTitle: `${rev.title} (${rev.wbLabel || 'WB'})`,
                                  })
                                }
                                className="h-7 px-2.5 rounded-lg border border-emerald-400/70 bg-white dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-700 hover:text-white text-[11.5px] font-semibold cursor-pointer transition"
                              >
                                WB ({rev.wbPageStart}-bet)
                              </button>
                            )}
                            {!(rev.sbPageStart && hasReadySb) && !(rev.wbPageStart && hasReadyWb) && (
                              <button
                                type="button"
                                onClick={() =>
                                  openCatalogBookAtPage(roadmapBook, {
                                    printedPage: rev.pageStart,
                                    printedPageStart: rev.pageStart,
                                    printedPageEnd: rev.pageEnd,
                                    unitNumber: rev.afterUnitNumber,
                                    unitTitle: rev.title,
                                    homeworkText: rev.homeworkText || '',
                                  })
                                }
                                className="h-7 px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11.5px] font-semibold cursor-pointer transition"
                              >
                                Ochish ({rev.pageStart}-bet)
                              </button>
                            )}
                            {rev.revisionPageStart && (
                              <button
                                type="button"
                                onClick={() =>
                                  openCatalogBookAtPage(roadmapBook, {
                                    printedPage: rev.revisionPageStart,
                                    printedPageStart: rev.revisionPageStart,
                                    printedPageEnd: rev.revisionPageEnd || rev.revisionPageStart,
                                    unitNumber: rev.afterUnitNumber,
                                    unitTitle: `${rev.revisionLabel || 'Revision'} (${rev.coversUnits})`,
                                  })
                                }
                                className="h-7 px-2.5 rounded-lg border border-emerald-400/70 bg-white dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-700 hover:text-white text-[11.5px] font-semibold cursor-pointer transition"
                              >
                                Revision ({rev.revisionPageStart}-bet)
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* All Progress Checks & Revisions Section for Catalog Books */}
          {roadmapCatalogRevisions.length > 0 && (
            <div className="card-box p-5" data-testid="catalog-revisions-panel">
              <div className="flex items-center justify-between gap-2 mb-3.5 flex-wrap">
                <div className="flex items-center gap-2">
                  <ClipboardCheck size={16} className="text-emerald-600 dark:text-emerald-400" />
                  <h3 className="text-[15.5px] font-bold text-slate-900 dark:text-white">
                    Takrorlash va Nazorat Testlari ({roadmapCatalogRevisions.length} ta)
                  </h3>
                </div>
                <span className="text-[12px] text-slate-500 dark:text-slate-400">
                  Progress Check · Revision · Yakuniy nazorat
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {roadmapCatalogRevisions.map((rev) => (
                  <div
                    key={rev.id}
                    className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-[#151A25] p-3.5 flex flex-col justify-between gap-2.5"
                  >
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                        {rev.coversUnits}
                      </div>
                      <div className="text-[13.5px] font-bold text-slate-900 dark:text-white leading-snug mt-0.5">
                        {rev.title}
                      </div>
                      <div className="text-[11.5px] text-slate-500 dark:text-slate-400 tabular-nums mt-1">
                        {rev.sbPageStart && rev.wbPageStart
                          ? `SB: ${rev.sbPageStart}–${rev.sbPageEnd}-bet · WB: ${rev.wbPageStart}-bet`
                          : rev.revisionPageStart
                            ? `PC: ${rev.pageStart}–${rev.pageEnd}-bet · Rev: ${rev.revisionPageStart}–${rev.revisionPageEnd}-bet`
                            : `${rev.pageStart === rev.pageEnd ? `${rev.pageStart}-bet` : `${rev.pageStart}–${rev.pageEnd}-betlar`}`}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {(() => {
                        const mainReady =
                          !roadmapCatalogDef || catalogR2ReadyMap[roadmapCatalogDef.slug] === true;
                        const pairedReady =
                          Boolean(roadmapPairedDef) &&
                          catalogR2ReadyMap[roadmapPairedDef.slug] === true;
                        const revSbReady =
                          roadmapCatalogDef?.bookRole === 'workbook' ? pairedReady : mainReady;
                        const revWbReady =
                          roadmapCatalogDef?.bookRole === 'workbook' ? mainReady : pairedReady;
                        const showSb = Boolean(rev.sbPageStart && revSbReady);
                        const showWb = Boolean(rev.wbPageStart && revWbReady);
                        return (
                          <>
                            {showSb && (
                              <button
                                type="button"
                                onClick={() =>
                                  openCatalogBookAtPage(roadmapBook, {
                                    variant: 'sb',
                                    printedPage: rev.sbPageStart,
                                    printedPageStart: rev.sbPageStart,
                                    printedPageEnd: rev.sbPageEnd || rev.sbPageStart,
                                    wbPageStart: revWbReady ? rev.wbPageStart : null,
                                    wbPageEnd: revWbReady ? rev.wbPageEnd : null,
                                    unitNumber: rev.afterUnitNumber,
                                    unitTitle: rev.title,
                                  })
                                }
                                className="h-7 px-2.5 rounded-lg bg-[#3730A3] hover:bg-[#312E81] text-white text-[11.5px] font-semibold cursor-pointer transition"
                              >
                                SB ochish ({rev.sbPageStart}-bet)
                              </button>
                            )}
                            {showWb && (
                              <button
                                type="button"
                                onClick={() =>
                                  openCatalogBookAtPage(roadmapBook, {
                                    variant: 'wb',
                                    printedPage: rev.wbPageStart,
                                    printedPageStart: rev.wbPageStart,
                                    printedPageEnd: rev.wbPageEnd || rev.wbPageStart,
                                    unitNumber: rev.afterUnitNumber,
                                    unitTitle: `${rev.title} (${rev.wbLabel || 'WB'})`,
                                  })
                                }
                                className="h-7 px-2.5 rounded-lg border border-indigo-300 dark:border-indigo-500/40 text-indigo-700 dark:text-indigo-200 hover:bg-indigo-600 hover:text-white text-[11.5px] font-semibold cursor-pointer transition"
                              >
                                WB ({rev.wbPageStart}-bet)
                              </button>
                            )}
                            {!showSb && !showWb && (
                              <button
                                type="button"
                                onClick={() =>
                                  openCatalogBookAtPage(roadmapBook, {
                                    printedPage: rev.pageStart,
                                    printedPageStart: rev.pageStart,
                                    printedPageEnd: rev.pageEnd,
                                    unitNumber: rev.afterUnitNumber,
                                    unitTitle: rev.title,
                                    homeworkText: rev.homeworkText || '',
                                  })
                          }
                          className="h-7 px-2.5 rounded-lg bg-[#3730A3] hover:bg-[#312E81] text-white text-[11.5px] font-semibold cursor-pointer transition"
                        >
                          Ochish ({rev.pageStart}-bet)
                        </button>
                      )}
                            {rev.revisionPageStart && (
                              <button
                                type="button"
                                onClick={() =>
                                  openCatalogBookAtPage(roadmapBook, {
                                    printedPage: rev.revisionPageStart,
                                    printedPageStart: rev.revisionPageStart,
                                    printedPageEnd: rev.revisionPageEnd || rev.revisionPageStart,
                                    unitNumber: rev.afterUnitNumber,
                                    unitTitle: `${rev.revisionLabel || 'Revision'} (${rev.coversUnits})`,
                                  })
                                }
                                className="h-7 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-500 text-[11.5px] font-semibold cursor-pointer transition"
                              >
                                Revision ({rev.revisionPageStart}-bet)
                              </button>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Extra Units Section */}
          <div className="card-box p-5">
            <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
              <h3 className="text-[16px] font-bold text-slate-900 dark:text-white">
                Qo&apos;shimcha mavzular
              </h3>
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
              <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 p-5 text-center text-[13px] text-slate-500 dark:text-slate-400">
                Qo&apos;shimcha mavzu qo&apos;shilmagan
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
                      className="h-7 w-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-500/20 hover:text-rose-600 transition cursor-pointer shrink-0"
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

      {/* Centralized Catalog Picker Modal */}
      <CatalogBookPickerModal
        open={catalogPickerOpen}
        onClose={() => setCatalogPickerOpen(false)}
        activeGroup={activeGroup}
        attachedBooks={groupBooks}
        currentGroupUnit={currentUnit}
        isAdmin={isAdmin}
        onAttachBook={handleAttachCatalogBook}
        onOpenBook={(bookRec, startUnitNum) => {
          const bKits = unitKitsByBookId[bookRec.id] || [];
          const targetKit =
            bKits.find((k) => Number(k?.unit_number) === Number(startUnitNum || currentUnit)) ||
            bKits[0];
          const jumpPage = Math.max(1, Number(targetKit?.page_start) || 1);
          openCatalogBookAtPage(bookRec, {
            printedPage: jumpPage,
            printedPageStart: jumpPage,
            printedPageEnd: Number(targetKit?.page_end) || jumpPage,
            homeworkText: targetKit?.homework_text || '',
            subUnits: targetKit?.sub_units || [],
            unitNumber: Number(targetKit?.unit_number) || Number(startUnitNum || currentUnit),
            unitTitle: targetKit?.unit_title || bookRec.title,
          });
        }}
        onOpenR2Manager={isAdmin ? () => setR2ManagerOpen(true) : undefined}
      />

      {/* Admin-Only Cloudflare R2 PDF Manager Modal */}
      {isAdmin && (
        <AdminCatalogR2Modal
          open={r2ManagerOpen}
          isAdmin={isAdmin}
          onClose={() => setR2ManagerOpen(false)}
          onStatusChanged={refreshCatalogMeta}
        />
      )}

      {/* Schedule & Unit Pages Modal (fallback editor for custom books) */}
      <GroupScheduleAndBooksModal
        open={scheduleBooksModalOpen}
        initialTab={modalInitialTab}
        onClose={() => setScheduleBooksModalOpen(false)}
        activeGroup={activeGroup}
        currentUnit={currentUnit}
        totalUnits={totalUnits}
        groupBooks={groupBooks}
        unitKitsByBookId={unitKitsByBookId}
        onSaveScheduleAndQueueBooks={handleSaveScheduleAndQueueBooks}
        onAttachExistingBook={handleAttachExistingBook}
        onSaveBookUnitKits={handleSaveBookUnitKits}
        onDeleteBook={handleDeleteGroupBook}
      />

      {/* Add Extra Unit Modal */}
      {extraModalOpen && (
        <div
          className="fixed inset-0 z-[1475] flex items-center justify-center bg-slate-950/68 p-4"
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
                <Select
                  ariaLabel="Qaysi kitobdan"
                  fullWidth
                  value={extraBookId}
                  onChange={(val) => setExtraBookId(val)}
                  options={[
                    { value: '', label: `Asosiy darslik (${primaryBook?.title || 'Tanlanmagan'})` },
                    ...groupBooks.map((b) => ({ value: b.id, label: b.title })),
                  ]}
                />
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
    </section>
  );
}
