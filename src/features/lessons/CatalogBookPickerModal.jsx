import React, { useEffect, useMemo, useState } from 'react';
import Select from '../../shared/components/ui/Select';
import {
  BookOpen,
  Check,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  X,
} from 'lucide-react';
import { CATALOG_BOOKS } from '../../../shared/catalogBooksData';
import { fetchCatalogBooks } from '../../services/nvidiaAiService';
import { resolveFirstEffectiveLessonDate } from './curriculumPlanner';

const LEVEL_FILTERS = [
  { id: 'all', label: 'Barchasi' },
  { id: 'starter', label: 'Starter' },
  { id: 'beginner', label: 'Beginner (A1)' },
  { id: 'elementary', label: 'Elementary (A1+ / A2)' },
  { id: 'pre_intermediate', label: 'Pre-Intermediate' },
  { id: 'grammar', label: 'Grammatika' },
];

export function matchesCatalogLevelFilter(book, filterId) {
  if (!book || !filterId || filterId === 'all') return true;
  const level = String(book.level || '').toLowerCase();
  const category = String(book.category || '').toLowerCase();
  const role = String(book.bookRole || book.book_role || '').toLowerCase();

  if (filterId === 'starter') {
    return level.includes('starter') || level.includes('pre-a1');
  }
  if (filterId === 'beginner') {
    return level.includes('beginner') || (level.includes('(a1)') && !level.includes('a1+'));
  }
  if (filterId === 'elementary') {
    return level.includes('elementary') || level.includes('a1+');
  }
  if (filterId === 'pre_intermediate') {
    return level.includes('pre-int') || level.includes('pre-intermediate');
  }
  if (filterId === 'grammar') {
    return category === 'grammar' || category === 'practice' || role === 'grammar_book';
  }
  return true;
}

function getCompactLevelLabel(book) {
  const raw = String(book?.level || '').trim();
  if (!raw) return 'Umumiy';
  if (raw.toLowerCase().includes('mashqlar')) return 'A1–B2 · Grammatika';
  return raw;
}

