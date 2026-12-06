import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  CloudOff,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  X,
} from 'lucide-react';
import { CATALOG_BOOKS } from '../../../shared/catalogBooksData';
import { fetchCatalogBooks } from '../../services/nvidiaAiService';

const SERIES_TABS = [
  { id: 'all', label: 'Barchasi (10)' },
  { id: 'New Round-Up', label: 'New Round-Up' },
  { id: 'Grammarway', label: 'Grammarway' },
  { id: 'Laser', label: 'Laser (SB + WB)' },
  { id: 'Golitsinskiy', label: 'Golitsinskiy' },
];

function formatMb(bytes) {
  const n = Number(bytes || 0);
  if (!n) return '';
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export default function CatalogBookPickerModal({
  open,
  onClose,
  activeGroup,
  attachedBooks = [],
  onAttachBook,
  onOpenR2Manager,
}) {
  const [catalogBooks, setCatalogBooks] = useState(() =>
    CATALOG_BOOKS.map((b) => ({
      ...b,
      totalUnits: b.units.length,
      totalRevisions: b.revisions.length,
      pageOffset: b.defaultPageOffset,
      r2Exists: false,
      r2SizeBytes: 0,
    }))
  );
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [seriesFilter, setSeriesFilter] = useState('all');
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
    } catch (err) {
      setErrorMsg(err?.message || 'Katalog ma’lumotlarini yangilab bo‘lmadi');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return undefined;
    loadCatalog(false);
    const onKeyDown = (ev) => {
      if (ev.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const attachedSlugSet = useMemo(() => {
    const s = new Set();
    for (const b of attachedBooks || []) {
      const slug = String(b?.catalogSlug || b?.catalog_slug || b?.analysis?.catalogSlug || '').trim();
      if (slug) s.add(slug);
      const fp = String(b?.storagePath || b?.file_path || '').trim();
      if (fp) {
        const match = CATALOG_BOOKS.find((cb) => cb.r2Key === fp);
        if (match) s.add(match.slug);
      }
    }
    return s;
  }, [attachedBooks]);

  const filteredBooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalogBooks.filter((b) => {
      if (seriesFilter !== 'all' && b.series !== seriesFilter) return false;
      if (!q) return true;
      const hay = `${b.title} ${b.shortTitle} ${b.level} ${b.series} ${b.descriptionUz}`.toLowerCase();
      return hay.includes(q);
    });
  }, [catalogBooks, search, seriesFilter]);

  if (!open) return null;

  const readyCount = catalogBooks.filter((b) => b.r2Exists).length;

  const handleAttach = async (book) => {
    if (!activeGroup?.id || attachingSlug) return;
    const startUnit = Math.max(1, Number(startingUnits[book.slug]) || 1);
    setAttachingSlug(book.slug);
    setErrorMsg('');
    try {
      await onAttachBook(book, { startingUnit: startUnit });
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Kitobni guruhga qo‘shib bo‘lmadi');
    } finally {
      setAttachingSlug('');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1480] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-3 sm:p-5"
      data-testid="catalog-book-picker-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget && !attachingSlug) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="catalog-picker-title"
        className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121620] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="catalog-picker-title"
              className="text-[18px] font-bold text-slate-900 dark:text-white tracking-tight"
            >
              Tayyor Darsliklar Katalogidan Kitob Qo&apos;shish
            </h2>
            <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-0.5">
              {activeGroup?.name ? (
                <>
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    {activeGroup.name}
                  </span>{' '}
                  guruhiga 1 bosishda biriktiring — barcha Unitlar, betlar va uyga vazifalar tayyor.
                </>
              ) : (
                'Fayl yuklamasdan tayyor darslikni tanlang — barcha Unitlar va betlar avtomatik ulanadi.'
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => loadCatalog(true)}
              disabled={loading}
              aria-label="R2 holatini qayta tekshirish"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-[12.5px] font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-500 transition cursor-pointer disabled:opacity-60"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              <span className="hidden sm:inline">Yangilash</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Katalog oynasini yopish"
              className="h-9 w-9 rounded-xl inline-flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-white transition cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Search & Series Filter Bar */}
        <div className="px-5 py-3 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#0D1119] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {SERIES_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSeriesFilter(tab.id)}
                className={`shrink-0 h-8 px-3 rounded-lg text-[12.5px] font-semibold transition cursor-pointer ${
                  seriesFilter === tab.id
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-white dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64 shrink-0">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Kitob nomi yoki daraja..."
              aria-label="Katalogdan kitob qidirish"
              className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141925] pl-9 pr-3 text-[13px] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        {errorMsg && (
          <div className="mx-5 mt-3 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-2 text-[12.5px] font-medium text-rose-700 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        {/* Catalog Grid */}
        <div className="flex-1 overflow-y-auto p-5">
          {filteredBooks.length === 0 ? (
            <div className="py-12 text-center text-[14px] text-slate-500 dark:text-slate-400">
              Qidiruv bo&apos;yicha mos darslik topilmadi.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredBooks.map((book) => {
                const isAttached = attachedSlugSet.has(book.slug);
                const isBusy = attachingSlug === book.slug;
                const selectedStart = Math.max(1, Number(startingUnits[book.slug]) || 1);
                const totalUnitsCount = book.totalUnits || book.units?.length || 1;
                const totalRevsCount = book.totalRevisions || book.revisions?.length || 0;
                const isLaserPaired = Boolean(book.pairedSlug);

                return (
                  <div
                    key={book.slug}
                    data-testid={`catalog-book-card-${book.slug}`}
                    className={`rounded-2xl border p-4 flex flex-col justify-between gap-3.5 transition ${
                      isAttached
                        ? 'border-emerald-300/80 dark:border-emerald-500/40 bg-emerald-50/40 dark:bg-emerald-500/10'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#171C28] hover:border-indigo-400 dark:hover:border-indigo-500/60'
                    }`}
                  >
                    <div className="flex items-start gap-3.5">
                      {/* Book Spine / Cover Accent */}
                      <div
                        className="h-14 w-11 shrink-0 rounded-xl flex flex-col items-center justify-center text-white font-extrabold shadow-xs"
                        style={{ backgroundColor: book.coverAccent || '#4F46E5' }}
                      >
                        <BookOpen size={18} strokeWidth={2.2} />
                        <span className="text-[9px] tracking-wider uppercase mt-0.5 opacity-90">
                          {book.bookRole === 'workbook' ? 'WB' : 'SB'}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11.5px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                            {book.level}
                          </span>
                          {book.r2Exists ? (
                            <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 size={13} />
                              <span>
                                PDF tayyor{book.r2SizeBytes ? ` · ${formatMb(book.r2SizeBytes)}` : ''}
                              </span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-amber-700 dark:text-amber-400">
                              <CloudOff size={13} />
                              <span>PDF yuklanmagan</span>
                            </span>
                          )}
                        </div>

                        <h3 className="text-[15px] font-bold text-slate-900 dark:text-white leading-snug">
                          {book.title}
                        </h3>

                        <p className="text-[12.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                          {book.descriptionUz}
                        </p>

                        <div className="pt-0.5 flex items-center flex-wrap gap-x-3 gap-y-1 text-[12px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Layers size={12} />
                            {totalUnitsCount} ta {book.series === 'Golitsinskiy' ? "Bo'lim" : 'Unit'}
                          </span>
                          {totalRevsCount > 0 && (
                            <span>· {totalRevsCount} ta Revision / Test</span>
                          )}
                          <span>· {book.totalPrintedPages} bet</span>
                          {isLaserPaired && (
                            <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                              · SB + WB bog&apos;langan
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Footer controls: starting unit + attach action */}
                    <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2.5 flex-wrap">
                      <label className="inline-flex items-center gap-2 text-[12px] font-medium text-slate-600 dark:text-slate-300">
                        <span>Boshlash:</span>
                        <select
                          aria-label={`${book.shortTitle} boshlang'ich uniti`}
                          value={selectedStart}
                          onChange={(e) =>
                            setStartingUnits((prev) => ({
                              ...prev,
                              [book.slug]: Number(e.target.value) || 1,
                            }))
                          }
                          disabled={isBusy}
                          className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1119] px-2 text-[12px] font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500"
                        >
                          {(book.units || []).map((u) => (
                            <option key={u.unitNumber} value={u.unitNumber}>
                              {u.code}: {u.title.slice(0, 26)}
                            </option>
                          ))}
                        </select>
                      </label>

                      <button
                        type="button"
                        data-testid={`btn-attach-catalog-${book.slug}`}
                        disabled={isBusy || !activeGroup?.id}
                        onClick={() => handleAttach(book)}
                        className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-[12.5px] font-semibold transition cursor-pointer disabled:opacity-60 ${
                          isAttached
                            ? 'border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/30'
                            : 'bg-[#3730A3] hover:bg-[#312E81] text-white shadow-xs'
                        }`}
                      >
                        {isBusy ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : isAttached ? (
                          <CheckCircle2 size={14} />
                        ) : (
                          <Plus size={14} />
                        )}
                        <span>
                          {isBusy
                            ? "Qo'shilmoqda..."
                            : isAttached
                              ? 'Qayta biriktirish'
                              : "Guruhga qo'shish"}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D1119] flex items-center justify-between gap-3 flex-wrap">
          <div className="text-[12.5px] text-slate-500 dark:text-slate-400 tabular-nums">
            Cloudflare R2 holati:{' '}
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {readyCount} / {catalogBooks.length} ta PDF tayyor
            </span>
          </div>
          {typeof onOpenR2Manager === 'function' && (
            <button
              type="button"
              data-testid="btn-open-r2-manager-from-picker"
              onClick={() => {
                onClose();
                onOpenR2Manager();
              }}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-[12px] font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-500 transition cursor-pointer"
            >
              <Settings2 size={13} />
              <span>Katalog R2 PDF fayllarini boshqarish</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
