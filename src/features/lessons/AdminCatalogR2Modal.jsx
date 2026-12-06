import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  CloudOff,
  HardDrive,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  Save,
  Upload,
  X,
} from 'lucide-react';
import { CATALOG_BOOKS } from '../../../shared/catalogBooksData';
import {
  fetchCatalogBooks,
  updateCatalogBookOffset,
  uploadCatalogBookPdf,
} from '../../services/nvidiaAiService';

function formatSize(bytes) {
  const n = Number(bytes || 0);
  if (!n) return '—';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export default function AdminCatalogR2Modal({ open, isAdmin = false, onClose, onStatusChanged }) {
  const [books, setBooks] = useState(() =>
    CATALOG_BOOKS.map((b) => ({
      ...b,
      pageOffset: b.defaultPageOffset,
      r2Exists: false,
      r2SizeBytes: 0,
      r2Configured: true,
    }))
  );
  const [r2Configured, setR2Configured] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [uploadingSlug, setUploadingSlug] = useState('');
  const [uploadPct, setUploadPct] = useState(0);
  const [draftOffsets, setDraftOffsets] = useState({});
  const [savingOffsetSlug, setSavingOffsetSlug] = useState('');
  const fileInputRef = useRef(null);
  const targetSlugRef = useRef('');

  const loadStatuses = async (refresh = true) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await fetchCatalogBooks({ refresh });
      if (Array.isArray(data?.books)) {
        setBooks(data.books);
        setR2Configured(data.r2Configured !== false);
        const nextOffsets = {};
        data.books.forEach((b) => {
          nextOffsets[b.slug] = Number(b.pageOffset || 0);
        });
        setDraftOffsets(nextOffsets);
      }
    } catch (err) {
      setErrorMsg(err?.message || 'R2 holatini tekshirib bo‘lmadi');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open || !isAdmin) return;
    setSuccessMsg('');
    loadStatuses(true);
  }, [open, isAdmin]);

  if (!open || !isAdmin) return null;

  const readyCount = books.filter((b) => b.r2Exists).length;

  const triggerFilePicker = (slug) => {
    if (uploadingSlug) return;
    targetSlugRef.current = slug;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    const slug = targetSlugRef.current;
    if (!file || !slug) return;
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setErrorMsg('Faqat PDF (.pdf) faylini yuklash mumkin.');
      return;
    }

    setUploadingSlug(slug);
    setUploadPct(5);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await uploadCatalogBookPdf(slug, file, {
        onProgress: (pct) => setUploadPct(pct),
      });
      setBooks((prev) =>
        prev.map((b) =>
          b.slug === slug
            ? {
                ...b,
                r2Exists: true,
                r2SizeBytes: Number(res?.r2SizeBytes || file.size),
                r2LastCheckedAt: res?.r2LastCheckedAt || new Date().toISOString(),
              }
            : b
        )
      );
      setSuccessMsg(`${res?.r2Key || slug} fayli Cloudflare R2 ga muvaffaqiyatli yuklandi.`);
      if (typeof onStatusChanged === 'function') onStatusChanged();
    } catch (err) {
      setErrorMsg(err?.message || 'PDF faylini R2 ga yuklashda xatolik yuz berdi');
    } finally {
      setUploadingSlug('');
      setUploadPct(0);
    }
  };

  const handleSaveOffset = async (slug) => {
    const val = Math.round(Number(draftOffsets[slug] ?? 0));
    setSavingOffsetSlug(slug);
    setErrorMsg('');
    try {
      const res = await updateCatalogBookOffset(slug, val);
      setBooks((prev) =>
        prev.map((b) => (b.slug === slug ? { ...b, pageOffset: res.pageOffset } : b))
      );
      setSuccessMsg(`Bet ofseti (${res.pageOffset >= 0 ? `+${res.pageOffset}` : res.pageOffset}) saqlandi.`);
      if (typeof onStatusChanged === 'function') onStatusChanged();
    } catch (err) {
      setErrorMsg(err?.message || 'Bet ofsetini saqlab bo‘lmadi');
    } finally {
      setSavingOffsetSlug('');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1490] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-3 sm:p-5"
      data-testid="admin-catalog-r2-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget && !uploadingSlug) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-r2-title"
        className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121620] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf"
          className="hidden"
          onChange={handleFileChange}
        />

        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <HardDrive size={17} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
              <h2
                id="admin-r2-title"
                className="text-[17.5px] font-bold text-slate-900 dark:text-white tracking-tight"
              >
                Katalog PDF Fayllari (Cloudflare R2)
              </h2>
            </div>
            <p className="text-[12.5px] text-slate-500 dark:text-slate-400 mt-0.5">
              10 ta markaziy darslik PDF fayllarining R2 omboridagi mavjudligi, yuklash va bosma-PDF bet ofseti boshqaruvi.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="btn-refresh-r2-status"
              disabled={loading}
              onClick={() => loadStatuses(true)}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-[12.5px] font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-500 transition cursor-pointer disabled:opacity-60"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              <span>Qayta tekshirish</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="R2 boshqaruv oynasini yopish"
              className="h-9 w-9 rounded-xl inline-flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-white transition cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Summary strip */}
        <div className="px-5 py-2.5 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D1119] flex items-center justify-between gap-3 flex-wrap text-[12.5px]">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
              Holat: {readyCount} / {books.length} ta PDF R2 da tayyor
            </span>
            {!r2Configured && (
              <span className="text-amber-700 dark:text-amber-400 font-medium">
                Eslatma: Cloudflare R2 env kalitlari (.env) hali kiritilmagan.
              </span>
            )}
          </div>
          <span className="text-slate-500 dark:text-slate-400 font-mono text-[11.5px]">
            Prefix: catalog-books/*.pdf
          </span>
        </div>

        {(errorMsg || successMsg) && (
          <div className="px-5 pt-3 space-y-2">
            {errorMsg && (
              <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-2 text-[12.5px] font-medium text-rose-700 dark:text-rose-300">
                {errorMsg}
              </div>
            )}
            {successMsg && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-3.5 py-2 text-[12.5px] font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 size={14} />
                <span>{successMsg}</span>
              </div>
            )}
          </div>
        )}

        {/* 10-Book R2 Table */}
        <div className="flex-1 overflow-y-auto p-5">
          <div className="space-y-2.5">
            {books.map((book, idx) => {
              const isUploading = uploadingSlug === book.slug;
              const isSavingOff = savingOffsetSlug === book.slug;
              const draftVal = draftOffsets[book.slug] ?? book.pageOffset ?? 0;
              const offsetChanged = Number(draftVal) !== Number(book.pageOffset || 0);

              return (
                <div
                  key={book.slug}
                  data-testid={`r2-catalog-row-${book.slug}`}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#171C28] p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11.5px] font-bold text-slate-400 tabular-nums w-5">
                        {idx + 1}.
                      </span>
                      <span className="text-[14px] font-bold text-slate-900 dark:text-white truncate">
                        {book.title}
                      </span>
                      {book.r2Exists ? (
                        <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 size={13} />
                          <span>R2 da tayyor ({formatSize(book.r2SizeBytes)})</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-amber-700 dark:text-amber-400">
                          <CloudOff size={13} />
                          <span>Yuklanmagan</span>
                        </span>
                      )}
                    </div>
                    <div className="pl-7 text-[11.5px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      {book.r2Key}
                    </div>
                    {isUploading && (
                      <div className="pl-7 pt-1 flex items-center gap-2">
                        <div className="h-1.5 flex-1 max-w-xs rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                          <div
                            className="h-full bg-indigo-600 transition-all duration-200"
                            style={{ width: `${uploadPct}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                          {uploadPct}%
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Right controls: Page Offset + Upload PDF */}
                  <div className="flex items-center gap-2.5 flex-wrap pl-7 lg:pl-0 shrink-0">
                    <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1119] px-2 py-1">
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 pr-1">
                        Ofset:
                      </span>
                      <button
                        type="button"
                        aria-label={`${book.shortTitle} ofsetini kamaytirish`}
                        onClick={() =>
                          setDraftOffsets((prev) => ({
                            ...prev,
                            [book.slug]: Math.max(-100, Number(prev[book.slug] ?? book.pageOffset ?? 0) - 1),
                          }))
                        }
                        className="h-6 w-6 rounded-md inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        <Minus size={12} />
                      </button>
                      <input
                        type="number"
                        min={-100}
                        max={200}
                        aria-label={`${book.shortTitle} bet ofseti`}
                        value={draftVal}
                        onChange={(e) =>
                          setDraftOffsets((prev) => ({
                            ...prev,
                            [book.slug]: Number(e.target.value) || 0,
                          }))
                        }
                        className="w-12 text-center bg-transparent text-[12.5px] font-bold text-slate-900 dark:text-white tabular-nums outline-none"
                      />
                      <button
                        type="button"
                        aria-label={`${book.shortTitle} ofsetini oshirish`}
                        onClick={() =>
                          setDraftOffsets((prev) => ({
                            ...prev,
                            [book.slug]: Math.min(200, Number(prev[book.slug] ?? book.pageOffset ?? 0) + 1),
                          }))
                        }
                        className="h-6 w-6 rounded-md inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        <Plus size={12} />
                      </button>
                      {offsetChanged && (
                        <button
                          type="button"
                          disabled={isSavingOff}
                          onClick={() => handleSaveOffset(book.slug)}
                          className="ml-1 inline-flex items-center gap-1 h-6 px-2 rounded-md bg-indigo-600 text-white text-[11px] font-semibold hover:bg-indigo-700 cursor-pointer disabled:opacity-60"
                        >
                          {isSavingOff ? <Loader2 size={11} className="animate-spin" /> : <Save size={11} />}
                          <span>Saqlash</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      data-testid={`btn-upload-r2-${book.slug}`}
                      disabled={Boolean(uploadingSlug)}
                      onClick={() => triggerFilePicker(book.slug)}
                      className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-[12.5px] font-semibold transition cursor-pointer disabled:opacity-60 ${
                        book.r2Exists
                          ? 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-indigo-500'
                          : 'bg-[#3730A3] hover:bg-[#312E81] text-white'
                      }`}
                    >
                      {isUploading ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Upload size={13} />
                      )}
                      <span>{book.r2Exists ? 'Almashtirish' : 'R2 ga yuklash'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