export default function CatalogBookPickerModal({
  open,
  onClose,
  activeGroup,
  attachedBooks = [],
  currentGroupUnit = 1,
  isAdmin = false,
  onAttachBook,
  onOpenBook,
  onOpenR2Manager,
}) {
  const [catalogBooks, setCatalogBooks] = useState(() =>
    CATALOG_BOOKS.map((b) => ({
      ...b,
      totalUnits: b.units.length,
      totalRevisions: b.revisions.length,
      pageOffset: b.defaultPageOffset,
    }))
  );
  const [serverAllowsR2, setServerAllowsR2] = useState(false);
  const [readyCount, setReadyCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState('all');
  const [startingUnits, setStartingUnits] = useState({});
  const [attachingSlug, setAttachingSlug] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadCatalog = async (refresh = false) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await fetchCatalogBooks({ refresh });
      if (Array.isArray(data?.books) && data.books.length > 0) {
        setCatalogBooks(data.books);
      }
      setServerAllowsR2(Boolean(data?.canManageR2));
      if (typeof data?.readyCount === 'number') {
        setReadyCount(data.readyCount);
      }
    } catch (err) {
      setErrorMsg(err?.message || "Katalog ma'lumotlarini yangilab bo'lmadi");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return undefined;
    loadCatalog(false);
    const onKeyDown = (ev) => {
      if (ev.key === 'Escape' && !attachingSlug) onClose?.();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, attachingSlug]);

  // Map catalog slug -> attached book record (including saved startingUnit)
  const attachedBySlug = useMemo(() => {
    const map = new Map();
    for (const b of attachedBooks || []) {
      const slug = String(
        b?.catalogSlug || b?.catalog_slug || b?.analysis?.catalogSlug || b?.analysis_json?.catalogSlug || ''
      ).trim();
      if (slug) {
        map.set(slug, b);
        continue;
      }
      const fp = String(b?.storagePath || b?.file_path || '').trim();
      if (fp) {
        const match = catalogBooks.find((cb) => cb.r2Key === fp);
        if (match) map.set(match.slug, b);
      }
    }
    return map;
  }, [attachedBooks, catalogBooks]);

  // Seed starting-unit selects when modal opens or attached books change
  useEffect(() => {
    if (!open) return;
    setStartingUnits((prev) => {
      const next = { ...prev };
      attachedBySlug.forEach((attachedRec, slug) => {
        const savedStart = Math.max(
          1,
          Number(
            attachedRec?.starting_unit ||
              attachedRec?.startingUnit ||
              attachedRec?.analysis_json?.startingUnit ||
              currentGroupUnit ||
              1
          )
        );
        if (!next[slug]) {
          next[slug] = savedStart;
        }
      });
      return next;
    });
  }, [open, attachedBySlug, currentGroupUnit]);

  const filteredBooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalogBooks.filter((b) => {
      if (!matchesCatalogLevelFilter(b, levelFilter)) return false;
      if (!q) return true;
      const hay = `${b.title} ${b.shortTitle} ${b.level} ${b.series}`.toLowerCase();
      return hay.includes(q);
    });
  }, [catalogBooks, search, levelFilter]);

  const firstLessonPreview = useMemo(() => {
    if (!activeGroup) return null;
    const schedSrc =
      Array.isArray(activeGroup.daysList) && activeGroup.daysList.length > 0
        ? activeGroup.daysList
        : activeGroup.sched || activeGroup.daysUz || 'odd';
    return resolveFirstEffectiveLessonDate({
      scheduleDays: schedSrc,
      groupStartDateIso: activeGroup.startDate || activeGroup.start_date || null,
      lessonTime: activeGroup.time || activeGroup.startTime || null,
      lessonDurationMin: activeGroup.durationMin || null,
      isLive: Boolean(activeGroup.isLive),
    });
  }, [activeGroup]);

  if (!open) return null;

  const showAdminR2Footer = Boolean(
    isAdmin && serverAllowsR2 && typeof onOpenR2Manager === 'function'
  );

  const handleAttach = async (book) => {
    if (!activeGroup?.id || attachingSlug) return;
    const attachedRec = attachedBySlug.get(book.slug) || null;
    const savedStart = attachedRec
      ? Math.max(
          1,
          Number(
            attachedRec?.starting_unit ||
              attachedRec?.startingUnit ||
              attachedRec?.analysis_json?.startingUnit ||
              currentGroupUnit ||
              1
          )
        )
      : 1;
    const startUnit = Math.max(1, Number(startingUnits[book.slug] ?? savedStart) || 1);
    setAttachingSlug(book.slug);
    setErrorMsg('');
    try {
      await onAttachBook(book, { startingUnit: startUnit });
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || "Kitobni guruhga qo'shib bo'lmadi");
    } finally {
      setAttachingSlug('');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1480] flex items-center justify-center bg-slate-950/65 p-3 sm:p-5"
      data-testid="catalog-book-picker-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget && !attachingSlug) onClose();
      }}
    >
      <div
        className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#141821] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Minimalist Header */}
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-[17px] font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
              Darsliklar katalogi
            </h2>
            {activeGroup && (
              <p className="text-[12.5px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {activeGroup.name}
                {activeGroup.level ? ` · ${activeGroup.level}` : ''}
                {firstLessonPreview?.displayDate
                  ? ` · Dars boshlanishi: ${firstLessonPreview.displayDate}`
                  : ''}
              </p>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => loadCatalog(true)}
              disabled={loading}
              data-testid="btn-catalog-refresh"
              title="Katalogni yangilash"
              aria-label="Katalogni yangilash"
              className="h-9 w-9 rounded-xl border border-slate-200 dark:border-white/[0.1] inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.05] transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={Boolean(attachingSlug)}
              aria-label="Yopish"
              className="h-9 w-9 rounded-xl inline-flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* CEFR Level Segmented Filter + Search */}
        <div className="px-5 py-3 border-b border-slate-200/70 dark:border-white/[0.06] flex flex-col gap-2.5 shrink-0 bg-slate-50/50 dark:bg-white/[0.01]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div
              role="tablist"
              aria-label="Darajalar bo'yicha filtr"
              data-testid="catalog-level-filter-bar"
              className="inline-flex items-center gap-0.5 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.05] overflow-x-auto max-w-full"
            >
              {LEVEL_FILTERS.map((tab) => {
                const active = levelFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`catalog-level-tab-${tab.id}`}
                    onClick={() => setLevelFilter(tab.id)}
                    className={`shrink-0 h-7 px-3 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-white/[0.14] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="relative w-full sm:w-56 shrink-0">
              <Search
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Kitob nomi..."
                aria-label="Kitob qidirish"
                data-testid="catalog-search-input"
                className="w-full h-9 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0D1117] pl-8.5 pr-3 text-[13px] text-slate-900 dark:text-white outline-none focus:border-indigo-500 transition-colors"
              />
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-[12.5px] font-medium text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Clean 2-Column Compact Book Grid */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {filteredBooks.length === 0 ? (
            <div className="py-14 text-center text-[13.5px] text-slate-500 dark:text-slate-400">
              Tanlangan darajada kitob topilmadi.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredBooks.map((book) => {
                const attachedRec = attachedBySlug.get(book.slug) || null;
                const isAttached = Boolean(attachedRec);
                const isAttaching = attachingSlug === book.slug;
                const unitsArr = Array.isArray(book.units) ? book.units : [];
                const unitCount = unitsArr.length || Number(book.totalUnits) || 1;
                const savedStartUnit = isAttached
                  ? Math.max(
                      1,
                      Math.min(
                        unitCount,
                        Number(
                          attachedRec?.starting_unit ||
                            attachedRec?.startingUnit ||
                            attachedRec?.analysis_json?.startingUnit ||
                            currentGroupUnit ||
                            1
                        )
                      )
                    )
                  : 1;
                const chosenStart = Math.max(
                  1,
                  Math.min(unitCount, Number(startingUnits[book.slug] ?? savedStartUnit) || 1)
                );
                const startUnitChanged = isAttached && chosenStart !== savedStartUnit;
                const accentColor = book.coverAccent || '#4F46E5';

                return (
                  <div
                    key={book.slug}
                    data-testid={`catalog-book-card-${book.slug}`}
                    className={`rounded-xl border p-4 flex flex-col justify-between gap-3.5 transition-colors ${
                      isAttached
                        ? 'border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/30 dark:bg-emerald-500/[0.04]'
                        : 'border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#181D27] hover:border-slate-300 dark:hover:border-white/[0.16]'
                    }`}
                  >
                    {/* Title + Clean Unboxed Metadata */}
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white"
                        style={{ backgroundColor: accentColor }}
                      >
                        <BookOpen size={17} strokeWidth={2.1} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-[14px] font-semibold text-slate-900 dark:text-white leading-snug line-clamp-2">
                          {book.title}
                        </h3>
                        <p className="mt-1 text-[12px] text-slate-500 dark:text-slate-400 tabular-nums flex items-center flex-wrap gap-1.5">
                          <span>{getCompactLevelLabel(book)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{unitCount} Unit</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                            {book.bookRole === 'workbook'
                              ? 'WB'
                              : book.pairedSlug && book.pairedR2Exists && book.r2Exists
                                ? 'SB + WB'
                                : book.bookRole === 'grammar_book'
                                  ? 'Grammatika'
                                  : 'SB'}
                          </span>
                          {book.r2Exists === false && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300 text-[10.5px] font-semibold">
                              PDF yuklanmagan
                            </span>
                          )}
                        </p>
                      </div>
                    </div>

                    {/* Starting Unit Selector + Smart Action */}
                    <div className="pt-3 border-t border-slate-100 dark:border-white/[0.06] flex items-center justify-between gap-2.5 flex-wrap">
                      <div className="inline-flex items-center gap-1.5 text-[12px] font-medium text-slate-600 dark:text-slate-300">
                        <span>Boshlash:</span>
                        <Select
                          ariaLabel={`${book.title} boshlang'ich unit`}
                          size="sm"
                          value={String(chosenStart)}
                          onChange={(val) =>
                            setStartingUnits((prev) => ({
                              ...prev,
                              [book.slug]: Number(val) || 1,
                            }))
                          }
                          disabled={Boolean(attachingSlug)}
                          style={{ minWidth: 150, maxWidth: 185 }}
                          options={
                            unitsArr.length > 0
                              ? unitsArr.map((u) => ({
                                  value: String(u.unitNumber),
                                  label: `${u.code} · ${String(u.title || '').slice(0, 26)}`,
                                }))
                              : Array.from({ length: unitCount }, (_, idx) => ({
                                  value: String(idx + 1),
                                  label: `Unit ${idx + 1}`,
                                }))
                          }
                        />
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isAttached && !startUnitChanged ? (
                          <>
                            <span
                              data-testid={`catalog-attached-status-${book.slug}`}
                              className="inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-700 dark:text-emerald-400"
                            >
                              <Check size={14} strokeWidth={2.5} />
                              <span>Qo&apos;shilgan</span>
                            </span>
                            {typeof onOpenBook === 'function' && (
                              <button
                                type="button"
                                data-testid={`btn-open-catalog-${book.slug}`}
                                onClick={() => {
                                  onClose();
                                  onOpenBook(attachedRec, chosenStart);
                                }}
                                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-white/[0.06] text-[12px] font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-white/[0.1] transition-colors cursor-pointer"
                              >
                                <ExternalLink size={12} />
                                <span>Ochish</span>
                              </button>
                            )}
                          </>
                        ) : isAttached && startUnitChanged ? (
                          <>
                            <button
                              type="button"
                              data-testid={`btn-update-catalog-${book.slug}`}
                              onClick={() => handleAttach(book)}
                              disabled={Boolean(attachingSlug)}
                              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#3730A3] hover:bg-[#312E81] text-white text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {isAttaching ? (
                                <Loader2 size={13} className="animate-spin" />
                              ) : (
                                <Check size={13} />
                              )}
                              <span>{isAttaching ? 'Saqlanmoqda...' : 'Yangilash'}</span>
                            </button>
                            {typeof onOpenBook === 'function' && (
                              <button
                                type="button"
                                data-testid={`btn-open-catalog-${book.slug}`}
                                onClick={() => {
                                  onClose();
                                  onOpenBook(attachedRec, savedStartUnit);
                                }}
                                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-white/[0.12] text-[12px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                              >
                                <span>Ochish</span>
                              </button>
                            )}
                          </>
                        ) : (
                          <button
                            type="button"
                            data-testid={`btn-attach-catalog-${book.slug}`}
                            onClick={() => handleAttach(book)}
                            disabled={Boolean(attachingSlug) || book.r2Exists === false}
                            title={book.r2Exists === false ? "Avval PDF faylini yuklash kerak" : undefined}
                            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-[#3730A3] hover:bg-[#312E81] text-white text-[12.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {isAttaching ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <Plus size={13} />
                            )}
                            <span>
                              {isAttaching
                                ? "Qo'shilmoqda..."
                                : book.r2Exists === false
                                  ? 'PDF yuklanmagan'
                                  : "Qo'shish"}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Admin-Only Footer (NEVER shown to regular teachers) */}
        {showAdminR2Footer && (
          <div
            data-testid="catalog-admin-r2-footer"
            className="px-5 py-3 border-t border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#11151E] flex items-center justify-between gap-3 flex-wrap shrink-0"
          >
            <span className="text-[12px] text-slate-500 dark:text-slate-400 tabular-nums">
              Cloudflare R2: {readyCount} / {catalogBooks.length} ta PDF tayyor
            </span>
            <button
              type="button"
              data-testid="btn-open-admin-r2-modal"
              onClick={() => {
                onClose();
                onOpenR2Manager();
              }}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-white/[0.04] text-[12px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <Settings2 size={13} />
              <span>Katalog R2 PDF fayllarini boshqarish</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
